import { db } from '../db/schema';
import { formatShamsiDate, generateId, toPersianDigits } from '../utils/persian';
import { appendAuditLog } from './auditLogService';
import { calculateSessionBilling } from './billingEngine';
import { enqueueSyncOutbox } from './cloudBackupAndSync';
import { calculateDong, calculateDongWithBuffet } from './dongCalculator';
import { switchStationRelay } from './hardwareRelayEngine';
import type {
  BuffetProduct,
  Customer,
  DongBreakdown,
  Expense,
  GameSession,
  Invoice,
  Reservation,
  SessionBuffetItem,
  Station,
  Tariff
} from '../types/domain';

async function getOperator() {
  const settings = await db.appSettings.get('default');
  return {
    operatorId: settings?.activeOperatorId ?? 'staff_1',
    operatorName: settings?.activeOperatorName ?? 'حسین رضازاده'
  };
}

export async function getOrCreateActiveShiftId(): Promise<string> {
  const shifts = await db.shifts.toArray();
  const open = shifts.find((s) => s.closedAtMs === null);
  if (open) return open.id;
  const op = await getOperator();
  const newShiftId = generateId('shift');
  await db.shifts.put({
    id: newShiftId,
    title: 'شیفت جدید',
    operatorId: op.operatorId,
    operatorName: op.operatorName,
    startedAtMs: Date.now(),
    closedAtMs: null,
    openingCashToman: 0,
    expectedCashToman: 0,
    actualCountedCashToman: null,
    posTotalToman: 0,
    cardToCardTotalToman: 0,
    walletUsedTotalToman: 0,
    newCreditDebtToman: 0,
    expensesCashToman: 0,
    discrepancyToman: 0,
    notes: ''
  });
  return newShiftId;
}

export async function startStationSession(params: {
  station: Station;
  customerId: string | null;
  customerName: string;
  mode: 'OPEN_TIME' | 'PREPAID_TIME' | 'PREPAID_AMOUNT';
  controllers: 1 | 2 | 3 | 4;
  prepaidLimitMinutes?: number;
  prepaidLimitToman?: number;
  reservationId?: string;
}): Promise<GameSession> {
  const now = Date.now();
  const op = await getOperator();
  const sessionId = generateId('sess');
  const controllerLabel =
    params.controllers === 1
      ? 'تک دسته'
      : params.controllers === 2
      ? 'دو دسته'
      : params.controllers === 3
      ? 'سه دسته'
      : 'چهار دسته';

  const session: GameSession = {
    id: sessionId,
    stationId: params.station.id,
    stationName: params.station.name,
    customerId: params.customerId,
    customerName: params.customerName.trim() || 'مشتری عبوری',
    mode: params.mode,
    prepaidLimitMinutes: params.prepaidLimitMinutes,
    prepaidLimitToman: params.prepaidLimitToman,
    startMs: now,
    endMs: null,
    pausedAtMs: null,
    currentControllers: params.controllers,
    segments: [
      {
        id: generateId('seg'),
        startMs: now,
        endMs: null,
        controllers: params.controllers,
        pausedMs: 0
      }
    ],
    specialServices: [],
    buffetItems: [],
    transferHistory: [],
    status: 'ACTIVE',
    operatorId: op.operatorId,
    updatedAt: now
  };

  const nextStatus = params.mode === 'OPEN_TIME' ? 'OPEN_TIME' : 'PREPAID_LIMITED';
  const nextSubtitle =
    params.station.category === 'PS5' || params.station.category === 'PS4' || params.station.category === 'XBOX'
      ? `${params.station.category} — ${controllerLabel}`
      : params.station.subtitle;

  await db.transaction('rw', [db.sessions, db.stations, db.reservations, db.syncOutbox], async () => {
    await db.sessions.put(session);
    await db.stations.update(params.station.id, {
      status: nextStatus,
      activeSessionId: sessionId,
      activeReservationId: null,
      subtitle: nextSubtitle,
      updatedAt: now
    });
    if (params.reservationId) {
      await db.reservations.update(params.reservationId, { status: 'CHECKED_IN' });
    }
    await enqueueSyncOutbox('sessions', sessionId, 'PUT', session);
  });

  await switchStationRelay(params.station, true, 'SESSION_STARTED');
  await appendAuditLog({
    operatorId: op.operatorId,
    operatorName: op.operatorName,
    actionType: 'SESSION_STARTED',
    stationId: params.station.id,
    description: `شروع سشن ${params.station.name} برای ${session.customerName} (${controllerLabel})`,
    metadata: { sessionId, mode: params.mode, controllers: params.controllers }
  });

  return session;
}

export async function togglePauseSession(session: GameSession, station: Station): Promise<void> {
  const now = Date.now();
  const segments = [...session.segments];
  const lastSeg = segments[segments.length - 1];

  if (session.status === 'ACTIVE' || session.status === 'GRACE_PERIOD') {
    await db.transaction('rw', [db.sessions, db.stations, db.syncOutbox], async () => {
      await db.sessions.update(session.id, {
        status: 'PAUSED',
        pausedAtMs: now,
        updatedAt: now
      });
      await db.stations.update(station.id, { status: 'PAUSED', updatedAt: now });
      await enqueueSyncOutbox('sessions', session.id, 'PUT', { id: session.id, status: 'PAUSED' });
    });
    await switchStationRelay(station, false, 'SESSION_PAUSED');
  } else if (session.status === 'PAUSED' && session.pausedAtMs) {
    const pausedDelta = Math.max(0, now - session.pausedAtMs);
    if (lastSeg) {
      lastSeg.pausedMs += pausedDelta;
    }
    const targetStationStatus = session.mode === 'OPEN_TIME' ? 'OPEN_TIME' : 'PREPAID_LIMITED';
    await db.transaction('rw', [db.sessions, db.stations, db.syncOutbox], async () => {
      await db.sessions.update(session.id, {
        status: 'ACTIVE',
        pausedAtMs: null,
        segments,
        updatedAt: now
      });
      await db.stations.update(station.id, { status: targetStationStatus, updatedAt: now });
      await enqueueSyncOutbox('sessions', session.id, 'PUT', { id: session.id, status: 'ACTIVE' });
    });
    await switchStationRelay(station, true, 'SESSION_RESUMED');
  }
}

export async function changeSessionControllers(
  session: GameSession,
  station: Station,
  newControllers: 1 | 2 | 3 | 4
): Promise<void> {
  if (session.currentControllers === newControllers) return;
  const now = Date.now();
  const segments = [...session.segments];
  const current = segments[segments.length - 1];
  if (current) {
    if (session.status === 'PAUSED' && session.pausedAtMs) {
      current.pausedMs += Math.max(0, now - session.pausedAtMs);
    }
    current.endMs = now;
  }

  segments.push({
    id: generateId('seg'),
    startMs: now,
    endMs: null,
    controllers: newControllers,
    pausedMs: 0
  });

  const controllerLabel =
    newControllers === 1 ? 'تک دسته' : newControllers === 2 ? 'دو دسته' : newControllers === 3 ? 'سه دسته' : 'چهار دسته';

  await db.transaction('rw', [db.sessions, db.stations, db.syncOutbox], async () => {
    await db.sessions.update(session.id, {
      currentControllers: newControllers,
      pausedAtMs: session.status === 'PAUSED' ? now : null,
      segments,
      updatedAt: now
    });
    if (station.category === 'PS5' || station.category === 'PS4' || station.category === 'XBOX') {
      await db.stations.update(station.id, {
        subtitle: `${station.category} — ${controllerLabel}`,
        updatedAt: now
      });
    }
    await enqueueSyncOutbox('sessions', session.id, 'PUT', { id: session.id, currentControllers: newControllers });
  });
}

export async function extendPrepaidSession(session: GameSession, station: Station, extraMinutes: number): Promise<void> {
  const now = Date.now();
  const currentLimit = session.prepaidLimitMinutes ?? 60;
  await db.transaction('rw', [db.sessions, db.stations], async () => {
    await db.sessions.update(session.id, {
      mode: 'PREPAID_TIME',
      prepaidLimitMinutes: currentLimit + extraMinutes,
      status: 'ACTIVE',
      updatedAt: now
    });
    await db.stations.update(station.id, {
      status: 'PREPAID_LIMITED',
      updatedAt: now
    });
  });
  await switchStationRelay(station, true, 'SESSION_EXTENDED');
}

export async function transferSessionToStation(
  session: GameSession,
  fromStation: Station,
  toStation: Station
): Promise<void> {
  if (fromStation.id === toStation.id || toStation.status !== 'FREE') {
    throw new Error('ایستگاه مقصد باید آزاد باشد');
  }
  const now = Date.now();
  const op = await getOperator();
  const nextStatus = session.status === 'PAUSED' ? 'PAUSED' : session.mode === 'OPEN_TIME' ? 'OPEN_TIME' : 'PREPAID_LIMITED';
  const transferHistory = [
    ...session.transferHistory,
    {
      fromStationId: fromStation.id,
      fromStationName: fromStation.name,
      toStationId: toStation.id,
      toStationName: toStation.name,
      timestampMs: now,
      operatorId: op.operatorId
    }
  ];

  await db.transaction('rw', [db.sessions, db.stations, db.syncOutbox], async () => {
    await db.sessions.update(session.id, {
      stationId: toStation.id,
      stationName: toStation.name,
      transferHistory,
      updatedAt: now
    });
    await db.stations.update(fromStation.id, {
      status: 'FREE',
      activeSessionId: null,
      updatedAt: now
    });
    await db.stations.update(toStation.id, {
      status: nextStatus,
      activeSessionId: session.id,
      updatedAt: now
    });
    await enqueueSyncOutbox('sessions', session.id, 'PUT', { id: session.id, stationId: toStation.id });
  });

  await switchStationRelay(fromStation, false, 'TRANSFER_OUT');
  await switchStationRelay(toStation, session.status !== 'PAUSED', 'TRANSFER_IN');
}

export async function attachBuffetItemsToSession(
  sessionId: string,
  itemsToAdd: { product: BuffetProduct; qty: number }[]
): Promise<void> {
  const session = await db.sessions.get(sessionId);
  if (!session) throw new Error('سشن یافت نشد');
  const op = await getOperator();
  const now = Date.now();

  const updatedBuffet: SessionBuffetItem[] = [...session.buffetItems];

  await db.transaction('rw', [db.sessions, db.buffetProducts, db.inventoryLogs, db.syncOutbox], async () => {
    for (const entry of itemsToAdd) {
      if (entry.qty <= 0) continue;
      const prod = await db.buffetProducts.get(entry.product.id);
      if (!prod) continue;
      const newStock = Math.max(0, prod.stockQty - entry.qty);

      const existing = updatedBuffet.find((b) => b.productId === prod.id);
      if (existing) {
        existing.qty += entry.qty;
      } else {
        updatedBuffet.push({
          productId: prod.id,
          name: prod.name,
          qty: entry.qty,
          unitPrice: prod.salePrice,
          unitCostWac: prod.weightedAverageCost
        });
      }

      await db.buffetProducts.update(prod.id, { stockQty: newStock, updatedAt: now });
      await db.inventoryLogs.put({
        id: generateId('ilog'),
        productId: prod.id,
        productName: prod.name,
        type: 'SALE_OUT',
        qtyDelta: -entry.qty,
        unitCost: prod.weightedAverageCost,
        resultingStock: newStock,
        resultingWac: prod.weightedAverageCost,
        referenceId: sessionId,
        note: `افزودن به سشن ${session.stationName}`,
        timestampMs: now,
        operatorId: op.operatorId
      });
    }

    await db.sessions.update(sessionId, { buffetItems: updatedBuffet, updatedAt: now });
    await enqueueSyncOutbox('sessions', sessionId, 'PUT', { id: sessionId, buffetItems: updatedBuffet });
  });
}

export async function addSpecialServiceToSession(
  sessionId: string,
  service: { id: string; name: string; pricingMode: 'HOURLY' | 'FLAT'; unitPrice: number }
): Promise<void> {
  const session = await db.sessions.get(sessionId);
  if (!session) return;
  const list = [...session.specialServices];
  const existing = list.find((s) => s.id === service.id);
  if (existing) {
    existing.qty += 1;
  } else {
    list.push({
      id: service.id,
      name: service.name,
      pricingMode: service.pricingMode,
      unitPriceToman: service.unitPrice,
      qty: 1,
      addedAtMs: Date.now()
    });
  }
  await db.sessions.update(sessionId, { specialServices: list, updatedAt: Date.now() });
}

export async function cancelSessionWithAudit(session: GameSession, station: Station, reason: string): Promise<void> {
  const now = Date.now();
  const op = await getOperator();
  await db.transaction('rw', [db.sessions, db.stations, db.syncOutbox], async () => {
    await db.sessions.update(session.id, {
      status: 'CANCELED',
      endMs: now,
      updatedAt: now
    });
    await db.stations.update(station.id, {
      status: 'FREE',
      activeSessionId: null,
      updatedAt: now
    });
    await enqueueSyncOutbox('sessions', session.id, 'PUT', { id: session.id, status: 'CANCELED' });
  });

  await switchStationRelay(station, false, 'SESSION_CANCELED');
  await appendAuditLog({
    operatorId: op.operatorId,
    operatorName: op.operatorName,
    actionType: 'SESSION_CANCELED',
    severity: 'WARNING',
    stationId: station.id,
    description: `لغو سشن ${station.name} (${session.customerName}) — علت: ${reason || 'ثبت‌نشده'}`,
    metadata: { sessionId: session.id, reason }
  });
}

export async function settleSessionAndCreateInvoice(params: {
  session: GameSession;
  station: Station;
  tariff: Tariff | undefined;
  discountToman: number;
  discountCode?: string;
  dongPeople: number;
  /** Per-person breakdown from checkout UI (labels + buffet assignment). Recomputed here against fresh billing. */
  dongBreakdown?: DongBreakdown;
  payments: {
    cashToman: number;
    posToman: number;
    cardToCardToman: number;
    walletDeductToman: number;
    creditDebtToman: number;
  };
}): Promise<Invoice> {
  const now = Date.now();
  const op = await getOperator();
  const shiftId = await getOrCreateActiveShiftId();
  const billing = calculateSessionBilling(params.session, params.tariff, now);
  const discountToman = Math.max(0, Math.min(billing.grandTotalToman, Math.round(params.discountToman)));
  const totalPayableToman = Math.max(0, billing.grandTotalToman - discountToman);

  const dong = buildInvoiceDong(params, billing, discountToman, totalPayableToman);
  const customer = params.session.customerId ? await db.customers.get(params.session.customerId) : undefined;

  if (params.payments.walletDeductToman > 0) {
    if (!customer || customer.walletBalanceToman < params.payments.walletDeductToman) {
      throw new Error('موجودی کیف پول مشتری کافی نیست');
    }
  }
  if (params.payments.creditDebtToman > 0) {
    if (!customer) {
      throw new Error('برای ثبت نسیه، مشتری باید انتخاب شده باشد');
    }
    const projectedBalance = customer.walletBalanceToman - params.payments.walletDeductToman - params.payments.creditDebtToman;
    if (projectedBalance < -customer.creditDebtLimitToman) {
      throw new Error('مبلغ نسیه از سقف مجاز مشتری بیشتر است');
    }
  }

  const paidNonDebt =
    params.payments.cashToman +
    params.payments.posToman +
    params.payments.cardToCardToman +
    params.payments.walletDeductToman;

  const cashbackAwardedToman =
    customer && customer.cashbackPercent > 0 && paidNonDebt > 0
      ? Math.round((paidNonDebt * customer.cashbackPercent) / 100)
      : 0;

  const invCount = await db.invoices.count();
  const invoiceNumber = `INV-1405-${101 + invCount}`;

  const invoice: Invoice = {
    id: generateId('inv'),
    invoiceNumber,
    sessionId: params.session.id,
    stationName: params.station.name,
    customerId: params.session.customerId,
    customerName: params.session.customerName,
    gameRawToman: billing.rawCostToman,
    gameRoundedToman: billing.finalRoundedToman,
    specialServicesToman: billing.specialServicesToman,
    buffetTotalToman: billing.buffetTotalToman,
    buffetCogsToman: billing.buffetCogsToman,
    buffetItems: params.session.buffetItems,
    discountCode: params.discountCode,
    discountToman,
    totalPayableToman,
    payments: params.payments,
    dong,
    cashbackAwardedToman,
    shiftId,
    operatorId: op.operatorId,
    createdAtMs: now
  };

  const segments = params.session.segments.map((s, idx) =>
    idx === params.session.segments.length - 1 && !s.endMs ? { ...s, endMs: now } : s
  );

  await db.transaction(
    'rw',
    [db.sessions, db.stations, db.invoices, db.customers, db.walletLedger, db.syncOutbox],
    async () => {
      await db.sessions.update(params.session.id, {
        status: 'COMPLETED',
        endMs: now,
        segments,
        updatedAt: now
      });
      await db.stations.update(params.station.id, {
        status: 'FREE',
        activeSessionId: null,
        updatedAt: now
      });
      await db.invoices.put(invoice);

      if (customer) {
        let nextBalance = customer.walletBalanceToman;
        if (params.payments.walletDeductToman > 0) {
          nextBalance -= params.payments.walletDeductToman;
          await db.walletLedger.put({
            id: generateId('wl'),
            customerId: customer.id,
            customerName: customer.fullName,
            type: 'PAYMENT',
            amountToman: -params.payments.walletDeductToman,
            resultingBalanceToman: nextBalance,
            paymentMethod: 'SYSTEM',
            referenceId: invoice.id,
            note: `پرداخت فاکتور ${invoiceNumber}`,
            operatorId: op.operatorId,
            operatorName: op.operatorName,
            createdAtMs: now
          });
        }
        if (params.payments.creditDebtToman > 0) {
          nextBalance -= params.payments.creditDebtToman;
          await db.walletLedger.put({
            id: generateId('wl'),
            customerId: customer.id,
            customerName: customer.fullName,
            type: 'CREDIT_DEBT',
            amountToman: -params.payments.creditDebtToman,
            resultingBalanceToman: nextBalance,
            paymentMethod: 'SYSTEM',
            referenceId: invoice.id,
            note: `نسیه فاکتور ${invoiceNumber}`,
            operatorId: op.operatorId,
            operatorName: op.operatorName,
            createdAtMs: now + 1
          });
        }
        if (cashbackAwardedToman > 0) {
          nextBalance += cashbackAwardedToman;
          await db.walletLedger.put({
            id: generateId('wl'),
            customerId: customer.id,
            customerName: customer.fullName,
            type: 'CASHBACK',
            amountToman: cashbackAwardedToman,
            resultingBalanceToman: nextBalance,
            paymentMethod: 'SYSTEM',
            referenceId: invoice.id,
            note: `کش‌بک ${toPersianDigits(customer.cashbackPercent)}٪ فاکتور ${invoiceNumber}`,
            operatorId: op.operatorId,
            operatorName: op.operatorName,
            createdAtMs: now + 2
          });
        }

        await db.customers.update(customer.id, {
          walletBalanceToman: nextBalance,
          totalPlayMinutes: customer.totalPlayMinutes + billing.totalActiveMinutes,
          totalSpentToman: customer.totalSpentToman + totalPayableToman
        });
      }

      await enqueueSyncOutbox('invoices', invoice.id, 'PUT', invoice);
    }
  );

  await switchStationRelay(params.station, false, 'SESSION_SETTLED');
  await appendAuditLog({
    operatorId: op.operatorId,
    operatorName: op.operatorName,
    actionType: 'INVOICE_CREATED',
    stationId: params.station.id,
    description: `تسویه ${params.station.name} — فاکتور ${invoiceNumber} به مبلغ ${toPersianDigits(totalPayableToman)} تومان${dong ? ` (دُنگ ${toPersianDigits(dong.people)} نفره)` : ''}`,
    metadata: { invoiceId: invoice.id, invoiceNumber, totalPayableToman, dong }
  });

  return invoice;
}

/**
 * Build the invoice dong breakdown. When checkout supplied a per-person
 * breakdown whose people count matches, recompute it against the fresh
 * billing (labels and buffet unit assignment are taken from it, amounts are
 * never trusted from the UI). Otherwise fall back to the plain equal split.
 */
function buildInvoiceDong(
  params: { session: GameSession; dongPeople: number; dongBreakdown?: DongBreakdown },
  billing: ReturnType<typeof calculateSessionBilling>,
  discountToman: number,
  totalPayableToman: number
): DongBreakdown | undefined {
  if (params.dongPeople <= 1) return undefined;
  const provided = params.dongBreakdown;
  if (provided?.persons && provided.people === params.dongPeople && provided.persons.length === params.dongPeople) {
    const buffetItems = params.session.buffetItems.map((item) => ({
      productId: item.productId,
      name: item.name,
      qty: item.qty,
      unitPrice: item.unitPrice,
      assignedQty: provided.persons!.map((person) => {
        const entry = person.buffetItems.find(
          (b) => (b.productId ? b.productId === item.productId : b.name === item.name)
        );
        return entry?.qty ?? 0;
      })
    }));
    const assignmentValid = buffetItems.every(
      (item) => item.assignedQty.reduce((a, b) => a + b, 0) === item.qty
    );
    if (assignmentValid) {
      return calculateDongWithBuffet({
        gameTotalToman: billing.finalRoundedToman + billing.specialServicesToman,
        discountToman,
        peopleLabels: provided.persons.map((person) => person.label),
        buffetItems
      });
    }
  }
  return calculateDong(totalPayableToman, params.dongPeople);
}

export async function createWalkInBuffetInvoice(params: {
  items: { product: BuffetProduct; qty: number }[];
  customer: Customer | null;
  discountToman: number;
  paymentMethod: 'CASH' | 'POS' | 'CARD_TO_CARD' | 'WALLET';
}): Promise<Invoice> {
  const now = Date.now();
  const op = await getOperator();
  const shiftId = await getOrCreateActiveShiftId();

  const buffetItems: SessionBuffetItem[] = params.items.map((i) => ({
    productId: i.product.id,
    name: i.product.name,
    qty: i.qty,
    unitPrice: i.product.salePrice,
    unitCostWac: i.product.weightedAverageCost
  }));

  const buffetTotalToman = buffetItems.reduce((a, b) => a + b.unitPrice * b.qty, 0);
  const buffetCogsToman = buffetItems.reduce((a, b) => a + b.unitCostWac * b.qty, 0);
  const discountToman = Math.max(0, Math.min(buffetTotalToman, params.discountToman));
  const totalPayableToman = buffetTotalToman - discountToman;

  if (params.paymentMethod === 'WALLET') {
    if (!params.customer || params.customer.walletBalanceToman < totalPayableToman) {
      throw new Error('موجودی کیف پول مشتری کافی نیست');
    }
  }

  const invCount = await db.invoices.count();
  const invoiceNumber = `INV-1405-${101 + invCount}`;

  const invoice: Invoice = {
    id: generateId('inv'),
    invoiceNumber,
    sessionId: null,
    stationName: 'فروش عبوری بوفه',
    customerId: params.customer?.id ?? null,
    customerName: params.customer?.fullName ?? 'مشتری عبوری',
    gameRawToman: 0,
    gameRoundedToman: 0,
    specialServicesToman: 0,
    buffetTotalToman,
    buffetCogsToman,
    buffetItems,
    discountToman,
    totalPayableToman,
    payments: {
      cashToman: params.paymentMethod === 'CASH' ? totalPayableToman : 0,
      posToman: params.paymentMethod === 'POS' ? totalPayableToman : 0,
      cardToCardToman: params.paymentMethod === 'CARD_TO_CARD' ? totalPayableToman : 0,
      walletDeductToman: params.paymentMethod === 'WALLET' ? totalPayableToman : 0,
      creditDebtToman: 0
    },
    cashbackAwardedToman: 0,
    shiftId,
    operatorId: op.operatorId,
    createdAtMs: now
  };

  await db.transaction(
    'rw',
    [db.invoices, db.buffetProducts, db.inventoryLogs, db.customers, db.walletLedger, db.syncOutbox],
    async () => {
      for (const entry of params.items) {
        const prod = await db.buffetProducts.get(entry.product.id);
        if (!prod) continue;
        const newStock = Math.max(0, prod.stockQty - entry.qty);
        await db.buffetProducts.update(prod.id, { stockQty: newStock, updatedAt: now });
        await db.inventoryLogs.put({
          id: generateId('ilog'),
          productId: prod.id,
          productName: prod.name,
          type: 'SALE_OUT',
          qtyDelta: -entry.qty,
          unitCost: prod.weightedAverageCost,
          resultingStock: newStock,
          resultingWac: prod.weightedAverageCost,
          referenceId: invoice.id,
          note: `فروش عبوری ${invoiceNumber}`,
          timestampMs: now,
          operatorId: op.operatorId
        });
      }

      if (params.customer && params.paymentMethod === 'WALLET') {
        const nextBalance = params.customer.walletBalanceToman - totalPayableToman;
        await db.customers.update(params.customer.id, {
          walletBalanceToman: nextBalance,
          totalSpentToman: params.customer.totalSpentToman + totalPayableToman
        });
        await db.walletLedger.put({
          id: generateId('wl'),
          customerId: params.customer.id,
          customerName: params.customer.fullName,
          type: 'PAYMENT',
          amountToman: -totalPayableToman,
          resultingBalanceToman: nextBalance,
          paymentMethod: 'SYSTEM',
          referenceId: invoice.id,
          note: `پرداخت بوفه ${invoiceNumber}`,
          operatorId: op.operatorId,
          operatorName: op.operatorName,
          createdAtMs: now
        });
      }

      await db.invoices.put(invoice);
      await enqueueSyncOutbox('invoices', invoice.id, 'PUT', invoice);
    }
  );

  return invoice;
}

export async function stockInProductWithWac(params: {
  product: BuffetProduct;
  qtyAdded: number;
  purchasePrice: number;
  note?: string;
}): Promise<void> {
  if (params.qtyAdded <= 0 || params.purchasePrice < 0) return;
  const now = Date.now();
  const op = await getOperator();
  const qCurr = Math.max(0, params.product.stockQty);
  const wacCurr = params.product.weightedAverageCost;
  const totalQty = qCurr + params.qtyAdded;
  const newWac = Math.round((qCurr * wacCurr + params.qtyAdded * params.purchasePrice) / totalQty);

  await db.transaction('rw', [db.buffetProducts, db.inventoryLogs, db.syncOutbox], async () => {
    await db.buffetProducts.update(params.product.id, {
      stockQty: totalQty,
      purchasePriceLast: params.purchasePrice,
      weightedAverageCost: newWac,
      updatedAt: now
    });
    await db.inventoryLogs.put({
      id: generateId('ilog'),
      productId: params.product.id,
      productName: params.product.name,
      type: 'PURCHASE_IN',
      qtyDelta: params.qtyAdded,
      unitCost: params.purchasePrice,
      resultingStock: totalQty,
      resultingWac: newWac,
      referenceId: generateId('po'),
      note: params.note || 'ورود کالا به انبار',
      timestampMs: now,
      operatorId: op.operatorId
    });
    await enqueueSyncOutbox('buffetProducts', params.product.id, 'PUT', { id: params.product.id, stockQty: totalQty, weightedAverageCost: newWac });
  });
}

export async function chargeCustomerWallet(params: {
  customer: Customer;
  amountToman: number;
  bonusToman: number;
  method: 'CASH' | 'POS' | 'CARD_TO_CARD';
  note?: string;
}): Promise<void> {
  if (params.amountToman <= 0) return;
  const now = Date.now();
  const op = await getOperator();

  await db.transaction('rw', [db.customers, db.walletLedger, db.syncOutbox], async () => {
    let bal = params.customer.walletBalanceToman + params.amountToman;
    await db.walletLedger.put({
      id: generateId('wl'),
      customerId: params.customer.id,
      customerName: params.customer.fullName,
      type: 'DEPOSIT',
      amountToman: params.amountToman,
      resultingBalanceToman: bal,
      paymentMethod: params.method,
      note: params.note || 'شارژ کیف پول',
      operatorId: op.operatorId,
      operatorName: op.operatorName,
      createdAtMs: now
    });

    if (params.bonusToman > 0) {
      bal += params.bonusToman;
      await db.walletLedger.put({
        id: generateId('wl'),
        customerId: params.customer.id,
        customerName: params.customer.fullName,
        type: 'BONUS',
        amountToman: params.bonusToman,
        resultingBalanceToman: bal,
        paymentMethod: 'SYSTEM',
        note: 'جایزه شارژ کیف پول',
        operatorId: op.operatorId,
        operatorName: op.operatorName,
        createdAtMs: now + 1
      });
    }

    await db.customers.update(params.customer.id, { walletBalanceToman: bal });
    await enqueueSyncOutbox('customers', params.customer.id, 'PUT', { id: params.customer.id, walletBalanceToman: bal });
  });
}

export async function createReservation(params: {
  station: Station;
  customerId: string | null;
  customerName: string;
  customerMobile: string;
  startHour: number;
  startMinute: number;
  durationMinutes: number;
  controllers: 1 | 2 | 3 | 4;
  depositToman: number;
  notes?: string;
}): Promise<Reservation> {
  const now = Date.now();
  const res: Reservation = {
    id: generateId('res'),
    stationId: params.station.id,
    stationName: params.station.name,
    customerId: params.customerId,
    customerName: params.customerName.trim(),
    customerMobile: params.customerMobile.trim(),
    dateShamsi: formatShamsiDate(now),
    startHour: params.startHour,
    startMinute: params.startMinute,
    durationMinutes: params.durationMinutes,
    controllers: params.controllers,
    depositToman: params.depositToman,
    notes: params.notes,
    status: 'CONFIRMED',
    createdAtMs: now
  };

  await db.transaction('rw', [db.reservations, db.stations, db.syncOutbox], async () => {
    await db.reservations.put(res);
    if (params.station.status === 'FREE') {
      await db.stations.update(params.station.id, {
        status: 'RESERVED',
        activeReservationId: res.id,
        updatedAt: now
      });
    }
    await enqueueSyncOutbox('reservations', res.id, 'PUT', res);
  });

  return res;
}

export async function convertReservationToSession(res: Reservation): Promise<void> {
  const station = await db.stations.get(res.stationId);
  if (!station) throw new Error('ایستگاه یافت نشد');
  if (station.activeSessionId) {
    throw new Error('ایستگاه در حال حاضر یک سشن فعال دارد');
  }
  await startStationSession({
    station,
    customerId: res.customerId,
    customerName: res.customerName,
    mode: 'PREPAID_TIME',
    controllers: res.controllers,
    prepaidLimitMinutes: res.durationMinutes,
    reservationId: res.id
  });
}

export async function updateReservationStatus(
  res: Reservation,
  nextStatus: 'CANCELED' | 'NO_SHOW'
): Promise<void> {
  const now = Date.now();
  const op = await getOperator();
  await db.transaction('rw', [db.reservations, db.stations], async () => {
    await db.reservations.update(res.id, { status: nextStatus });
    const st = await db.stations.get(res.stationId);
    if (st && st.status === 'RESERVED' && st.activeReservationId === res.id) {
      await db.stations.update(st.id, {
        status: 'FREE',
        activeReservationId: null,
        updatedAt: now
      });
    }
  });

  await appendAuditLog({
    operatorId: op.operatorId,
    operatorName: op.operatorName,
    actionType: 'RESERVATION_CANCELED',
    severity: 'INFO',
    stationId: res.stationId,
    description: `${nextStatus === 'NO_SHOW' ? 'ثبت عدم حضور' : 'لغو رزرو'} ${res.stationName} برای ${res.customerName}`,
    metadata: { reservationId: res.id, nextStatus }
  });
}

export async function addShiftExpense(params: {
  title: string;
  category: Expense['category'];
  amountToman: number;
  paidFrom: Expense['paidFrom'];
}): Promise<void> {
  const op = await getOperator();
  const shiftId = await getOrCreateActiveShiftId();
  const expenseId = generateId('exp');
  await db.expenses.put({
    id: expenseId,
    title: params.title.trim(),
    category: params.category,
    amountToman: params.amountToman,
    paidFrom: params.paidFrom,
    shiftId,
    operatorId: op.operatorId,
    createdAtMs: Date.now()
  });

  await appendAuditLog({
    operatorId: op.operatorId,
    operatorName: op.operatorName,
    actionType: 'EXPENSE_RECORDED',
    severity: params.amountToman >= 500000 ? 'WARNING' : 'INFO',
    description: `ثبت هزینه «${params.title.trim()}» به مبلغ ${toPersianDigits(params.amountToman)} تومان (${params.paidFrom === 'CASH_DRAWER' ? 'از کشوی نقد' : 'از کارت/بانک'})`,
    metadata: {
      expenseId,
      category: params.category,
      amountToman: params.amountToman,
      paidFrom: params.paidFrom
    }
  });
}

export async function closeActiveShift(params: {
  shiftId: string;
  actualCountedCashToman: number;
  expectedCashToman: number;
  posTotalToman: number;
  cardToCardTotalToman: number;
  walletUsedTotalToman: number;
  newCreditDebtToman: number;
  expensesCashToman: number;
  notes: string;
}): Promise<void> {
  const now = Date.now();
  const op = await getOperator();
  const discrepancyToman = params.actualCountedCashToman - params.expectedCashToman;

  await db.shifts.update(params.shiftId, {
    closedAtMs: now,
    expectedCashToman: params.expectedCashToman,
    actualCountedCashToman: params.actualCountedCashToman,
    posTotalToman: params.posTotalToman,
    cardToCardTotalToman: params.cardToCardTotalToman,
    walletUsedTotalToman: params.walletUsedTotalToman,
    newCreditDebtToman: params.newCreditDebtToman,
    expensesCashToman: params.expensesCashToman,
    discrepancyToman,
    notes: params.notes
  });

  await appendAuditLog({
    operatorId: op.operatorId,
    operatorName: op.operatorName,
    actionType: discrepancyToman !== 0 ? 'SHIFT_DISCREPANCY' : 'SHIFT_CLOSED',
    severity: Math.abs(discrepancyToman) > 50000 ? 'WARNING' : 'INFO',
    description: `بستن شیفت — مغایرت صندوق: ${toPersianDigits(discrepancyToman)} تومان`,
    metadata: { shiftId: params.shiftId, discrepancyToman, actualCountedCashToman: params.actualCountedCashToman }
  });
}
