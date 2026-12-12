/* =========================================================
   小小沙盒 · Java 服务器客户端（协议 777 / MC 26.3）
   纯浏览器实现：WebSocket 挂中继的 WS↔TCP 桥，自己在 JS 里
   编解码 MC Java 协议包（握手/登录/配置/play），解析 NBT 注册表
   与区块，交给 Three.js 渲染。中继只搬字节，不碰包内容。

   不依赖 game.js，独立运行在 mc.html。
   ========================================================= */
(function () {
  'use strict';

  if (typeof THREE === 'undefined') {
    var le = document.getElementById('mcLoading');
    if (le) le.textContent = '加载失败：缺少 three.js';
    return;
  }

  // ---------- 调试/对外接口 ----------
  window.__mcjava = {};

  /* ===================== 1. 二进制编解码 ===================== */
  var Enc = {
    // 有符号/无符号变长整数（MC varint 用 zigzag 无关，固定 5 字节上限）
    vi: function (n) {
      n = n >>> 0;
      var out = [];
      while (n >= 0x80) { out.push((n & 0x7f) | 0x80); n = n >>> 7; }
      out.push(n & 0x7f);
      return out;
    },
    string: function (s) {
      var b = new TextEncoder().encode(s);
      return Enc.vi(b.length).concat(Array.from(b));
    },
    // 组包：[长度varint][包id varint][body]（握手/登录未压缩阶段用）
    packet: function (id, body) {
      body = body || [];
      var payload = Enc.vi(id).concat(body);
      return new Uint8Array(Enc.vi(payload.length).concat(payload));
    },
    // 压缩阶段的包：Set Compression 之后客户端发的所有包都要带
    // [packetLen][uncompressedLen=0][packetId][body]，0 表示本包未压缩
    cpacket: function (id, body) {
      body = body || [];
      var unc = [0].concat(Enc.vi(id), body);
      return new Uint8Array(Enc.vi(unc.length).concat(unc));
    }
  };

  // 流式读取器：维护一个字节队列，提供 varint/string/定长读取
  function Reader(bytes) {
    this.b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    this.i = 0;
  }
  Reader.prototype.left = function () { return this.b.length - this.i; };
  Reader.prototype.eof = function () { return this.i >= this.b.length; };
  Reader.prototype.u8 = function () {
    if (this.i >= this.b.length) throw new Error('NBT 越界 @' + this.i + '/' + this.b.length);
    return this.b[this.i++];
  };
  Reader.prototype.bytes = function (n) {
    var out = this.b.subarray(this.i, this.i + n);
    this.i += n;
    return out;
  };
  Reader.prototype.vi = function () {
    var v = 0, s = 0, x;
    for (var k = 0; k < 5; k++) {
      x = this.b[this.i++];
      v |= (x & 0x7f) << s;
      if (!(x & 0x80)) return v >>> 0;
      s += 7;
    }
    return v >>> 0;
  };
  Reader.prototype.string = function () {
    var n = this.vi();
    var s = new TextDecoder().decode(this.b.subarray(this.i, this.i + n));
    this.i += n;
    return s;
  };
  // NBT 内部的 string 长度是 unsigned short（2 字节大端），与协议 Identifier 的 varint 不同！
  Reader.prototype.nbtString = function () {
    var n = this.u16();
    var s = new TextDecoder().decode(this.b.subarray(this.i, this.i + n));
    this.i += n;
    return s;
  };
  Reader.prototype.i8 = function () { return (this.u8() << 24) >> 24; };
  Reader.prototype.i16 = function () { var v = (this.u8() << 8) | this.u8(); return (v << 16) >> 16; };
  Reader.prototype.u16 = function () { return (this.u8() << 8) | this.u8(); };
  Reader.prototype.i32 = function () {
    var v = (this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8();
    return v | 0;
  };
  Reader.prototype.i64 = function () {
    var hi = this.i32(), lo = this.i32();
    return hi * 4294967296 + (lo >>> 0);
  };
  Reader.prototype.f32 = function () {
    var v = new DataView(this.b.buffer, this.b.byteOffset + this.i, 4).getFloat32(0, false);
    this.i += 4; return v;
  };
  Reader.prototype.f64 = function () {
    var v = new DataView(this.b.buffer, this.b.byteOffset + this.i, 8).getFloat64(0, false);
    this.i += 8; return v;
  };
  Reader.prototype.bool = function () { return this.u8() !== 0; };
  Reader.prototype.uuid = function () {
    var b = this.bytes(16);
    var h = '';
    for (var i = 0; i < 16; i++) h += ('0' + b[i].toString(16)).slice(-2);
    return h;
  };

  /* ===================== 2. NBT 解析 ===================== */
  // MC 网络 NBT 是无名根（anonymous NBT）：直接读一个 tag 的类型 byte + payload，无根名。
  // 类型 0=END 1=byte 2=short 3=int 4=long 5=float 6=double 7=byteArray 8=string 9=list 10=compound 11=intArray 12=longArray
  function readNbt(r, depth) {
    depth = depth || 0;
    if (depth > 64) return null;
    var type = r.u8();
    if (type === 0) return null;
    // 匿名 NBT 无名字段；但根 compound 的元素带名字，见 compound 分支
    return readPayload(r, type, depth);
  }

  function readPayload(r, type, depth) {
    var i, n, arr;
    switch (type) {
      case 1: return r.i8();
      case 2: return r.i16();
      case 3: return r.i32();
      case 4: return r.i64();
      case 5: return r.f32();
      case 6: return r.f64();
      case 7:
        n = r.i32(); arr = new Int8Array(n);
        for (i = 0; i < n; i++) arr[i] = r.i8();
        return arr;
      case 8: return r.nbtString();
      case 9:
        var et = r.u8(); n = r.i32(); arr = [];
        for (i = 0; i < n; i++) arr.push(readPayload(r, et, depth + 1));
        return arr;
      case 10:
        var obj = {};
        while (true) {
          var t = r.u8();
          if (t === 0) break;
          var name = r.nbtString();
          obj[name] = readPayload(r, t, depth + 1);
        }
        return obj;
      case 11:
        n = r.i32(); arr = new Int32Array(n);
        for (i = 0; i < n; i++) arr[i] = r.i32();
        return arr;
      case 12:
        n = r.i32(); arr = [];
        for (i = 0; i < n; i++) arr.push(r.i64());
        return arr;
      default:
        throw new Error('未知 NBT 类型 ' + type + ' @' + r.i);
    }
  }

  window.__mcjava.Enc = Enc;
  window.__mcjava.Reader = Reader;
  window.__mcjava.readNbt = readNbt;

  // ===== 后续模块在同作用域继续（见文件下方追加） =====

  /* ===================== 3. 连接状态机 ===================== */
  var C = {
    ws: null, mode: 'handshake',   // handshake/login/config/play
    compression: -1,
    host: '', port: 25565, username: '',
    buf: new Uint8Array(0),
    // registry data：{ block: [状态列表], dimension: [...], ... }
    registries: {},
    // 方块状态 id -> {name, props}（从 registry block 建）
    blockStates: [],
    // 已知方块名 -> 沙盒方块 id（用于渲染映射）
    onOpen: null, onStatus: null, onChunk: null, onPlayer: null, onChat: null, onClose: null
  };
  window.__mcjava.C = C;

  function log(s) {
    var el = document.getElementById('mcLog');
    if (el) { el.textContent += s + '\n'; el.scrollTop = el.scrollHeight; }
  }

  // 把新收到的字节追加到解析缓冲
  function feedBytes(chunk) {
    var merged = new Uint8Array(C.buf.length + chunk.length);
    merged.set(C.buf, 0); merged.set(chunk, C.buf.length);
    C.buf = merged;
    drainPackets();
  }

  // 从缓冲里循环取完整包（长度 varint 前缀）
  function drainPackets() {
    var guard = 0;
    while (guard++ < 500) {
      if (C.buf.length < 1) return;
      var probe = new Reader(C.buf);
      var len, lenBytes;
      try { len = probe.vi(); lenBytes = probe.i; }
      catch (e) { return; }
      if (len <= 0 || len > 32 * 1024 * 1024) { C.buf = new Uint8Array(0); return; }
      if (C.buf.length < lenBytes + len) return; // 包还没收全
      var frame = C.buf.subarray(lenBytes, lenBytes + len);
      C.buf = C.buf.subarray(lenBytes + len);
      handleFrame(frame);
    }
  }

  // 解一帧：压缩阶段先解 dataLength，再 zlib inflate
  function handleFrame(frame) {
    var r = new Reader(frame), body;
    if (C.compression >= 0) {
      var dataLen = r.vi();
      if (dataLen > 0) {
        // 用 DecompressionStream 异步 inflate 会打断同步解析；改用同步 pako（若可用），
        // 否则回退：把压缩帧收集后异步解压再回灌。见 inflateSync 说明。
        var compressed = frame.subarray(r.i);
        try {
          if (window.pako) {
            body = new Uint8Array(window.pako.inflate(compressed));
            handlePacket(new Reader(body));
          } else {
            // 无 pako：异步解压（DecompressionStream），解压完再处理
            inflateAsync(compressed).then(function (out) {
              try { handlePacket(new Reader(out)); }
              catch (e) { log('解包失败(异步)：' + e.message); }
            });
          }
        } catch (e) { log('解包失败：' + e.message); }
        return;
      }
    }
    try { handlePacket(r); }
    catch (e) { log('解包失败(未压缩)：' + e.message); }
  }

  // DecompressionStream('deflate') 解压 MC 的 zlib 数据（带 2 字节头）
  function inflateAsync(u8) {
    var ds = new DecompressionStream('deflate');
    var blob = new Blob([u8]);
    return new Response(blob.stream().pipeThrough(ds)).arrayBuffer()
      .then(function (ab) { return new Uint8Array(ab); });
  }

  function handlePacket(r) {
    var id = r.vi();
    if (C.mode === 'play') {
      C.playIds = C.playIds || {};
      C.playIds[id] = (C.playIds[id] || 0) + 1;
      var head = Array.from(r.b.subarray(r.i, Math.min(r.i + 12, r.b.length)))
        .map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      (C.playSeq = C.playSeq || []).push([id, r.b.length - r.i, head]);
    }
    if (C.mode === 'login') return onLoginPacket(id, r);
    if (C.mode === 'config') return onConfigPacket(id, r);
    if (C.mode === 'play') return onPlayPacket(id, r);
  }

  // ---------- Login 状态 ----------
  function onLoginPacket(id, r) {
    if (id === 0) { // Disconnect
      var reason = r.string();
      log('登录断开：' + reason);
      if (C.onStatus) C.onStatus('error', reason);
      return;
    }
    if (id === 3) { // Set Compression
      C.compression = r.vi();
      log('Set Compression: ' + C.compression);
      return;
    }
    if (id === 2) { // Login Success
      log('登录成功，进入配置');
      C.mode = 'config';
      // login_ack：压缩阶段必须带 framing
      C.ws.send(Enc.cpacket(3, []));
      return;
    }
  }

  // ---------- Configuration 状态 ----------
  function onConfigPacket(id, r) {
    if (id === 2) { // Disconnect (anonymous NBT)
      var reason = '';
      try { var o = readNbt(r); reason = (o && (o.text || o.translate)) || JSON.stringify(o); }
      catch (e) { reason = '解析失败'; }
      log('配置断开：' + reason);
      if (C.onStatus) C.onStatus('error', reason);
      return;
    }
    if (id === 15) { // Known Packs (clientbound)：回一个空 known packs 列表
      C.ws.send(Enc.cpacket(7, Enc.vi(0)));
      return;
    }
    if (id === 13) { // Feature Flags：收到后发 client_information
      sendClientInformation();
      return;
    }
    if (id === 7) { // Registry Data
      parseRegistry(r);
      return;
    }
    if (id === 4) { // Keep Alive (config)：回 pong
      var idv = r.i64();
      C.ws.send(Enc.cpacket(4, []) );
      return;
    }
    if (id === 3) { // Finish Configuration
      log('配置完成，进入游戏（registry 数：' + Object.keys(C.registries).length + '）');
      C.ws.send(Enc.cpacket(3, [])); // acknowledge
      C.mode = 'play';
      if (C.onStatus) C.onStatus('play', '已进入游戏');
      buildBlockStateTable();
      return;
    }
  }

  function sendClientInformation() {
    // locale / viewDistance / chatFlags / chatColors / skinParts / mainHand /
    // enableTextFiltering / enableServerListing / particleStatus
    var body = Enc.string('zh_CN').concat([
      8,                 // viewDistance i8
    ]).concat(Enc.vi(0)) // chatFlags varint
      .concat([1])       // chatColors bool
      .concat([0x7f])    // skinParts u8 (全开)
      .concat(Enc.vi(1)) // mainHand right
      .concat([0, 0])    // textFiltering / serverListing bool
      .concat(Enc.vi(0));// particleStatus all
    C.ws.send(Enc.cpacket(0, body));
    log('已发送 client_information');
  }

  // 解析 registry data 包：id(string) + entries(varint)[] = {key:string, value:option<NBT>}
  function parseRegistry(r) {
    var id = r.string();
    var n = r.vi();
    var entries = [];
    var failed = 0;
    for (var i = 0; i < n; i++) {
      var key = '', present = false, val = null;
      try {
        key = r.string();
        present = r.bool();
        if (present) val = readNbt(r);
      } catch (e) {
        failed++;
        // NBT 解析错位后无法可靠恢复偏移：本 registry 剩余 entry 丢弃，
        // 但不能让异常冒泡卡死主线程。记录首错便于定位。
        if (failed === 1) log('registry ' + id + ' 第' + i + '项解析失败：' + e.message);
        break;
      }
      entries.push({ key: key, value: val });
    }
    C.registries[id] = entries;
    log('registry ' + id + ': ' + n + ' 项' + (failed ? '（失败 ' + failed + '）' : ''));
  }

  // MC 1.20.5+ 服务端不再发 block registry，方块状态表走内置静态数据（mc-blockstates.js）
  function buildBlockStateTable() {
    var t = window.MC_STATE_COLORS;
    C.blockStates = [];
    log('方块状态表：内置 ' + (t && t.ids ? t.ids.length : 0) + ' 段（静态数据）');
  }

  // ---------- 对外：连接 ----------
  function connect(opts) {
    opts = opts || {};
    C.host = opts.host || 'jint.mcsh.gg';
    C.port = opts.port || 25565;
    C.username = opts.username || ('Web' + Math.floor(Math.random() * 9999));
    C.mode = 'handshake'; C.compression = -1; C.buf = new Uint8Array(0);
    C.registries = {}; C.blockStates = [];

    var scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    // 优先用当前站点同源的中继（game.js 里的候选），否则用传入 relay
    var relay = opts.relay || (location.hostname.indexOf('fesui') >= 0
      ? 'wss://game.fesui.xn--0iv.gay'
      : 'wss://a2d45bf8d9d0cc29c.app.workbuddy.host/?sharecode=E3LZTXCH3J');
    var key = 'mc' + Math.floor(Math.random() * 1e9);
    // relay 可能自带 query（如 workbuddy host 的 ?sharecode=xxx）。
    // 必须把 query 摘出来放到最后，否则 '/mc/<key>' 会被拼进 sharecode 的值里，
    // 服务端实际收到的 path 是 '/' → 路由 404。和 game.js 的 netRoomUrl 同一套处理。
    var q = '', qi = relay.indexOf('?');
    if (qi >= 0) { q = relay.slice(qi); relay = relay.slice(0, qi); }
    relay = relay.replace(/\/+$/, '');
    var joiner = q ? (q.indexOf('?') >= 0 ? '&' : '?') : '?';
    var url = relay + '/mc/' + key + q + joiner +
      'host=' + encodeURIComponent(C.host) + '&port=' + C.port;
    log('连接转接层：' + url);

    var ws = C.ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    ws.onopen = function () {
      log('WS 已连，发 MC 握手');
      var h = new TextEncoder().encode(C.host);
      var hs = Enc.packet(0, Enc.vi(777).concat(Enc.vi(h.length), Array.from(h),
        [(C.port >> 8) & 0xff, C.port & 0xff, 2])); // nextState=2 (login)
      ws.send(hs);
      // Login Start：username + uuid(16字节随机)
      var uuid = new Uint8Array(16);
      if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(uuid);
      var ls = Enc.packet(0, Enc.string(C.username).concat(Array.from(uuid)));
      ws.send(ls);
      C.mode = 'login';
    };
    ws.onmessage = function (e) {
      if (typeof e.data === 'string') {
        var j; try { j = JSON.parse(e.data); } catch (x) { return; }
        if (j.t === 'mcopen') { if (C.onStatus) C.onStatus('open', '已连到 Java 服'); return; }
        if (j.t === 'mcerr') { log('转接层错误：' + j.msg); if (C.onStatus) C.onStatus('error', j.msg); return; }
        return;
      }
      var u8 = e.data instanceof ArrayBuffer ? new Uint8Array(e.data) : new Uint8Array(e.data);
      feedBytes(u8);
    };
    ws.onerror = function () { if (C.onStatus) C.onStatus('error', 'WebSocket 错误'); };
    ws.onclose = function () { log('连接关闭'); if (C.onClose) C.onClose(); };
  }

  window.__mcjava.connect = connect;

  // ===== 区块解析 / 渲染模块继续追加 =====

  /* ===================== 4. Play 状态包处理 ===================== */
  var WORLD = {
    chunks: {},        // "cx,cz" -> {sections:[...], blockEntities:{}}
    player: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, eid: -1 },
    entities: {},      // eid -> {type,x,y,z}
    dimension: 0
  };
  window.__mcjava.WORLD = WORLD;

  // 26.3 / 协议777 实测 play clientbound 包 ID（以线上抓包为准，非 26.1 推断）
  // 50=Login(JoinGame) 44=KeepAlive 46=ChunkData&UpdateLight 39=ChunkBatchFinished
  // 65=PlayerChat 24=CustomPayload 10=Difficulty 77=EntityDestroy 99=EntityMetadata
  function onPlayPacket(id, r) {
    switch (id) {
      case 50: return playLogin(r);          // Login (Join Game)
      case 44: return playKeepAlive(r);      // Keep Alive
      case 46: return playChunk(r);          // Chunk Data and Update Light
      case 39: return;                       // Chunk Batch Finished
      case 24: return;                       // Custom Payload (brand/register)
      case 10: return;                       // Change Difficulty
      case 65: return;                       // Player Chat
      case 77: return;                       // Entity Destroy
      case 99: return;                       // Entity Metadata
      case 16: return;                       // Declare Commands
      case 18: return;                       // Window Items
      case 20: return;                       // Set Slot
      case 71: return;                       // Face Player
      case 73: case 75: return;              // Player Rotation / Recipe Remove
      case 88: return;                       // World Border Center
      case 96: return;                       // Set Cursor Item
      case 97: return;                       // Spawn Position
      case 124: return;                      // Update Advancements / Recipe
      case 107: case 113: case 115: case 130: case 131: case 136: return; // 其余暂略
      default: return;
    }
  }

  function dumpHead(r, n) {
    n = n || 40;
    var d = Array.from(r.b.subarray(r.i, Math.min(r.i + n, r.b.length)))
      .map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    log('DUMP@' + r.i + '/' + r.b.length + ': ' + d);
  }

  function playLogin(r) {
    dumpHead(r, 48);
    // 26.3 Login 含内联 registry NBT，字段多且随版本变；容错解析，取到维度名即可，
    // 玩家坐标主要靠 Synchronize Player Position 设置，不依赖这里。
    try {
      WORLD.player.eid = r.i32();
      var gm = r.u8();
      // 26.3: gameMode 一个字节，dimension count(varint) + Identifier[]，随后 registry NBT
      var dimCount = r.vi();
      for (var i = 0; i < dimCount && i < 64; i++) r.string();
      try { readNbt(r); } catch (e) { /* registry codec，解析失败不致命 */ }
      var cur = r.string();
      if (cur && cur.indexOf('minecraft:') === 0) { WORLD.dimension = cur; }
      log('进入世界：' + (WORLD.dimension || '?') + ' 游戏模式 ' + gm);
      if (C.onStatus) C.onStatus('world', '已加载维度 ' + WORLD.dimension);
    } catch (e) { log('Login 解析跳过：' + e.message); }
  }

  function playKeepAlive(r) {
    var id = r.i64();
    // Keep Alive 回包（play serverbound id 0x1c，body = i64）
    // 用 cpacket：body 是 8 字节 little-endian? MC i64 是大端
    var body = [];
    var lo = id % 4294967296, hi = Math.floor(id / 4294967296);
    body = [(hi>>>24)&255,(hi>>>16)&255,(hi>>>8)&255,hi&255,
            (lo>>>24)&255,(lo>>>16)&255,(lo>>>8)&255,lo&255];
    C.ws.send(Enc.cpacket(0x1c, body));
  }

  function playPlayerInfo(r) {
    // Player Info Update (0x46)：bitmask(u8) + count(varint) + 每玩家 uuid + 字段
    var mask = r.u8();
    var n = r.vi();
    for (var i = 0; i < n; i++) {
      var uuid = r.uuid();
      if (mask & 0x01) r.string(); // add player: name
      if (mask & 0x02) { r.bool(); r.u8(); } // init chat session
      if (mask & 0x04) r.bool(); // listed
      if (mask & 0x08) r.vi();   // latency
      if (mask & 0x10) r.u8();   // gamemode
      if (mask & 0x20) { r.bool(); r.vi(); } // displayed skin parts + main hand
    }
  }

  function playPosition(r) {
    var x = r.f64(), y = r.f64(), z = r.f64();
    var yaw = r.f32(), pitch = r.f32();
    var flags = r.u8();
    WORLD.player.x = x; WORLD.player.y = y; WORLD.player.z = z;
    WORLD.player.yaw = yaw; WORLD.player.pitch = pitch;
    if (C.onPlayer) C.onPlayer(WORLD.player);
    // 回 teleport_confirm（teleportId varint）——S2C 包里有 teleportId
    var tid = r.vi();
    C.ws.send(Enc.cpacket(0x00, Enc.vi(tid)));
  }

  function playChat(r) {
    // System Chat (0x79): chat component(NBT) + overlay(bool)
    try {
      var comp = readNbt(r);
      var text = comp && (comp.text || comp.translate) || '';
      if (C.onChat) C.onChat(String(text));
    } catch (e) { }
  }

  function playSpawnEntity(r) {
    var eid = r.vi();
    r.uuid(); var type = r.vi();
    var x = r.f64(), y = r.f64(), z = r.f64();
    WORLD.entities[eid] = { type: type, x: x, y: y, z: z };
    if (C.onPlayer) C.onPlayer(WORLD.player);
  }

  function playSpawnPlayer(r) {
    var eid = r.vi(); var uuid = r.uuid();
    var x = r.f64(), y = r.f64(), z = r.f64();
    WORLD.entities[eid] = { type: -1, x: x, y: y, z: z, uuid: uuid };
    if (C.onPlayer) C.onPlayer(WORLD.player);
  }

  function playEntityVelocity(r) { r.vi(); r.i16(); r.i16(); r.i16(); }
  function playChunkBatch(r) { /* Chunk Batch Finished: batchId varint */ }

  // ---------- 区块解析（1.21.5+ / 26.x 格式） ----------
  // Chunk Data and Update Light（经 1.21.9 protocol.json + 26.3 抓包确认）：
  //   x i32 / z i32 /
  //   heightmaps: varint count + 每项{ type varint, data: varint count + i64[] }  ← 1.21.5 起不再是 NBT
  //   chunkData: ByteArray（varint 长度 + 字节）
  //   blockEntities / 各 light mask + light：本客户端不渲染光照，跳过即可
  // section：blockCount varint / fluidCount varint(1.21.5新增) / blockStates 调色板容器
  //   bits=0 单值：palette 1 个 varint，无 packed；
  //   bits>0：palette varint[]（个数=varint），packed long[]，
  //           longs = ceil(4096 / floor(64/bits))  ← 1.21.5 改的公式（旧 ceil(4096*bits/64) 会错位）
  function playChunk(r) {
    var cx = r.i32(), cz = r.i32();
    // heightmaps（新格式，非 NBT）
    var hmCount = r.vi();
    if (hmCount > 64) { log('heightmap count 异常 ' + hmCount); return; }
    for (var h = 0; h < hmCount; h++) {
      r.vi(); // heightmap type
      var nlong = r.vi();
      r.bytes(nlong * 8);
    }
    var dataSize = r.vi();
    if (dataSize <= 0 || dataSize > 2 * 1024 * 1024) { log('chunkData 长度异常 ' + dataSize); return; }
    var data = r.bytes(dataSize);
    var dr = new Reader(data);
    var sections = [];
    // 26.x section 数按 data 长度自适应：一直读到 data 用尽
    while (dr.left() > 0) {
      var blockCount = dr.vi();
      var fluidCount = dr.vi();       // 1.21.5+ 新增
      var bits = dr.u8();
      if (bits > 15) break; // 保护
      var palette = [];
      var pcount = bits === 0 ? 1 : dr.vi();
      for (var i = 0; i < pcount; i++) palette.push(dr.vi());
      // packed data：long 数组，1.21.5 新公式
      var longs = bits === 0 ? 0 : Math.ceil(4096 / Math.floor(64 / bits));
      if (longs * 8 > dr.left()) break; // 数据不足，避免越界
      var packed = dr.bytes(longs * 8);
      // 跳过 biome 调色板容器（每 section 后跟 biome palette，本客户端不渲染）
      try {
        var bbits = dr.u8();
        var bpc = bbits === 0 ? 1 : dr.vi();
        for (var j = 0; j < bpc; j++) dr.vi();
        if (bbits > 0) {
          var blongs = Math.ceil(64 / Math.floor(64 / bbits));
          dr.bytes(blongs * 8);
        }
      } catch (e) { break; }
      sections.push({ blockCount: blockCount, fluidCount: fluidCount, bits: bits, palette: palette, packed: packed });
    }
    WORLD.chunks[cx + ',' + cz] = { cx: cx, cz: cz, sections: sections };
    if (C.onChunk) C.onChunk(cx, cz);
  }

  window.__mcjava.playChunk = playChunk;
  window.__mcjava.getBlockStateId = function (cx, cy, cz, lx, ly, lz) {
    var ch = WORLD.chunks[cx + ',' + cz];
    if (!ch) return -1;
    // cy 是 section 索引：floor(y/16)。这里调用方传 section 索引与段内坐标。
    var sec = ch.sections[cy];
    if (!sec || !sec.packed || sec.bits === 0) return sec && sec.palette[0];
    var idx = (ly * 16 + lz) * 16 + lx;   // y<<8 | z<<4 | x
    var bitIdx = idx * sec.bits;
    var longIdx = Math.floor(bitIdx / 64);
    var off = bitIdx % 64;
    var dv = new DataView(sec.packed.buffer, sec.packed.byteOffset, sec.packed.byteLength);
    var hi = dv.getUint32(longIdx * 8 + 4, false); // 高 32 位
    var lo = dv.getUint32(longIdx * 8, false);     // 低 32 位
    var val;
    if (off + sec.bits <= 32) val = (lo >>> off) & ((1 << sec.bits) - 1);
    else val = ((lo >>> off) | (hi << (32 - off))) & ((1 << sec.bits) - 1);
    return sec.palette[val];
  };

  // ===== 渲染模块继续追加 =====

  /* ===================== 5. Three.js 渲染 ===================== */
  var R = { scene: null, camera: null, renderer: null, group: null, box: null,
            mats: {}, instanced: {}, started: false, thirdPerson: true };
  window.__mcjava.R = R;

  // 方块 state id -> 颜色：MC 1.20.5+ 服务端不再在 registry data 里发 block registry，
  // 客户端靠内置的方块状态表。我们用 minecraft-data 的 1.21.5 blocks.json 生成静态
  // 映射（minStateId -> 颜色，二分查找），26.3 新增方块落到表尾之外用默认灰。
  function stateColorById(stateId) {
    var t = window.MC_STATE_COLORS;
    if (!t || !t.ids || !t.ids.length) return 0x9a9a9a;
    var lo = 0, hi = t.ids.length - 1, ans = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (t.ids[mid] <= stateId) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    if (ans < 0) return 0x9a9a9a; // 0..首个有颜色段之间（air 等）不渲染
    return t.cols[ans];
  }

  function isAir(stateId) {
    // 1.21+ air/cave_air/void_air 的 state id 都是 0；表外或 0 视为空气
    return !stateId || stateId === 0;
  }

  function initThree() {
    var canvas = document.getElementById('mcCanvas');
    R.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false });
    R.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    R.scene = new THREE.Scene();
    R.scene.background = new THREE.Color(0x8ab3e5);
    R.scene.fog = new THREE.Fog(0x8ab3e5, 60, 180);
    R.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 600);
    R.group = new THREE.Group();
    R.scene.add(R.group);
    var amb = new THREE.AmbientLight(0xffffff, 0.85);
    R.scene.add(amb);
    var dir = new THREE.DirectionalLight(0xffffff, 0.55);
    dir.position.set(0.5, 1, 0.3);
    R.scene.add(dir);
    R.box = new THREE.BoxGeometry(1, 1, 1);
    window.addEventListener('resize', function () {
      R.camera.aspect = window.innerWidth / window.innerHeight;
      R.camera.updateProjectionMatrix();
      R.renderer.setSize(window.innerWidth, window.innerHeight, false);
    });
    R.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  // 重建区块网格：按方块状态分组用 InstancedMesh
  function rebuildMeshes() {
    if (!R.group) return;
    // 清掉旧的
    while (R.group.children.length) {
      var c = R.group.children.pop();
      if (c.geometry && c.geometry !== R.box) c.geometry.dispose();
    }
    R.instanced = {};
    var byState = {};  // stateId -> [[x,y,z],...]
    var SECTION_MIN_Y = -4; // 26.x：section 0 对应 y=-64..-49
    Object.keys(WORLD.chunks).forEach(function (key) {
      var ch = WORLD.chunks[key];
      for (var si = 0; si < ch.sections.length; si++) {
        var sec = ch.sections[si];
        var baseY = (SECTION_MIN_Y + si) * 16;
        for (var ly = 0; ly < 16; ly++) {
          for (var lz = 0; lz < 16; lz++) {
            for (var lx = 0; lx < 16; lx++) {
              var sid;
              if (sec.bits === 0) sid = sec.palette[0];
              else {
                sid = window.__mcjava.getBlockStateId(ch.cx, si, ch.cz, lx, ly, lz);
              }
              if (sid === undefined || sid === null || isAir(sid)) continue;
              var arr = byState[sid] || (byState[sid] = []);
              arr.push([ch.cx * 16 + lx, baseY + ly, ch.cz * 16 + lz]);
            }
          }
        }
      }
    });
    var dummy = new THREE.Object3D();
    Object.keys(byState).forEach(function (sid) {
      var stateId = parseInt(sid, 10);
      var col = stateColorById(stateId);
      if (col === null) return;
      var list = byState[sid];
      if (!list.length) return;
      var mat = new THREE.MeshLambertMaterial({ color: col });
      var mesh = new THREE.InstancedMesh(R.box, mat, list.length);
      for (var i = 0; i < list.length; i++) {
        dummy.position.set(list[i][0] + 0.5, list[i][1] + 0.5, list[i][2] + 0.5);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      R.group.add(mesh);
    });
    log('网格重建：' + Object.keys(byState).length + ' 种状态');
  }

  var rebuildPending = false;
  function scheduleRebuild() {
    if (rebuildPending) return;
    rebuildPending = true;
    setTimeout(function () { rebuildPending = false; rebuildMeshes(); }, 150);
  }

  function startRender() {
    if (R.started) return;
    R.started = true;
    initThree();
    function loop() {
      requestAnimationFrame(loop);
      var p = WORLD.player;
      var yawR = p.yaw * Math.PI / 180, pitchR = p.pitch * Math.PI / 180;
      if (R.thirdPerson) {
        var dist = 5;
        var ox = Math.sin(yawR) * Math.cos(pitchR) * dist;
        var oy = -Math.sin(pitchR) * dist + 1.5;
        var oz = Math.cos(yawR) * Math.cos(pitchR) * dist;
        R.camera.position.set(p.x - ox, p.y + oy, p.z - oz);
        R.camera.lookAt(p.x, p.y + 1, p.z);
      } else {
        R.camera.position.set(p.x, p.y + 1.6, p.z);
        R.camera.rotation.set(pitchR, yawR, 0, 'YXZ');
      }
      R.renderer.render(R.scene, R.camera);
    }
    loop();
  }

  // 区块到了就重建网格
  C.onChunk = function () { scheduleRebuild(); };
  C.onStatus = function (kind, msg) {
    if (kind === 'play') startRender();
    var st = document.getElementById('mcStatus');
    if (st) st.textContent = msg;
    if (kind === 'error') log('错误：' + msg);
  };

  window.__mcjava.rebuildMeshes = rebuildMeshes;
  window.__mcjava.startRender = startRender;
  window.__mcjava.initThree = initThree;

  // 简单移动：发 Player Input / Position（play serverbound）
  var keys = {};
  window.addEventListener('keydown', function (e) { keys[e.code] = true; });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  setInterval(function () {
    if (C.mode !== 'play' || !C.ws || C.ws.readyState !== 1) return;
    var dx = 0, dz = 0;
    if (keys['KeyW']) dz -= 1;
    if (keys['KeyS']) dz += 1;
    if (keys['KeyA']) dx -= 1;
    if (keys['KeyD']) dx += 1;
    if (!dx && !dz) return;
    var yawR = WORLD.player.yaw * Math.PI / 180;
    var mx = dx * Math.cos(yawR) - dz * Math.sin(yawR);
    var mz = dx * Math.sin(yawR) + dz * Math.cos(yawR);
    var sp = 0.2;
    var body = [];
    function f64(v) {
      var hi = Math.floor(v / 4294967296), lo = v - hi * 4294967296;
      return [(hi>>>24)&255,(hi>>>16)&255,(hi>>>8)&255,hi&255,
              (lo>>>24)&255,(lo>>>16)&255,(lo>>>8)&255,lo&255];
    }
    body = body.concat(f64(WORLD.player.x + mx * sp), f64(WORLD.player.y),
      f64(WORLD.player.z + mz * sp), [1]); // onGround=true
    C.ws.send(Enc.cpacket(0x1e, body)); // Player Position
    WORLD.player.x += mx * sp; WORLD.player.z += mz * sp;
  }, 50);

})();
