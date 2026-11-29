import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { calculateSessionBilling, getSessionActiveElapsedMs } from '../services/billingEngine';

export function useShiftMetrics(nowMs: number) {
  const stations = useLiveQuery(() => db.stations.orderBy('sortOrder').toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const tariffs = useLiveQuery(() => db.tariffs.toArray(), []) ?? [];
  const invoices = useLiveQuery(() => db.invoices.toArray(), []) ?? [];
  const shifts = useLiveQuery(() => db.shifts.toArray(), []) ?? [];
  const expenses = useLiveQuery(() => db.expenses.toArray(), []) ?? [];
  const reservations = useLiveQuery(() => db.reservations.toArray(), []) ?? [];
  const qrOrders = useLiveQuery(() => db.qrOrders.where('status').equals('PENDING').toArray(), []) ?? [];

  const activeShift = shifts.find((s) => s.closedAtMs === null) ?? shifts[0];
  const shiftInvoices = activeShift ? invoices.filter((i) => i.shiftId === activeShift.id) : invoices;
  const shiftExpenses = activeShift ? expenses.filter((e) => e.shiftId === activeShift.id) : expenses;

  const activeSessions = sessions.filter((s) => s.status === 'ACTIVE' || s.status === 'PAUSED' || s.status === 'GRACE_PERIOD');
  const tariffMap = new Map(tariffs.map((t) => [t.id, t]));

  // محاسبه فروش واقعی شیفت از جمع فاکتورهای تسویه‌شده + ارزش سشن‌های باز فعلی یا تفکیک واضح
  // طبق اصل یک منبع داده واحد: فروش تسویه‌شده شیفت + در جریان
  let settledTotalToman = 0;
  let settledBuffetToman = 0;
  let settledBuffetCogsToman = 0;
  let cashSalesToman = 0;
  let posSalesToman = 0;
  let cardToCardSalesToman = 0;
  let walletUsedToman = 0;
  let creditDebtToman = 0;

  for (const inv of shiftInvoices) {
    settledTotalToman += inv.totalPayableToman;
    settledBuffetToman += inv.buffetTotalToman;
    settledBuffetCogsToman += inv.buffetCogsToman;
    cashSalesToman += inv.payments.cashToman;
    posSalesToman += inv.payments.posToman;
    cardToCardSalesToman += inv.payments.cardToCardToman;
    walletUsedToman += inv.payments.walletDeductToman;
    creditDebtToman += inv.payments.creditDebtToman;
  }

  let runningGameToman = 0;
  let runningBuffetToman = 0;
  let totalActiveMinutesSum = 0;

  for (const sess of activeSessions) {
    const st = stations.find((x) => x.id === sess.stationId);
    const tariff = st ? tariffMap.get(st.tariffId) : undefined;
    const bill = calculateSessionBilling(sess, tariff, nowMs);
    runningGameToman += bill.finalRoundedToman + bill.specialServicesToman;
    runningBuffetToman += bill.buffetTotalToman;
    totalActiveMinutesSum += Math.floor(getSessionActiveElapsedMs(sess, nowMs) / 60000);
  }

  const totalShiftRevenueToman = settledTotalToman + runningGameToman + runningBuffetToman;
  const totalShiftBuffetToman = settledBuffetToman + runningBuffetToman;
  const averageSessionMinutes =
    activeSessions.length > 0 ? Math.round(totalActiveMinutesSum / activeSessions.length) : 0;

  const cashExpensesToman = shiftExpenses
    .filter((e) => e.paidFrom === 'CASH_DRAWER')
    .reduce((acc, e) => acc + e.amountToman, 0);
  const bankExpensesToman = shiftExpenses
    .filter((e) => e.paidFrom === 'BANK_CARD')
    .reduce((acc, e) => acc + e.amountToman, 0);

  const expectedCashInDrawerToman = (activeShift?.openingCashToman ?? 0) + cashSalesToman - cashExpensesToman;
  const occupiedCount = stations.filter((s) => s.activeSessionId !== null).length;
  const confirmedReservations = reservations.filter((r) => r.status === 'CONFIRMED');

  return {
    stations,
    sessions,
    activeSessions,
    tariffs,
    tariffMap,
    invoices,
    shiftInvoices,
    activeShift,
    shiftExpenses,
    reservations,
    confirmedReservations,
    qrOrders,
    occupiedCount,
    totalStationsCount: stations.length,
    settledTotalToman,
    runningGameToman,
    runningBuffetToman,
    totalShiftRevenueToman,
    totalShiftBuffetToman,
    settledBuffetToman,
    settledBuffetCogsToman,
    averageSessionMinutes,
    cashSalesToman,
    posSalesToman,
    cardToCardSalesToman,
    walletUsedToman,
    creditDebtToman,
    cashExpensesToman,
    bankExpensesToman,
    expectedCashInDrawerToman
  };
}
