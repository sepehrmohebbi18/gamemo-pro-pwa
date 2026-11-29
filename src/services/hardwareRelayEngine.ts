import { db } from '../db/schema';
import type { Station } from '../types/domain';
import { appendAuditLog } from './auditLogService';

const BRIDGE_WS_URL = 'ws://127.0.0.1:45678';

function buildRelayUrl(station: Station, turnOn: boolean): string | null {
  const { protocol, ipAddress, port, channel } = station.relayConfig;
  if (!ipAddress || protocol === 'NONE' || protocol === 'MQTT_BRIDGE') return null;
  const base = `http://${ipAddress}:${port || 80}`;

  if (protocol === 'TASMOTA_HTTP') {
    const cmd = turnOn ? `Power${channel}%20On` : `Power${channel}%20Off`;
    return `${base}/cm?cmnd=${cmd}`;
  }
  if (protocol === 'SHELLY_GEN1_HTTP') {
    return `${base}/relay/${channel}?turn=${turnOn ? 'on' : 'off'}`;
  }
  if (protocol === 'SHELLY_GEN2_RPC') {
    return `${base}/rpc/Switch.Set?id=${channel}&on=${turnOn ? 'true' : 'false'}`;
  }
  if (protocol === 'ESP_HTTP') {
    return `${base}/relay?ch=${channel}&state=${turnOn ? '1' : '0'}`;
  }
  return null;
}

async function sendViaBridge(payload: Record<string, unknown>): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const ws = new WebSocket(BRIDGE_WS_URL);
      const timer = setTimeout(() => {
        ws.close();
        resolve(false);
      }, 1500);

      ws.onopen = () => {
        ws.send(JSON.stringify(payload));
        clearTimeout(timer);
        ws.close();
        resolve(true);
      };
      ws.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
    } catch {
      resolve(false);
    }
  });
}

export async function switchStationRelay(station: Station, turnOn: boolean, reason: string): Promise<{ ok: boolean; via: string }> {
  if (station.relayConfig.protocol === 'NONE') {
    await db.stations.update(station.id, {
      hardwareState: {
        ...station.hardwareState,
        isRelayOn: turnOn,
        lastPingMs: Date.now()
      }
    });
    return { ok: true, via: 'SIMULATED' };
  }

  const directUrl = buildRelayUrl(station, turnOn);
  if (directUrl) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 1600);
      await fetch(directUrl, {
        method: 'GET',
        signal: controller.signal,
        // @ts-expect-error Chrome Private Network Access option
        targetAddressSpace: 'local'
      });
      clearTimeout(t);
      await db.stations.update(station.id, {
        hardwareState: {
          ...station.hardwareState,
          isRelayOn: turnOn,
          online: true,
          lastPingMs: Date.now()
        }
      });
      return { ok: true, via: 'DIRECT_HTTP' };
    } catch {
      // فالبک خودکار به بریج لوکال
      const bridged = await sendViaBridge({
        type: 'HTTP_PROXY_GET',
        url: directUrl,
        stationId: station.id,
        reason
      });
      await db.stations.update(station.id, {
        hardwareState: {
          ...station.hardwareState,
          isRelayOn: turnOn,
          lastPingMs: Date.now()
        }
      });
      return { ok: bridged, via: bridged ? 'LAN_BRIDGE' : 'OFFLINE_QUEUED' };
    }
  }

  const mqttOk = await sendViaBridge({
    type: 'SET',
    topic: station.relayConfig.mqttTopic ?? `gamemo/${station.id}`,
    on: turnOn,
    stationId: station.id,
    reason
  });

  await db.stations.update(station.id, {
    hardwareState: {
      ...station.hardwareState,
      isRelayOn: turnOn,
      lastPingMs: Date.now()
    }
  });
  return { ok: mqttOk, via: mqttOk ? 'MQTT_BRIDGE' : 'OFFLINE_LOCAL' };
}

export async function evaluateAntiFraudForStations(
  stations: Station[],
  thresholdSec: number,
  operatorId: string,
  operatorName: string
): Promise<Station[]> {
  const now = Date.now();
  const alerted: Station[] = [];

  for (const st of stations) {
    const isUnregisteredPower =
      st.status === 'FREE' &&
      st.hardwareState.isRelayOn &&
      st.hardwareState.currentWatts >= st.relayConfig.powerThresholdWatts;

    if (isUnregisteredPower) {
      if (!st.hardwareState.unregisteredOnSinceMs) {
        await db.stations.update(st.id, {
          hardwareState: { ...st.hardwareState, unregisteredOnSinceMs: now }
        });
      } else if (now - st.hardwareState.unregisteredOnSinceMs >= thresholdSec * 1000) {
        alerted.push(st);
        await db.stations.update(st.id, {
          hardwareState: { ...st.hardwareState, unregisteredOnSinceMs: now }
        });
        await appendAuditLog({
          operatorId,
          operatorName,
          actionType: 'UNREGISTERED_POWER_FRAUD_ALERT',
          severity: 'CRITICAL_FRAUD',
          stationId: st.id,
          description: `مصرف برق غیرمجاز (${st.hardwareState.currentWatts} وات) در ایستگاه آزاد ${st.name} بدون سشن فعال`,
          metadata: { watts: st.hardwareState.currentWatts, thresholdWatts: st.relayConfig.powerThresholdWatts }
        });
      }
    } else if (st.hardwareState.unregisteredOnSinceMs !== null) {
      await db.stations.update(st.id, {
        hardwareState: { ...st.hardwareState, unregisteredOnSinceMs: null }
      });
    }
  }

  return alerted;
}
