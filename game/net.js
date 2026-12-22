// 联机层：对外接口 send(obj) / onMessage / onOpen(resumed) / onClose / onReconnecting / onStage / onPaths
//   1) 房间码：两条“牵线”通道同时跑，谁先通用谁，之后数据在两台电脑之间直接走（WebRTC）
//        · PeerJS 公共服务器（国外）
//        · 国内备用：公共 MQTT 服务器（EMQX，另加 HiveMQ），牵线内容用房间码加密，服务器看不到
//   2) 直连：WebSocket 连到开房那台电脑上的内置中转（IPv6 公网 / 路由器自动开端口 / 虚拟局域网）
//   连上后每秒互发心跳；断线 20 秒内自动重连，分数保留
(function () {
  const PeerCtor = window.Peer || (window.peerjs && window.peerjs.Peer);
  const PREFIX = 'deckduel-v1-';
  const ICE = [
    { urls: 'stun:stun.miwifi.com:3478' },
    { urls: 'stun:stun.chat.bilibili.com:3478' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
  ];
  const PEER_CFG = { debug: 1, config: { iceServers: ICE } };
  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const DIRECT_PORT = 7788;
  const RECONNECT_MS = 20000;
  const qs = new URLSearchParams(location.search);
  const NO_PJ = qs.has('nopj'), NO_MQ = qs.has('nomq'); // 测试用：只走其中一条牵线通道
  const DIRECT_FAIL = '连不上这个地址。确认对方已开房；IPv6 直连要两边都有 IPv6、对方光猫/路由器没挡入站连接；虚拟局域网要两边在同一个网络里；对方 Windows 防火墙弹窗要点“允许”。';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const enc = new TextEncoder(), dec = new TextDecoder();
  const randId = (n = 8) => Math.random().toString(36).slice(2, 2 + n);
  function randomCode() {
    let s = '';
    for (let i = 0; i < 5; i++) s += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
    return s;
  }
  // 一组 Promise 里任意一个返回 'ok' 就算成功；全部失败或超时返回 false
  const firstOk = (ps, ms) => new Promise((res) => {
    let left = ps.length;
    const t = setTimeout(() => res(false), ms);
    ps.forEach((p) => p.then((r) => {
      if (r === 'ok') { clearTimeout(t); res(true); } else if (--left === 0) { clearTimeout(t); res(false); }
    }));
  });
  function gathered(pc, ms) {
    return new Promise((r) => {
      if (pc.iceGatheringState === 'complete') return r();
      const t = setTimeout(r, ms);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } });
    });
  }

  // ---------- 极简 MQTT 3.1.1 客户端（WebSocket，只用 QoS 0） ----------
  function mqStr(s) { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
  function mqPacket(type, body) {
    const len = []; let n = body.length;
    do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; len.push(d); } while (n > 0);
    const out = new Uint8Array(1 + len.length + body.length);
    out[0] = type; out.set(len, 1); out.set(body, 1 + len.length);
    return out;
  }
  class Mqtt {
    constructor(url) { this.url = url; this.subs = new Map(); this.ok = false; this.buf = new Uint8Array(0); this.pid = 1; this.onclose = null; }
    connect(ms = 7000) {
      return new Promise((resolve, reject) => {
        let settled = false; const t0 = performance.now();
        const fail = (e) => { if (!settled) { settled = true; clearTimeout(timer); reject(e); } };
        const timer = setTimeout(() => { fail(new Error('timeout')); this.close(); }, ms);
        let ws;
        try { ws = new WebSocket(this.url, 'mqtt'); } catch (e) { fail(e); return; }
        ws.binaryType = 'arraybuffer'; this.ws = ws;
        ws.onopen = () => ws.send(mqPacket(0x10, [...mqStr('MQTT'), 4, 0x02, 0, 60, ...mqStr('dd' + randId(10))]));
        ws.onmessage = (ev) => {
          const d = new Uint8Array(ev.data), nb = new Uint8Array(this.buf.length + d.length);
          nb.set(this.buf); nb.set(d, this.buf.length); this.buf = nb;
          this._parse((type, body) => {
            const kind = type >> 4;
            if (kind === 2) { // CONNACK
              if (body[1] === 0) {
                this.ok = true; this.ms = Math.round(performance.now() - t0); settled = true; clearTimeout(timer);
                this.ping = setInterval(() => this._send(new Uint8Array([0xc0, 0])), 25000);
                resolve(this);
              } else fail(new Error('refused ' + body[1]));
            } else if (kind === 3) { // PUBLISH
              const qos = (type >> 1) & 3, tl = (body[0] << 8) | body[1];
              const topic = dec.decode(body.subarray(2, 2 + tl));
              const cb = this.subs.get(topic);
              if (cb) cb(body.subarray(2 + tl + (qos ? 2 : 0)));
            }
          });
        };
        ws.onerror = () => {};
        ws.onclose = () => {
          const was = this.ok; this.ok = false; clearInterval(this.ping);
          fail(new Error('closed'));
          if (was && this.onclose) this.onclose();
        };
      });
    }
    _parse(cb) {
      for (;;) {
        const b = this.buf; if (b.length < 2) return;
        let mul = 1, len = 0, i = 1, byte;
        do { if (i >= b.length) return; byte = b[i++]; len += (byte & 127) * mul; mul *= 128; } while (byte & 128);
        if (b.length < i + len) return;
        const type = b[0], body = b.slice(i, i + len);
        this.buf = b.slice(i + len);
        cb(type, body);
      }
    }
    _send(u8) { if (this.ws && this.ws.readyState === 1) this.ws.send(u8); }
    sub(topic, cb) {
      this.subs.set(topic, cb);
      const id = (this.pid++ & 0xffff) || 1;
      this._send(mqPacket(0x82, [id >> 8, id & 255, ...mqStr(topic), 0]));
    }
    pub(topic, payload) {
      const t = mqStr(topic), body = new Uint8Array(t.length + payload.length);
      body.set(t); body.set(payload, t.length);
      this._send(mqPacket(0x30, body));
    }
    close() { clearInterval(this.ping); this.ok = false; try { this.ws && this.ws.close(); } catch (e) {} }
  }

  // ---------- 用房间码加密的牵线频道（同时连所有备用服务器，消息按随机 IV 去重） ----------
  async function roomKeys(code) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('deckduel-room|' + code)));
    const topic = 'deckduel/v1/' + [...h.subarray(0, 10)].map((x) => x.toString(16).padStart(2, '0')).join('');
    const kraw = await crypto.subtle.digest('SHA-256', enc.encode('deckduel-key|' + code));
    const key = await crypto.subtle.importKey('raw', kraw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    return { topic, key };
  }
  class Signal {
    constructor(code) { this.code = code; this.clients = []; this.seen = new Set(); this.handlers = new Map(); this.state = 'starting'; }
    async start() {
      const k = await roomKeys(this.code); this.base = k.topic; this.key = k.key;
      return new Promise((res, rej) => {
        let fails = 0;
        BROKERS.forEach((u) => {
          const c = new Mqtt(u);
          c.connect().then(() => {
            if (this.state === 'closed') { c.close(); return; }
            this.clients.push(c);
            c.onclose = () => { if (this.state === 'ok' && !this.clients.some((x) => x.ok)) this.state = 'dead'; };
            for (const [t, cb] of this.handlers) c.sub(t, (p) => this._in(p, cb));
            if (this.state === 'starting') { this.state = 'ok'; res(this); }
          }, () => {
            if (++fails === BROKERS.length && this.state === 'starting') { this.state = 'dead'; rej(new Error('备用牵线服务器连不上')); }
          });
        });
      });
    }
    get ok() { return this.state === 'ok' && this.clients.some((c) => c.ok); }
    on(sub, cb) { // 需要先有 base（用 makeSignal 创建）
      const t = this.base + '/' + sub;
      this.handlers.set(t, cb);
      for (const c of this.clients) c.sub(t, (p) => this._in(p, cb));
    }
    async _in(p, cb) {
      try {
        const iv = p.slice(0, 12), tag = iv.join(',');
        if (this.seen.has(tag)) return;
        this.seen.add(tag);
        const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, this.key, p.slice(12));
        cb(JSON.parse(dec.decode(pt)));
      } catch (e) {}
    }
    async send(sub, obj) {
      if (!this.key) return;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, enc.encode(JSON.stringify(obj))));
      const p = new Uint8Array(12 + ct.length); p.set(iv); p.set(ct, 12);
      for (const c of this.clients) if (c.ok) c.pub(this.base + '/' + sub, p);
    }
    close() { this.state = 'closed'; this.clients.forEach((c) => c.close()); this.clients = []; }
  }
  // 先算好 topic 再注册回调，避免 start 之前 on() 拿不到 base
  async function makeSignal(code) {
    const s = new Signal(code);
    const k = await roomKeys(code); s.base = k.topic; s.key = k.key;
    return s;
  }

  // ---------- 三种传输统一包装成 { send, close, onOpen, onData, onClose } ----------
  function baseTr(kind) { return { kind, dead: false, onOpen: null, onData: null, onClose: null }; }
  function wrapPeerJS(conn) {
    const tr = baseTr('pj');
    const die = () => { if (tr.dead) return; tr.dead = true; tr.onClose && tr.onClose(); };
    conn.on('open', () => tr.onOpen && tr.onOpen());
    conn.on('data', (d) => tr.onData && tr.onData(d));
    conn.on('close', die); conn.on('error', die);
    tr.send = (o) => { if (conn.open) conn.send(o); };
    tr.close = () => { try { conn.close(); } catch (e) {} die(); };
    return tr;
  }
  function wrapDC(pc, dc) {
    const tr = baseTr('rtc'); tr.pc = pc;
    const die = () => { if (tr.dead) return; tr.dead = true; try { pc.close(); } catch (e) {} tr.onClose && tr.onClose(); };
    dc.onopen = () => tr.onOpen && tr.onOpen();
    if (dc.readyState === 'open') setTimeout(() => tr.onOpen && tr.onOpen(), 0);
    dc.onmessage = (e) => { try { tr.onData && tr.onData(JSON.parse(e.data)); } catch (x) {} };
    dc.onclose = die;
    pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') die(); });
    tr.send = (o) => { if (dc.readyState === 'open') dc.send(JSON.stringify(o)); };
    tr.close = () => { try { dc.close(); } catch (e) {} die(); };
    return tr;
  }
  function wrapWS(ws) {
    const tr = baseTr('ws');
    const die = () => { if (tr.dead) return; tr.dead = true; tr.onClose && tr.onClose(); };
    ws.onopen = () => tr.onOpen && tr.onOpen();
    ws.onmessage = (ev) => { try { tr.onData && tr.onData(JSON.parse(ev.data)); } catch (e) {} };
    ws.onclose = die;
    tr.send = (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
    tr.close = () => { try { ws.close(); } catch (e) {} die(); };
    return tr;
  }
  // 直连地址：IPv4 / IPv6（可带方括号）/ 域名，可选 :端口
  function parseAddr(s) {
    s = String(s || '').trim().replace(/^wss?:\/\//i, '').replace(/\/.*$/, '');
    let host = s, port = DIRECT_PORT, m;
    if ((m = /^\[([^\]]+)\](?::(\d+))?$/.exec(s))) { host = m[1]; if (m[2]) port = +m[2]; }
    else if ((s.match(/:/g) || []).length === 1) {
      const i = s.indexOf(':');
      if (!/^\d+$/.test(s.slice(i + 1))) return {};
      host = s.slice(0, i); port = +s.slice(i + 1);
    }
    if (!/^[0-9a-zA-Z.\-:]+$/.test(host) || port < 1 || port > 65535) return {};
    return { host, port };
  }

  class Net {
    constructor() {
      this.mode = null; // 'peer' | 'direct'
      this.isHost = false;
      this.connected = false;    // 对手在线
      this.reconnecting = false; // 断线后正在重连
      this.onMessage = () => {};
      this.onOpen = () => {};
      this.onClose = () => {};
      this.onStatus = () => {};
      this.onStage = () => {};
      this.onPaths = () => {};
      this.onReconnecting = () => {};
      this.rid = Math.random();
      this.peerInfo = null;
      this._reset();
      setInterval(() => this._tick(), 1000);
    }
    _reset() {
      this._active = null; this._cands = new Set(); this._peer = null; this._sig = null;
      this._pcs = new Set(); this._offers = new Map(); this._handled = new Set();
      this._everRid = null; this._peerKa = false; this._lastRecv = 0; this.code = null;
      this._joinWait = null; this._joinFlags = null; this._dialTarget = null; this._reconToken = null;
      clearTimeout(this._reconTimer); clearTimeout(this._joinTimer);
      this.reconnecting = false;
      this.paths = { pj: null, mq: null };
    }
    _setPath(k, v) { this.paths[k] = v; this.onPaths(this.paths); }
    pathText() {
      const t = (v) => (v === 'ok' ? '<b style="color:#7ee787">✓ 通</b>' : v === 'fail' ? '<b style="color:#ff8a7a">✗ 连不上</b>' : v === 'off' ? '关闭' : v === 'retry' ? '重连中…' : '连接中…');
      return `牵线通道　PeerJS：${t(NO_PJ ? 'off' : this.paths.pj)}　国内备用：${t(NO_MQ ? 'off' : this.paths.mq)}`;
    }

    // ---------- 房间码：开房 ----------
    async hostPeer() {
      this.close();
      this.mode = 'peer'; this.isHost = true;
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = randomCode(); this.code = code;
        const pj = NO_PJ ? Promise.resolve('off') : this._hostPJ(code);
        const mq = NO_MQ ? Promise.resolve('off') : this._hostMQ(code);
        const pjr = await Promise.race([pj, sleep(5000).then(() => 'slow')]);
        if (pjr === 'taken') { this._stopSignals(); continue; }
        const ok = pjr === 'ok' || await firstOk([pj, mq], 9000);
        if (!ok) { this.close(); throw new Error('两条牵线通道都连不上：检查网络；开着加速器 / 梯子的话先关掉再试，或者用下面的直连。'); }
        return code;
      }
      this.close();
      throw new Error('房间码冲突，请重试');
    }
    _hostPJ(code) {
      return new Promise((res) => {
        if (!PeerCtor) { this._setPath('pj', 'fail'); res('fail'); return; }
        const peer = new PeerCtor(PREFIX + code, PEER_CFG);
        this._peer = peer;
        let opened = false;
        peer.on('open', () => { opened = true; this._setPath('pj', 'ok'); res('ok'); });
        peer.on('connection', (conn) => this._hostAdopt(wrapPeerJS(conn)));
        peer.on('disconnected', () => {
          if (peer.destroyed) return;
          this._setPath('pj', 'retry');
          setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 1500);
        });
        peer.on('error', (err) => {
          if (opened) return;
          const taken = err.type === 'unavailable-id';
          try { peer.destroy(); } catch (e) {}
          if (this._peer === peer) this._peer = null;
          this._setPath('pj', taken ? null : 'fail');
          res(taken ? 'taken' : 'fail');
        });
      });
    }
    async _hostMQ(code) {
      const sig = await makeSignal(code);
      this._sig = sig;
      sig.on('h', (m) => this._hostOffer(m));
      try { await sig.start(); } catch (e) { if (this._sig === sig) this._setPath('mq', 'fail'); return 'fail'; }
      if (this._sig !== sig) { sig.close(); return 'fail'; }
      this._setPath('mq', 'ok');
      return 'ok';
    }
    async _hostOffer(m) {
      if (!m || m.k !== 'offer' || !m.id || !m.oid || !m.sdp || this._handled.has(m.oid)) return;
      this._handled.add(m.oid);
      const pc = new RTCPeerConnection({ iceServers: ICE });
      this._pcs.add(pc);
      pc.ondatachannel = (e) => this._hostAdopt(wrapDC(pc, e.channel));
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        await gathered(pc, 1500);
        if (this._sig) this._sig.send('j/' + m.id, { k: 'answer', oid: m.oid, sdp: pc.localDescription.sdp });
      } catch (e) { try { pc.close(); } catch (x) {} this._pcs.delete(pc); return; }
      // 没被选中的连接 30 秒后清掉
      setTimeout(() => { if (!(this._active && this._active.pc === pc)) { try { pc.close(); } catch (e) {} this._pcs.delete(pc); } }, 30000);
    }
    _hostAdopt(tr) {
      this._adopt(tr);
      setTimeout(() => { if (tr !== this._active && !tr.dead && !tr.helloed) tr.close(); }, 15000);
    }

    // ---------- 房间码：加入 ----------
    joinPeer(code) {
      this.close();
      this.mode = 'peer'; this.isHost = false;
      this.code = code = code.toUpperCase();
      this._myId = randId(8);
      return new Promise((resolve, reject) => {
        this._joinWait = { resolve, reject };
        this._joinFlags = {};
        this._joinTimer = setTimeout(() => this._joinFail(), 20000);
        this.onStage('正在连接牵线服务器…');
        this._attempt();
      });
    }
    _jf(flag) {
      if (!this._joinFlags || this._joinFlags[flag]) return;
      this._joinFlags[flag] = true;
      const f = this._joinFlags;
      if ((flag === 'pjOpen' || flag === 'mqOk') && !f.mqAnswer && !f.sigStage) { f.sigStage = true; this.onStage('已连上牵线服务器，正在找房间…'); }
      // 两条通道都确定“没有这个房间”（或连不上）就不用干等到超时
      const pjNo = NO_PJ || f.pjMissing || f.pjFail, mqNo = NO_MQ || f.mqFail || f.mqNoAnswer;
      if (this._joinWait && pjNo && mqNo && !f.mqAnswer && !this.connected) this._joinFail();
    }
    _attempt() {
      if (!NO_PJ) this._joinPJ(this.code);
      if (!NO_MQ) this._joinMQ(this.code);
    }
    _joinPJ(code) {
      const go = () => {
        if (this.connected) return;
        const tr = wrapPeerJS(this._peer.connect(PREFIX + code, { serialization: 'json', reliable: true }));
        tr.onOpen = () => this._joinChoose(tr);
        this._adopt(tr);
      };
      if (this._peer && !this._peer.destroyed) {
        if (this._peer.open) go(); else if (this._peer.disconnected) this._peer.reconnect();
        return;
      }
      if (!PeerCtor) { this._jf('pjFail'); return; }
      const peer = new PeerCtor(PEER_CFG);
      this._peer = peer;
      peer.on('open', () => { this._jf('pjOpen'); this._setPath('pj', 'ok'); go(); });
      peer.on('disconnected', () => {
        if (peer.destroyed) return;
        setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 1500);
      });
      peer.on('error', (err) => {
        if (err.type === 'peer-unavailable') this._jf('pjMissing');
        else if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(err.type)) { this._jf('pjFail'); this._setPath('pj', 'fail'); }
      });
    }
    async _joinMQ(code) {
      if (this._sig && this._sig.state === 'dead') { this._sig.close(); this._sig = null; }
      if (!this._sig) {
        const sig = await makeSignal(code);
        this._sig = sig;
        sig.on('j/' + this._myId, (m) => this._joinAnswer(m));
        try { await sig.start(); } catch (e) { this._jf('mqFail'); this._setPath('mq', 'fail'); if (this._sig === sig) this._sig = null; return; }
        if (this._sig !== sig) { sig.close(); return; }
        this._jf('mqOk'); this._setPath('mq', 'ok');
      } else if (!this._sig.ok) return; // 还在连
      if (this.connected) return;
      const pc = new RTCPeerConnection({ iceServers: ICE });
      const dc = pc.createDataChannel('dd', { ordered: true });
      const tr = wrapDC(pc, dc);
      tr.onOpen = () => this._joinChoose(tr);
      this._adopt(tr);
      const oid = this._myId + '-' + randId(4);
      this._offers.set(oid, { pc, tr });
      try {
        await pc.setLocalDescription(await pc.createOffer());
        await gathered(pc, 1500);
      } catch (e) { tr.close(); return; }
      const offer = { k: 'offer', id: this._myId, oid, sdp: pc.localDescription.sdp };
      // 对方可能还没订阅好，没回应就隔 1.5 秒再发，最多 4 次
      for (let i = 0; i < 4 && !tr.answered && !tr.dead && !this.connected && this._sig; i++) {
        this._sig.send('h', offer);
        await sleep(1500);
      }
      if (!tr.answered && !this.connected) this._jf('mqNoAnswer');
    }
    async _joinAnswer(m) {
      if (!m || m.k !== 'answer') return;
      const o = this._offers.get(m.oid);
      if (!o || o.pc.signalingState !== 'have-local-offer') return;
      o.tr.answered = true;
      if (this._joinFlags && !this._joinFlags.mqAnswer) { this._jf('mqAnswer'); this.onStage('找到房间了，正在打通两台电脑…'); }
      try { await o.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }); } catch (e) {}
    }
    _joinChoose(tr) {
      if (tr.dead) return;
      if (this._active && this._active !== tr && !this._active.dead) { tr.close(); return; }
      this._active = tr; this._lastRecv = performance.now();
      this._sendHello(false);
      for (const c of [...this._cands]) if (c !== tr) c.close();
    }
    _joinFail() {
      if (!this._joinWait) return;
      const f = this._joinFlags || {};
      let msg;
      if (!f.pjOpen && !f.mqOk) msg = '两条牵线通道都连不上：检查网络；开着加速器 / 梯子的话先关掉再试。';
      else if (f.mqAnswer || (f.pjOpen && !f.pjMissing && !NO_PJ)) msg = '未能与房主建立连接。双方可先关闭加速器，再打开“网络检测与直连”。';
      else msg = '找不到这个房间：检查房间码，确认对方还开着房间。';
      const w = this._joinWait; this._joinWait = null;
      this.close();
      w.reject(new Error(msg));
    }

    // ---------- 直连 ----------
    async hostDirect() {
      if (!window.deckNative) throw new Error('网页版不能开直连房间，请用安装版。');
      const r = await window.deckNative.hostDirect();
      if (!r.ok) throw new Error('开房失败：' + r.error);
      this.close();
      this.mode = 'direct'; this.isHost = true;
      this._dialTarget = { host: '127.0.0.1', port: DIRECT_PORT };
      await this._dial('127.0.0.1', DIRECT_PORT);
      return r;
    }
    joinDirect(addr, { waitForPeer = false } = {}) {
      this.close();
      this.mode = 'direct'; this.isHost = false;
      const t = parseAddr(addr);
      if (!t.host) return Promise.reject(new Error('地址格式不对'));
      this._dialTarget = t;
      // 中转可以先开着等人。大厅访客要等对端 hello，再由游戏加载地图。
      if (!waitForPeer) return this._dial(t.host, t.port);
      return new Promise((resolve, reject) => {
        const wait = this._joinWait = { resolve, reject };
        this._dial(t.host, t.port).then(() => {
          if (this._joinWait !== wait) return;
          this.onStage('已连接中转，等待对手回应…');
          this._joinTimer = setTimeout(() => {
            if (this._joinWait === wait) this._directFail('对手未回应，请确认对方已开房，或双方同时直连。');
          }, 12000);
        }, e => {
          if (this._joinWait === wait) this._directFail(e.message);
        });
      });
    }
    _directFail(message) {
      const wait = this._joinWait;
      this._joinWait = null;
      this.close();
      wait.reject(new Error(message));
    }
    _dial(host, port) {
      return new Promise((resolve, reject) => {
        let ws;
        try { ws = new WebSocket(`ws://${host.includes(':') ? `[${host}]` : host}:${port}`); } catch (e) { reject(new Error('地址格式不对')); return; }
        const tr = wrapWS(ws);
        this._adopt(tr);
        let done = false;
        const timer = setTimeout(() => { if (!done) { done = true; tr.close(); reject(new Error(DIRECT_FAIL)); } }, 8000);
        tr.onOpen = () => {
          if (done || tr.dead) return;
          done = true; clearTimeout(timer);
          if (this._active && !this._active.dead) { tr.close(); resolve(); return; }
          this._active = tr; this._lastRecv = performance.now();
          this._sendHello(false); resolve();
        };
        ws.addEventListener('error', () => { if (!done) { done = true; clearTimeout(timer); reject(new Error(DIRECT_FAIL)); } });
      });
    }

    // ---------- 通用 ----------
    _adopt(tr) {
      this._cands.add(tr);
      tr.onData = (d) => this._recv(d, tr);
      tr.onClose = () => {
        this._cands.delete(tr);
        if (tr === this._active) {
          this._active = null;
          if (this.mode === 'direct' && this._joinWait) this._directFail('连接已断开，请确认对方仍在房间后重试。');
          else this._lost(false);
        }
      };
    }
    _sendHello(ack) { if (this._active) this._active.send({ t: 'hello', ack, h: this.isHost ? 1 : 0, r: this.rid }); }

    _recv(d, tr) {
      if (tr.dead || !d || typeof d !== 'object') return;
      if (this.mode === 'direct' && this._joinWait) {
        if (tr !== this._active) return;
        if (d.t === 'gone' || d.t === 'bye') return this._directFail('对方已离开，请确认房间地址后重试。');
        if (d.t !== 'full' && !(d.t === 'hello' && Number.isFinite(d.r))) return;
      }
      if (tr === this._active) this._lastRecv = performance.now();
      if (d.t === 'ka') { this._peerKa = true; return; }
      if (d.t === 'hello') {
        if (this._active && this._active !== tr) {
          // 同一个对手换了条线路（重连或两条通道同时通了）→ 换用新的；别人 → 房间已满
          if (this.connected && this.peerInfo && d.r !== this.peerInfo.rid) { tr.send({ t: 'full' }); setTimeout(() => tr.close(), 300); return; }
          const old = this._active; this._active = tr; old.close();
        }
        this._active = tr; tr.helloed = true; this._lastRecv = performance.now();
        const resumed = this.reconnecting && this._everRid === d.r;
        this.peerInfo = { isHost: !!d.h, rid: d.r };
        this._everRid = d.r;
        if (!d.ack) this._sendHello(true);
        clearTimeout(this._reconTimer); this._reconToken = null;
        if (!this.connected) { this.connected = true; this.reconnecting = false; this.onOpen(resumed); }
        if (this._joinWait) { clearTimeout(this._joinTimer); const w = this._joinWait; this._joinWait = null; w.resolve(); }
        return;
      }
      if (tr !== this._active) return;
      if (d.t === 'bye') { this._lost(true); return; }
      if (d.t === 'gone') { this._lost(false); return; } // 直连中转报告：对方的连接断了
      if (d.t === 'full') {
        if (this._joinWait) { clearTimeout(this._joinTimer); const w = this._joinWait; this._joinWait = null; this.close(); w.reject(new Error('房间已满')); }
        else this.onStatus('房间已满');
        return;
      }
      this.onMessage(d);
    }

    _lost(graceful) {
      if (!this.connected && !this.reconnecting) return;
      if (graceful) {
        this.connected = false; this.reconnecting = false;
        clearTimeout(this._reconTimer); this._reconToken = null;
        if (this._active) { const a = this._active; this._active = null; a.close(); }
        this.onClose();
        return;
      }
      if (this.reconnecting) return;
      this.connected = false; this.reconnecting = true; this._active = null;
      this.onReconnecting();
      this._reconTimer = setTimeout(() => { this.reconnecting = false; this._reconToken = null; this.onClose(); }, RECONNECT_MS);
      if (!this.isHost) this._reconLoop();
    }
    async _reconLoop() {
      const token = (this._reconToken = {});
      while (this.reconnecting && this._reconToken === token) {
        if (this.mode === 'peer') this._attempt();
        else if (this.mode === 'direct' && this._dialTarget && !this._active) this._dial(this._dialTarget.host, this._dialTarget.port).catch(() => {});
        await sleep(4000);
      }
    }
    _tick() {
      // 心跳：对方也会发心跳时，6 秒没收到任何数据就当断线
      if (this._active && this.connected) {
        this._active.send({ t: 'ka' });
        if (this._peerKa && performance.now() - this._lastRecv > 6000) {
          // 直连房主连的是本机中转，线路本身没坏，只把对手标成掉线、等他重连；其他情况直接断开这条线路
          if (this.mode === 'direct' && this.isHost) { this._active = null; this._lost(false); }
          else this._active.close();
        }
      }
      // 房主的国内备用通道掉了就重新连
      if (this.mode === 'peer' && this.isHost && this.code && !NO_MQ && this._sig && this._sig.state === 'dead') {
        this._sig.close(); this._sig = null; this._setPath('mq', 'retry'); this._hostMQ(this.code);
      }
    }
    _stopSignals() {
      try { this._peer && this._peer.destroy(); } catch (e) {}
      try { this._sig && this._sig.close(); } catch (e) {}
      this._peer = null; this._sig = null;
    }

    send(obj) { if (this.connected && this._active) this._active.send(obj); }

    close() {
      try { this._active && this._active.send({ t: 'bye' }); } catch (e) {}
      const jw = this._joinWait;
      this._joinWait = null; this._reconToken = null;
      const cands = [...this._cands];
      this._active = null;
      cands.forEach((c) => c.close());
      this._pcs.forEach((pc) => { try { pc.close(); } catch (e) {} });
      this._offers.forEach((o) => { try { o.pc.close(); } catch (e) {} });
      this._stopSignals();
      this._reset();
      this.connected = false;
      this.mode = null;
      if (jw) jw.reject(new Error('已取消'));
    }
  }

  // ---------- 网络检测 ----------
  async function timeFetch(url, ms) {
    const ac = new AbortController(), t0 = performance.now();
    const t = setTimeout(() => ac.abort(), ms);
    try { await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: ac.signal }); return Math.round(performance.now() - t0); }
    catch (e) { return null; } finally { clearTimeout(t); }
  }
  async function natProbe() {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pc.createDataChannel('probe');
    const srflx = []; let host6 = false;
    pc.onicecandidate = (e) => {
      const c = e.candidate; if (!c || !c.candidate) return;
      const p = c.candidate.split(' '), typ = p[p.indexOf('typ') + 1], ip = p[4], port = p[5];
      if ((p[2] || '').toLowerCase() !== 'udp') return;
      if (typ === 'srflx') srflx.push({ ip, port });
      if (typ === 'host' && ip.includes(':') && /^[23]/.test(ip)) host6 = true;
    };
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc, 6000);
    pc.close();
    const byIp = {};
    srflx.forEach((s) => { (byIp[s.ip] = byIp[s.ip] || new Set()).add(s.port); });
    const v4 = Object.keys(byIp).filter((ip) => !ip.includes(':'));
    return { srflx: srflx.length, v4, symmetric: v4.some((ip) => byIp[ip].size > 1), host6 };
  }
  async function diagnose(progress = () => {}) {
    const items = [];
    const add = (st, txt) => { items.push({ st, txt }); progress(items); };
    const nativeP = window.deckNative && window.deckNative.netInfo ? window.deckNative.netInfo().catch(() => null) : Promise.resolve(null);
    const [pj, mqs] = await Promise.all([
      timeFetch('https://0.peerjs.com/peerjs/id?ts=' + Date.now() + Math.random(), 6000),
      Promise.all(BROKERS.map((u) => { const c = new Mqtt(u); return c.connect(6000).then(() => { const ms = c.ms; c.close(); return ms; }, () => null); })),
    ]);
    add(pj != null ? 'ok' : 'bad', pj != null ? `PeerJS 牵线服务器：通（${pj}ms）` : 'PeerJS 牵线服务器：连不上');
    const mqOk = mqs.filter((x) => x != null);
    add(mqOk.length ? 'ok' : 'bad', mqOk.length ? `国内备用牵线服务器：通（${Math.min(...mqOk)}ms）` : '国内备用牵线服务器：连不上');
    const nat = await natProbe().catch(() => ({ srflx: 0, v4: [], symmetric: false, host6: false }));
    const native = await nativeP;
    if (!nat.srflx) add('bad', '打洞测试：失败——你的网络挡住了打洞用的 UDP');
    else if (nat.v4.length > 1) add('warn', '打洞测试：检测到多个出口 IP（可能开着加速器 / 梯子，或者是双线网络），打洞可能不稳');
    else if (nat.symmetric) add('warn', '打洞测试：你的网络是最严格的类型（对称 NAT）——对方网络宽松时还能连，两边都严格就连不上');
    else add('ok', '打洞测试：正常');
    const v6 = (native && native.v6 && native.v6.length) || nat.host6;
    add(v6 ? 'ok' : 'warn', v6 ? 'IPv6：有（可以用 IPv6 直连）' : 'IPv6：没检测到');
    if (native && native.vpn && native.vpn.length) add('warn', '检测到加速器 / 梯子的虚拟网卡：' + native.vpn.map((x) => x.name).join('、') + '（联机时建议关掉，或者关掉它的 TUN / 虚拟网卡模式）');
    if (native && native.vlan && native.vlan.length) add('ok', '虚拟局域网：' + native.vlan.map((x) => `${x.name} ${x.address}`).join('、'));
    if (native && native.upnp) {
      const u = native.upnp;
      if (!u.ok) add('warn', '路由器自动开端口（UPnP）：没找到支持的路由器');
      else if (u.public) add('ok', `路由器自动开端口（UPnP）：可用，公网 IPv4 ${u.external}（直连开房时会自动开端口）`);
      else add('warn', `路由器自动开端口（UPnP）：可用，但运营商没给公网 IPv4（${u.external || '未知'}），IPv4 直连用不了`);
    }
    // 结论
    let verdict;
    const sigOk = pj != null || mqOk.length > 0;
    if (!sigOk) verdict = '房间码现在用不了：两条牵线服务器都连不上。检查网络，关掉加速器 / 梯子再试；或者用直连。';
    else if (!nat.srflx) verdict = native && native.vpn && native.vpn.length ? '房间码大概率连不上：先关掉加速器 / 梯子（或它的 TUN 模式）再测一次。' : '房间码大概率连不上（UDP 被挡，常见于公司 / 校园网）。' + (v6 ? '可以试 IPv6 直连。' : '建议用虚拟局域网直连。');
    else if (nat.symmetric || nat.v4.length > 1) verdict = '房间码有可能连不上，取决于对方的网络。连不上就' + (v6 ? '试 IPv6 直连。' : '用虚拟局域网直连。');
    else verdict = '房间码大概率能连上。';
    return { items, verdict };
  }

  window.DeckNet = Net;
  window.DeckNet.isRoomCode = code => code.length === 5 && [...code].every(ch => CODE_CHARS.includes(ch));
  window.DeckNet.diagnose = diagnose;
  window.DeckNet.parseAddr = parseAddr;
})();
