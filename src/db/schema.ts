import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  AuditLog,
  BuffetCategory,
  BuffetProduct,
  ConsoleRental,
  ControllerAsset,
  Customer,
  Expense,
  GameSession,
  InventoryLog,
  Invoice,
  QrOrder,
  Reservation,
  Shift,
  StaffMember,
  Station,
  SyncOutboxItem,
  Tariff,
  Tournament,
  WalletLedgerEntry
} from '../types/domain';

export class GameMoEnterpriseDB extends Dexie {
  stations!: Table<Station, string>;
  sessions!: Table<GameSession, string>;
  tariffs!: Table<Tariff, string>;
  buffetCategories!: Table<BuffetCategory, string>;
  buffetProducts!: Table<BuffetProduct, string>;
  inventoryLogs!: Table<InventoryLog, string>;
  customers!: Table<Customer, string>;
  walletLedger!: Table<WalletLedgerEntry, string>;
  invoices!: Table<Invoice, string>;
  qrOrders!: Table<QrOrder, string>;
  tournaments!: Table<Tournament, string>;
  controllers!: Table<ControllerAsset, string>;
  rentals!: Table<ConsoleRental, string>;
  reservations!: Table<Reservation, string>;
  shifts!: Table<Shift, string>;
  expenses!: Table<Expense, string>;
  staff!: Table<StaffMember, string>;
  appSettings!: Table<AppSettings, string>;
  auditLogs!: Table<AuditLog, string>;
  syncOutbox!: Table<SyncOutboxItem, string>;

  constructor() {
    super('GameMoEnterpriseDB_v1');
    this.version(1).stores({
      stations: 'id, category, status, activeSessionId, sortOrder, updatedAt',
      sessions: 'id, stationId, customerId, status, startMs, updatedAt',
      tariffs: 'id, category, isVip',
      buffetCategories: 'id, sortOrder',
      buffetProducts: 'id, categoryId, sku, stockQty',
      inventoryLogs: 'id, productId, type, timestampMs',
      customers: 'id, &subscriptionCode, &mobile, fullName, walletBalanceToman',
      walletLedger: 'id, customerId, type, createdAtMs',
      invoices: 'id, &invoiceNumber, sessionId, customerId, shiftId, createdAtMs',
      qrOrders: 'id, stationId, status, createdAtMs',
      tournaments: 'id, status, createdAtMs',
      controllers: 'id, &serialNumber, assignedStationId, healthStatus',
      rentals: 'id, customerId, status, dueReturnAtMs',
      reservations: 'id, stationId, customerId, status, dateShamsi, startHour',
      shifts: 'id, operatorId, startedAtMs, closedAtMs',
      expenses: 'id, category, shiftId, createdAtMs',
      staff: 'id, role, active',
      appSettings: 'id',
      auditLogs: 'id, &sequenceNumber, actionType, severity, timestampMs',
      syncOutbox: 'id, entityTable, createdAtMs, retryCount'
    });
  }
}

export const db = new GameMoEnterpriseDB();
