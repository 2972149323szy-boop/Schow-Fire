// 极简 UPnP：找到家里路由器，请它把某个 TCP 端口转发到本机（直连开房用），退出时删掉
const dgram = require('dgram');

const SERVICES = ['urn:schemas-upnp-org:service:WANIPConnection:1', 'urn:schemas-upnp-org:service:WANIPConnection:2', 'urn:schemas-upnp-org:service:WANPPPConnection:1'];

function discover(timeout = 2500) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    const found = new Set();
    let finished = false;
    const done = () => { if (finished) return; finished = true; try { sock.close(); } catch (e) {} resolve([...found]); };
    sock.on('error', done);
    sock.on('message', (b) => { const m = /LOCATION:\s*(\S+)/i.exec(b.toString()); if (m) found.add(m[1]); });
    sock.bind(0, () => {
      for (const st of ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', ...SERVICES]) {
        const q = `M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${st}\r\n\r\n`;
        try { sock.send(q, 1900, '239.255.255.250'); } catch (e) {}
      }
    });
    setTimeout(done, timeout);
  });
}

async function fetchText(url, opts = {}, ms = 3000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, { ...opts, signal: ac.signal }); return { status: r.status, text: await r.text() }; }
  finally { clearTimeout(t); }
}

// 本机连路由器用的是哪个 IP
function localIpFor(host) {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    s.on('error', () => { try { s.close(); } catch (e) {} resolve(null); });
    s.connect(1900, host, () => { const a = s.address().address; s.close(); resolve(a); });
  });
}

async function findGateway() {
  for (const loc of await discover()) {
    try {
      const { text } = await fetchText(loc);
      for (const svc of SERVICES) {
        const i = text.indexOf(`<serviceType>${svc}</serviceType>`);
        if (i < 0) continue;
        const m = /<controlURL>\s*([^<]+?)\s*<\/controlURL>/.exec(text.slice(i));
        if (!m) continue;
        const control = new URL(m[1], loc).href;
        const localIp = await localIpFor(new URL(loc).hostname);
        if (localIp) return { control, svc, localIp };
      }
    } catch (e) {}
  }
  return null;
}

async function soap(gw, action, args = {}) {
  const body = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${gw.svc}">${Object.entries(args).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</u:${action}></s:Body></s:Envelope>`;
  const r = await fetchText(gw.control, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${gw.svc}#${action}"` }, body });
  if (r.status !== 200) throw new Error(action + ' ' + r.status);
  return r.text;
}

const isPrivate = (ip) => !ip || /^(10\.|127\.|0\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip);

let gwCache = null;
async function probe() {
  try {
    const gw = gwCache || (gwCache = await findGateway());
    if (!gw) return { ok: false };
    let external = null;
    try { external = (/<NewExternalIPAddress>([^<]*)</.exec(await soap(gw, 'GetExternalIPAddress')) || [])[1] || null; } catch (e) {}
    return { ok: true, external, public: !!external && !isPrivate(external) };
  } catch (e) { return { ok: false }; }
}

let mapped = null;
async function mapPort(port) {
  const info = await probe();
  if (!info.ok) return info;
  const gw = gwCache;
  const args = (lease) => ({ NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP', NewInternalPort: port, NewInternalClient: gw.localIp, NewEnabled: 1, NewPortMappingDescription: 'DeckDuel', NewLeaseDuration: lease });
  try {
    try { await soap(gw, 'AddPortMapping', args(7200)); } catch (e) { await soap(gw, 'AddPortMapping', args(0)); } // 有的路由器只接受永久映射
    mapped = { gw, port };
    return { ...info, mapped: true };
  } catch (e) { return { ...info, mapped: false }; }
}

async function unmap() {
  if (!mapped) return;
  const { gw, port } = mapped; mapped = null;
  try { await soap(gw, 'DeletePortMapping', { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP' }); } catch (e) {}
}

module.exports = { probe, mapPort, unmap };
