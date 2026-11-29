// بریج لوکال شبکه LAN برای رله‌های Sonoff/Tasmota، Shelly و MQTT
// اجرا روی PC صندوق: node bridge/lan-bridge.js
import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = 45678;
const relayCache = new Map();

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: true, service: 'gamemo-lan-bridge', relays: Object.fromEntries(relayCache) }));
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.on('message', async (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'HTTP_PROXY_GET' && typeof msg.url === 'string') {
        const resp = await fetch(msg.url);
        const text = await resp.text();
        ws.send(JSON.stringify({ ok: resp.ok, status: resp.status, body: text }));
        return;
      }
      if (msg.type === 'SET' && msg.stationId) {
        relayCache.set(msg.stationId, { on: Boolean(msg.on), updatedAt: Date.now(), topic: msg.topic });
        ws.send(JSON.stringify({ ok: true, cached: relayCache.get(msg.stationId) }));
        return;
      }
      if (msg.type === 'STATUS') {
        ws.send(JSON.stringify({ ok: true, relays: Object.fromEntries(relayCache) }));
      }
    } catch (err) {
      ws.send(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'BRIDGE_ERROR' }));
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[GameMo LAN Bridge] آماده روی ws://127.0.0.1:${PORT}`);
});
