import { WebSocketServer } from 'ws';

let wss = null;

export function attachStockWebSocket(httpServer) {
  wss = new WebSocketServer({ server: httpServer, path: '/ws/stock' });

  wss.on('error', (err) => {
    if (err.code !== 'EADDRINUSE') {
      console.error('WebSocketServer error:', err);
    }
  });

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({
        type: 'CONNECTED',
        message: 'Subscribed to MediFind real-time stock updates',
        timestamp: new Date().toISOString(),
      })
    );
  });

  return wss;
}

export function broadcastStockUpdate({ pharmacyId, medicineId, delta = 0, source = 'stock_change' }) {
  if (!wss) return 0;
  const payload = JSON.stringify({
    type: 'STOCK_UPDATED',
    pharmacyId,
    medicineId,
    delta,
    source,
    timestamp: new Date().toISOString(),
  });

  let sent = 0;
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(payload);
      sent += 1;
    }
  }
  return sent;
}
