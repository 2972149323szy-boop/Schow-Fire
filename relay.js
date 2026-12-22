// 极简中转服务器：最多两个人连进来，互相转发消息。
// 用于“虚拟局域网 / 直连”模式（房间主机内置），也可以单独用 `node server.js` 跑在云服务器上。
const { WebSocketServer } = require('ws');

// 先试 '::'（同时收 IPv4 和 IPv6），系统关了 IPv6 时退回只收 IPv4
function startRelay(port = 7788) {
  return listen(port, '::').catch((e) => (e && e.code === 'EADDRINUSE' ? Promise.reject(e) : listen(port, '0.0.0.0')));
}
function listen(port, host) {
  return new Promise((resolve, reject) => {
    const wss = new WebSocketServer({ port, host });
    const clients = new Set();
    wss.on('connection', (ws) => {
      if (clients.size >= 2) {
        ws.send(JSON.stringify({ t: 'full' }));
        ws.close();
        return;
      }
      clients.add(ws);
      ws.on('message', (data, isBinary) => {
        for (const c of clients) {
          if (c !== ws && c.readyState === 1) c.send(data, { binary: isBinary });
        }
      });
      ws.on('close', () => {
        clients.delete(ws);
        for (const c of clients) if (c.readyState === 1) c.send(JSON.stringify({ t: 'gone' })); // 对方连接断了（可能会重连）
      });
    });
    wss.on('listening', () => resolve(wss));
    wss.on('error', reject);
  });
}

module.exports = { startRelay };
