import { db } from '../db/schema';
import { generateId } from '../utils/persian';
import type { AuditActionType, AuditLog } from '../types/domain';

const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function appendAuditLog(params: {
  operatorId: string;
  operatorName: string;
  actionType: AuditActionType;
  severity?: 'INFO' | 'WARNING' | 'CRITICAL_FRAUD';
  stationId?: string;
  description: string;
  metadata?: Record<string, unknown>;
}): Promise<AuditLog> {
  const lastLog = await db.auditLogs.orderBy('sequenceNumber').last();
  const sequenceNumber = (lastLog?.sequenceNumber ?? 0) + 1;
  const previousHash = lastLog?.currentHash ?? GENESIS_HASH;
  const timestampMs = Date.now();
  const metadataJson = JSON.stringify(params.metadata ?? {});
  const payload = `${previousHash}|${sequenceNumber}|${timestampMs}|${params.operatorId}|${params.actionType}|${metadataJson}`;
  const currentHash = await sha256Hex(payload);

  const entry: AuditLog = {
    id: generateId('audit'),
    sequenceNumber,
    timestampMs,
    operatorId: params.operatorId,
    operatorName: params.operatorName,
    actionType: params.actionType,
    severity: params.severity ?? 'INFO',
    stationId: params.stationId,
    description: params.description,
    metadataJson,
    previousHash,
    currentHash
  };

  await db.auditLogs.put(entry);
  return entry;
}

export async function verifyAuditChain(): Promise<{ valid: boolean; total: number; brokenAtSeq?: number }> {
  const logs = await db.auditLogs.orderBy('sequenceNumber').toArray();
  let expectedPrev = GENESIS_HASH;

  for (const log of logs) {
    if (log.previousHash !== expectedPrev) {
      return { valid: false, total: logs.length, brokenAtSeq: log.sequenceNumber };
    }
    const payload = `${log.previousHash}|${log.sequenceNumber}|${log.timestampMs}|${log.operatorId}|${log.actionType}|${log.metadataJson}`;
    const recomputed = await sha256Hex(payload);
    if (recomputed !== log.currentHash) {
      return { valid: false, total: logs.length, brokenAtSeq: log.sequenceNumber };
    }
    expectedPrev = log.currentHash;
  }

  return { valid: true, total: logs.length };
}
