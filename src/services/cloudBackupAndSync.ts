import { db } from '../db/schema';
import { generateId } from '../utils/persian';

export async function enqueueSyncOutbox(
  entityTable: string,
  entityId: string,
  operation: 'PUT' | 'DELETE',
  payload: unknown
): Promise<void> {
  await db.syncOutbox.put({
    id: generateId('outbox'),
    entityTable,
    entityId,
    operation,
    payload: JSON.stringify(payload),
    createdAtMs: Date.now(),
    retryCount: 0
  });
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: 600000,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function exportEncryptedSnapshot(passphrase: string): Promise<Blob> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('رمز بکاپ باید حداقل ۴ کاراکتر باشد');
  }

  const snapshot = {
    version: 1,
    exportedAtMs: Date.now(),
    tables: {
      stations: await db.stations.toArray(),
      sessions: await db.sessions.toArray(),
      tariffs: await db.tariffs.toArray(),
      buffetCategories: await db.buffetCategories.toArray(),
      buffetProducts: await db.buffetProducts.toArray(),
      inventoryLogs: await db.inventoryLogs.toArray(),
      customers: await db.customers.toArray(),
      walletLedger: await db.walletLedger.toArray(),
      invoices: await db.invoices.toArray(),
      qrOrders: await db.qrOrders.toArray(),
      tournaments: await db.tournaments.toArray(),
      controllers: await db.controllers.toArray(),
      rentals: await db.rentals.toArray(),
      reservations: await db.reservations.toArray(),
      shifts: await db.shifts.toArray(),
      expenses: await db.expenses.toArray(),
      staff: await db.staff.toArray(),
      appSettings: await db.appSettings.toArray(),
      auditLogs: await db.auditLogs.toArray()
    }
  };

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(snapshot));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext));

  const packed = new Uint8Array(16 + 12 + encrypted.byteLength);
  packed.set(salt, 0);
  packed.set(iv, 16);
  packed.set(encrypted, 28);

  await db.appSettings.update('default', { lastBackupAtMs: Date.now() });
  return new Blob([packed], { type: 'application/octet-stream' });
}

export async function importEncryptedSnapshot(fileBuffer: ArrayBuffer, passphrase: string): Promise<void> {
  const bytes = new Uint8Array(fileBuffer);
  if (bytes.byteLength < 44) {
    throw new Error('فایل بکاپ معتبر نیست');
  }

  const salt = bytes.slice(0, 16);
  const iv = bytes.slice(16, 28);
  const ciphertext = bytes.slice(28);
  const key = await deriveAesKey(passphrase, salt);

  let decrypted: ArrayBuffer;
  try {
    decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  } catch {
    throw new Error('رمز عبور اشتباه است یا فایل بکاپ آسیب دیده');
  }

  const parsed = JSON.parse(new TextDecoder().decode(decrypted));
  const tables = parsed?.tables;
  if (!tables || !Array.isArray(tables.stations)) {
    throw new Error('ساختار اسنپ‌شات نامعتبر است');
  }

  await db.transaction(
    'rw',
    [
      db.stations,
      db.sessions,
      db.tariffs,
      db.buffetCategories,
      db.buffetProducts,
      db.inventoryLogs,
      db.customers,
      db.walletLedger,
      db.invoices,
      db.qrOrders,
      db.tournaments,
      db.controllers,
      db.rentals,
      db.reservations,
      db.shifts,
      db.expenses,
      db.staff,
      db.appSettings,
      db.auditLogs
    ],
    async () => {
      await db.stations.clear();
      await db.sessions.clear();
      await db.tariffs.clear();
      await db.buffetCategories.clear();
      await db.buffetProducts.clear();
      await db.inventoryLogs.clear();
      await db.customers.clear();
      await db.walletLedger.clear();
      await db.invoices.clear();
      await db.qrOrders.clear();
      await db.tournaments.clear();
      await db.controllers.clear();
      await db.rentals.clear();
      await db.reservations.clear();
      await db.shifts.clear();
      await db.expenses.clear();
      await db.staff.clear();
      await db.appSettings.clear();
      await db.auditLogs.clear();

      if (tables.stations?.length) await db.stations.bulkPut(tables.stations);
      if (tables.sessions?.length) await db.sessions.bulkPut(tables.sessions);
      if (tables.tariffs?.length) await db.tariffs.bulkPut(tables.tariffs);
      if (tables.buffetCategories?.length) await db.buffetCategories.bulkPut(tables.buffetCategories);
      if (tables.buffetProducts?.length) await db.buffetProducts.bulkPut(tables.buffetProducts);
      if (tables.inventoryLogs?.length) await db.inventoryLogs.bulkPut(tables.inventoryLogs);
      if (tables.customers?.length) await db.customers.bulkPut(tables.customers);
      if (tables.walletLedger?.length) await db.walletLedger.bulkPut(tables.walletLedger);
      if (tables.invoices?.length) await db.invoices.bulkPut(tables.invoices);
      if (tables.qrOrders?.length) await db.qrOrders.bulkPut(tables.qrOrders);
      if (tables.tournaments?.length) await db.tournaments.bulkPut(tables.tournaments);
      if (tables.controllers?.length) await db.controllers.bulkPut(tables.controllers);
      if (tables.rentals?.length) await db.rentals.bulkPut(tables.rentals);
      if (tables.reservations?.length) await db.reservations.bulkPut(tables.reservations);
      if (tables.shifts?.length) await db.shifts.bulkPut(tables.shifts);
      if (tables.expenses?.length) await db.expenses.bulkPut(tables.expenses);
      if (tables.staff?.length) await db.staff.bulkPut(tables.staff);
      if (tables.appSettings?.length) await db.appSettings.bulkPut(tables.appSettings);
      if (tables.auditLogs?.length) await db.auditLogs.bulkPut(tables.auditLogs);
    }
  );
}

// بکاپ خودکار Google Drive طبق بخش ۱۴ تا زمان تأیید کارفرما غیرفعال است
export async function syncOutboxToCloudIfEnabled(): Promise<{ flushed: number; disabled: boolean }> {
  const settings = await db.appSettings.get('default');
  if (!settings?.googleDriveBackupEnabled) {
    return { flushed: 0, disabled: true };
  }
  return { flushed: 0, disabled: false };
}
