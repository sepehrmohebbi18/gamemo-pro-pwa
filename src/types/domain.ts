export type StationCategory =
  | 'PS5'
  | 'PS4'
  | 'XBOX'
  | 'PC'
  | 'VIP'
  | 'BILLIARD'
  | 'FOOSBALL'
  | 'PINGPONG'
  | 'VR'
  | 'BOARDGAME';

export type StationStatus = 'FREE' | 'OPEN_TIME' | 'PREPAID_LIMITED' | 'PAUSED' | 'TIME_UP_GRACE' | 'RESERVED' | 'CLOSED';

export type RelayProtocol =
  | 'NONE'
  | 'TASMOTA_HTTP'
  | 'SHELLY_GEN1_HTTP'
  | 'SHELLY_GEN2_RPC'
  | 'ESP_HTTP'
  | 'MQTT_BRIDGE';

export interface Station {
  id: string;
  name: string;
  category: StationCategory;
  subtitle: string;
  tariffId: string;
  status: StationStatus;
  activeSessionId: string | null;
  activeReservationId: string | null;
  closedReason?: string;
  relayConfig: {
    protocol: RelayProtocol;
    ipAddress: string;
    port: number;
    channel: number;
    mqttTopic?: string;
    gracePeriodSec: number;
    powerThresholdWatts: number;
  };
  hardwareState: {
    isRelayOn: boolean;
    currentWatts: number;
    lastPingMs: number;
    unregisteredOnSinceMs: number | null;
    online: boolean;
  };
  qrToken: string;
  sortOrder: number;
  updatedAt: number;
}

export interface SessionSegment {
  id: string;
  startMs: number;
  endMs: number | null;
  controllers: 1 | 2 | 3 | 4;
  pausedMs: number;
}

export interface SessionSpecialService {
  id: string;
  name: string;
  pricingMode: 'HOURLY' | 'FLAT';
  unitPriceToman: number;
  qty: number;
  addedAtMs: number;
}

export interface SessionBuffetItem {
  productId: string;
  name: string;
  qty: number;
  unitPrice: number;
  unitCostWac: number;
}

export interface SessionTransferRecord {
  fromStationId: string;
  fromStationName: string;
  toStationId: string;
  toStationName: string;
  timestampMs: number;
  operatorId: string;
}

export interface GameSession {
  id: string;
  stationId: string;
  stationName: string;
  customerId: string | null;
  customerName: string;
  mode: 'OPEN_TIME' | 'PREPAID_TIME' | 'PREPAID_AMOUNT';
  prepaidLimitMinutes?: number;
  prepaidLimitToman?: number;
  startMs: number;
  endMs: number | null;
  pausedAtMs: number | null;
  currentControllers: 1 | 2 | 3 | 4;
  segments: SessionSegment[];
  specialServices: SessionSpecialService[];
  buffetItems: SessionBuffetItem[];
  transferHistory: SessionTransferRecord[];
  defaultDiscountToman?: number;
  status: 'ACTIVE' | 'PAUSED' | 'GRACE_PERIOD' | 'COMPLETED' | 'CANCELED';
  operatorId: string;
  updatedAt: number;
}

export interface TariffSpecialService {
  id: string;
  name: string;
  pricingMode: 'HOURLY' | 'FLAT';
  unitPrice: number;
}

export interface Tariff {
  id: string;
  title: string;
  category: StationCategory;
  isVip: boolean;
  ratesPerHour: { 1: number; 2: number; 3: number; 4: number };
  peakRatesPerHour: { 1: number; 2: number; 3: number; 4: number };
  peakStartHour: number;
  peakEndHour: number;
  minChargeToman: number;
  roundingStep: 0 | 1000 | 5000;
  roundingMode: 'nearest' | 'ceil' | 'floor';
  specialServices: TariffSpecialService[];
}

export interface BuffetCategory {
  id: string;
  name: string;
  sortOrder: number;
}

export interface BuffetProduct {
  id: string;
  categoryId: string;
  name: string;
  sku: string;
  purchasePriceLast: number;
  weightedAverageCost: number;
  salePrice: number;
  stockQty: number;
  minStockAlert: number;
  updatedAt: number;
}

export interface InventoryLog {
  id: string;
  productId: string;
  productName: string;
  type: 'PURCHASE_IN' | 'SALE_OUT' | 'ADJUSTMENT' | 'WASTE';
  qtyDelta: number;
  unitCost: number;
  resultingStock: number;
  resultingWac: number;
  referenceId: string;
  note?: string;
  timestampMs: number;
  operatorId: string;
}

export interface Customer {
  id: string;
  subscriptionCode: string;
  fullName: string;
  mobile: string;
  birthDateShamsi?: string;
  walletBalanceToman: number;
  creditDebtLimitToman: number;
  cashbackPercent: number;
  loyaltyTier: 'BRONZE' | 'SILVER' | 'GOLD' | 'VIP';
  totalPlayMinutes: number;
  totalSpentToman: number;
  createdAtMs: number;
}

export interface WalletLedgerEntry {
  id: string;
  customerId: string;
  customerName: string;
  type: 'DEPOSIT' | 'BONUS' | 'PAYMENT' | 'CREDIT_DEBT' | 'CASHBACK' | 'REFUND';
  amountToman: number;
  resultingBalanceToman: number;
  paymentMethod?: 'CASH' | 'POS' | 'CARD_TO_CARD' | 'SYSTEM';
  referenceId?: string;
  note: string;
  operatorId: string;
  operatorName: string;
  createdAtMs: number;
}

export interface DongPersonBuffetItem {
  productId?: string;
  name: string;
  qty: number;
  amountToman: number;
}

export interface DongPersonBreakdown {
  label: string;
  gameShareToman: number;
  buffetShareToman: number;
  totalToman: number;
  buffetItems: DongPersonBuffetItem[];
}

export interface DongBreakdown {
  people: number;
  perPersonExactToman: number;
  amountsToman: number[];
  perPersonRoundedUpToman: number;
  roundingExtraToman: number;
  /** Per-person split (game dong + own buffet). Absent on invoices issued before this feature. */
  persons?: DongPersonBreakdown[];
  /** Discount-adjusted game portion that was split equally. */
  gamePortionToman?: number;
  /** Discount-adjusted buffet portion distributed per person. */
  buffetPortionToman?: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  sessionId: string | null;
  stationName: string;
  customerId: string | null;
  customerName: string;
  gameRawToman: number;
  gameRoundedToman: number;
  specialServicesToman: number;
  buffetTotalToman: number;
  buffetCogsToman: number;
  buffetItems?: SessionBuffetItem[];
  discountCode?: string;
  discountToman: number;
  totalPayableToman: number;
  payments: {
    cashToman: number;
    posToman: number;
    cardToCardToman: number;
    walletDeductToman: number;
    creditDebtToman: number;
  };
  dong?: DongBreakdown;
  cashbackAwardedToman: number;
  shiftId: string;
  operatorId: string;
  createdAtMs: number;
}

export interface QrOrder {
  id: string;
  stationId: string;
  stationName: string;
  items: { productId: string; name: string; qty: number; unitPrice: number }[];
  status: 'PENDING' | 'APPROVED_ATTACHED' | 'REJECTED';
  createdAtMs: number;
}

export interface TournamentParticipant {
  id: string;
  name: string;
  mobile: string;
  paid: boolean;
  seed: number;
}

export interface TournamentMatch {
  matchId: string;
  round: number;
  matchOrder: number;
  player1Id: string | null;
  player2Id: string | null;
  score1: number;
  score2: number;
  winnerId: string | null;
  stationName?: string;
}

export interface Tournament {
  id: string;
  title: string;
  gameTitle: string;
  format: 'KNOCKOUT' | 'GROUP_STAGE';
  entryFeeToman: number;
  prizePoolToman: number;
  participants: TournamentParticipant[];
  matches: TournamentMatch[];
  status: 'REGISTERING' | 'LIVE' | 'COMPLETED';
  createdAtMs: number;
}

export interface ControllerAsset {
  id: string;
  serialNumber: string;
  consoleType: 'PS5_DUALSENSE' | 'PS4_DUALSHOCK' | 'XBOX_SERIES';
  colorLabel: string;
  assignedStationId: string | null;
  healthStatus: 'HEALTHY' | 'DRIFT_ISSUE' | 'BUTTON_WEAR' | 'IN_REPAIR' | 'RENTED_OUT';
  repairHistory: {
    dateMs: number;
    issueType: string;
    costToman: number;
    technicianNote: string;
  }[];
}

export interface ConsoleRental {
  id: string;
  customerId: string | null;
  customerName: string;
  customerMobile: string;
  nationalIdNumber: string;
  collateralType: 'ID_CARD' | 'DRIVING_LICENSE' | 'PASSPORT' | 'PROMISSORY_NOTE' | 'CASH_DEPOSIT';
  collateralSerialAndNote: string;
  itemsRented: {
    assetType: 'CONSOLE' | 'CONTROLLER' | 'GAME_DISC';
    serialOrTitle: string;
    dailyRateToman: number;
  }[];
  rentedOutAtMs: number;
  dueReturnAtMs: number;
  returnedAtMs: number | null;
  lateFeePerHourToman: number;
  totalCollectedToman: number;
  status: 'ACTIVE_OUT' | 'OVERDUE' | 'RETURNED';
}

export interface Reservation {
  id: string;
  stationId: string;
  stationName: string;
  customerId: string | null;
  customerName: string;
  customerMobile: string;
  dateShamsi: string;
  startHour: number;
  startMinute: number;
  durationMinutes: number;
  controllers: 1 | 2 | 3 | 4;
  depositToman: number;
  notes?: string;
  status: 'CONFIRMED' | 'CHECKED_IN' | 'CANCELED' | 'NO_SHOW';
  createdAtMs: number;
}

export interface Shift {
  id: string;
  title: string;
  operatorId: string;
  operatorName: string;
  startedAtMs: number;
  closedAtMs: number | null;
  openingCashToman: number;
  expectedCashToman: number;
  actualCountedCashToman: number | null;
  posTotalToman: number;
  cardToCardTotalToman: number;
  walletUsedTotalToman: number;
  newCreditDebtToman: number;
  expensesCashToman: number;
  discrepancyToman: number;
  notes: string;
}

export interface Expense {
  id: string;
  title: string;
  category: 'RENT_BILLS' | 'BUFFET_RESTOCK' | 'EQUIPMENT_REPAIR' | 'STAFF_SALARY' | 'OTHER';
  amountToman: number;
  paidFrom: 'CASH_DRAWER' | 'BANK_CARD';
  shiftId: string;
  operatorId: string;
  createdAtMs: number;
}

export interface StaffMember {
  id: string;
  fullName: string;
  mobile: string;
  role: 'MANAGER' | 'CASHIER';
  active: boolean;
  shiftLabel: string;
  pinCode: string;
}

export interface AppSettings {
  id: string;
  venueName: string;
  branchName: string;
  theme: 'night' | 'day';
  voiceAlertEnabled: boolean;
  antiFraudEnabled: boolean;
  antiFraudSeconds: number;
  googleDriveBackupEnabled: boolean;
  smsGatewayEnabled: boolean;
  smsProvider: 'KAVENEGAR' | 'MELIPAYAMAK' | 'FARAZ';
  activeOperatorId: string;
  activeOperatorName: string;
  lastBackupAtMs: number | null;
}

export type AuditActionType =
  | 'SESSION_STARTED'
  | 'SESSION_CANCELED'
  | 'INVOICE_CREATED'
  | 'INVOICE_EDITED'
  | 'MANUAL_RELAY_OVERRIDE'
  | 'UNREGISTERED_POWER_FRAUD_ALERT'
  | 'STOCK_MANUAL_ADJUST'
  | 'SHIFT_CLOSED'
  | 'SHIFT_DISCREPANCY'
  | 'WALLET_ADJUSTED'
  | 'RESERVATION_CANCELED'
  | 'EXPENSE_RECORDED';

export interface AuditLog {
  id: string;
  sequenceNumber: number;
  timestampMs: number;
  operatorId: string;
  operatorName: string;
  actionType: AuditActionType;
  severity: 'INFO' | 'WARNING' | 'CRITICAL_FRAUD';
  stationId?: string;
  description: string;
  metadataJson: string;
  previousHash: string;
  currentHash: string;
}

export interface SyncOutboxItem {
  id: string;
  entityTable: string;
  entityId: string;
  operation: 'PUT' | 'DELETE';
  payload: string;
  createdAtMs: number;
  retryCount: number;
  lastError?: string;
}
