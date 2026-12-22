const { app, BrowserWindow, ipcMain, Menu, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { startRelay } = require('./relay');
const upnp = require('./upnp');

// 联机时把真实 IP（含 IPv6 公网地址）交给对方，IPv6 才能直接互连；默认会被 Chromium 换成 .local 假名
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

const PORT = 7788;
let relay = null;
let win = null;

// 用自定义协议 app:// 加载游戏文件（file:// 下浏览器不允许 fetch 读取模型和音效）
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
const MIME = { '.svg': 'image/svg+xml',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.json': 'application/json', '.ogg': 'audio/ogg',
};
const GAME_ROOT = path.join(__dirname, 'game');

// 网卡分类：虚拟局域网 / 加速器梯子 / 普通局域网；另外收集 IPv6 公网地址
const VLAN_RE = /zerotier|radmin|oray|蒲公英|tailscale|hamachi|^zt/i;
const VPN_RE = /clash|mihomo|meta|wintun|tun|tap|v2ray|xray|sing|wireguard|warp|nordlynx|openvpn|vpn|加速/i;
function netScan() {
  const lan = [], vlan = [], vpn = [], v6 = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.internal) continue;
      if (a.family === 'IPv6') { if (/^[23]/.test(a.address)) v6.push({ name, address: a.address }); continue; }
      if (a.family !== 'IPv4' || a.address.startsWith('169.254.')) continue;
      if (VLAN_RE.test(name) || /^(25|26)\./.test(a.address) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address)) vlan.push({ name, address: a.address });
      else if (/^198\.1[89]\./.test(a.address) || VPN_RE.test(name)) vpn.push({ name, address: a.address });
      else lan.push({ name, address: a.address });
    }
  }
  return { lan, vlan, vpn, v6: v6.slice(0, 3) };
}
// 代理 / 加速器常用“假 IP”接管 DNS：解析一个国内域名，拿到的是 198.18.x / 0.x 这类地址就说明 DNS 被接管了
async function fakeDns() {
  try {
    const { address } = await require('dns').promises.lookup('stun.miwifi.com', { family: 4 });
    return /^(198\.1[89]\.|0\.|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address) ? address : null;
  } catch (e) { return null; }
}

ipcMain.handle('host-direct', async () => {
  try {
    if (!relay) relay = await startRelay(PORT);
  } catch (e) {
    // 端口被占用：多半是已经开过了，直接复用
    if (!(e && e.code === 'EADDRINUSE')) return { ok: false, error: String(e && e.message) };
  }
  const n = netScan();
  const up = await upnp.mapPort(PORT).catch(() => ({ ok: false }));
  return { ok: true, port: PORT, ...n, upnp: up };
});

ipcMain.handle('net-info', async () => {
  const n = netScan();
  const fake = await fakeDns();
  if (fake) n.vpn.push({ name: `代理软件（DNS 被接管，解析到 ${fake}）`, address: fake });
  return { ...n, upnp: await upnp.probe().catch(() => ({ ok: false })) };
});

ipcMain.handle('toggle-fullscreen', () => {
  if (win) win.setFullScreen(!win.isFullScreen());
});

// 2026-12-12 对局记录器：游戏把最近的击杀记录（JSON 文本）交过来，写到 用户数据目录/matchlog.json（Mac：~/Library/Application Support/Schow Fire/）
ipcMain.handle('save-match-log', async (_e, text) => {
  if (typeof text !== 'string' || text.length > 4e6) return null;   // 只收字符串，最多 4 MB
  const file = path.join(app.getPath('userData'), 'matchlog.json');
  try { await fs.promises.writeFile(file, text, 'utf8'); return file; } catch (e) { return null; }
});

function createWindow() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1366,
    height: 800,
    title: 'Schow Fire',
    backgroundColor: '#0d1117',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  win.loadURL('app://game/index.html' + (process.argv.includes('--tide-preview') ? '?tide=1' : ''));
  // 网络检测自检：DECK_NETDIAG=1 时跑一遍网络检测，打印结果后退出
  if (process.env.DECK_NETDIAG) {
    setTimeout(async () => {
      const r = await win.webContents.executeJavaScript(`DeckNet.diagnose().then((r) => JSON.stringify(r))`);
      console.log('NETDIAG', r);
      app.quit();
    }, 2000);
  }
  // 自检模式：DECK_SMOKE=1 时启动后检查模型是否加载成功，然后退出
  if (process.env.DECK_SMOKE) {
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('[renderer]', msg); });
    setTimeout(async () => {
      const r = await win.webContents.executeJavaScript(`(async()=>{for(let i=0;i<60&&document.getElementById('btnPractice').disabled;i++)await new Promise(r=>setTimeout(r,250));document.getElementById('btnPractice').click();await new Promise(r=>setTimeout(r,1500));return JSON.stringify({fp:__dd.FP.ready,running:__dd.G.running,err:document.getElementById('errMain').textContent,real:!!(__dd.op.model&&__dd.op.model.real)})})()`);
      console.log('SMOKE', r);
      app.quit();
    }, 1500);
  }
}

app.whenReady().then(() => {
  protocol.handle('app', async (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    const file = path.normalize(path.join(GAME_ROOT, rel));
    if (!file.startsWith(GAME_ROOT)) return new Response('forbidden', { status: 403 });
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' } });
    } catch (e) {
      return new Response('not found', { status: 404 });
    }
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());
// 退出前删掉路由器上的端口转发
let unmapped = false;
app.on('before-quit', (e) => {
  if (unmapped) return;
  e.preventDefault(); unmapped = true;
  Promise.race([upnp.unmap(), new Promise((r) => setTimeout(r, 1500))]).finally(() => app.quit());
});
