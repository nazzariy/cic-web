// The head unit model: what the BMW CIC sends, when, and what it does with the answers.
// The opening sequence is the one recorded from an E70 CIC (2026-10-11); menu browsing and the steering wheel are
// modelled on the iAP spec and the BMW Music firmware's comments, so treat those parts as close, not exact.
'use strict';

class Cic {
  constructor(hooks) {
    this.h = hooks;  // log(dir, pkt, info), checks(), render(), note(text)
    this.link = null;
    this.parser = new IAP.Parser();
    this.cfg = { timeout: 1000, cache: true, nextMode: 'select', prevMode: 'control', maxLine: 40, verifyCache: false };
    this.checks = {};
    this.resetState();
    this.queue = Promise.resolve();
    this.inflight = null;
  }

  resetState() {
    this.connected = false; this.ext = false; this.ipodName = ''; this.swVer = ''; this.lingoVer = '';
    this.numTracks = 0; this.idx = -1; this.state = 0x00; this.pos = 0; this.dur = 0; this.posAt = 0;
    this.cache = new Map(); this.title = ''; this.artist = ''; this.album = ''; this.fromCache = false;
    this.shuffle = 0; this.repeat = 0; this.notifOn = false;
    this.screen = 'off'; this.menuSel = 0; this.list = null; this.message = null;
    this.stats = { sent: 0, recv: 0, lat: [], timeouts: 0, bad: 0, trackChanges: 0 };
    this.lastNotifIdxAt = 0;
  }

  // ---------- checks ----------
  check(id, label, status, detail) {
    const c = this.checks[id] || (this.checks[id] = { label, status: 'idle', detail: '', n: 0 });
    c.label = label;
    if (status === 'fail' || status === 'warn') c.n++;
    if (!(c.status === 'fail' && status === 'ok')) c.status = status;  // a failure sticks until reset
    c.detail = detail || c.detail;
    this.h.checks();
  }
  resetChecks() { this.checks = {}; this.h.checks(); }

  // ---------- transport ----------
  attach(link) {
    this.link = link;
    link.onData = bytes => this.rx(bytes);
    link.onClose = why => { this.connected = false; this.screen = 'off'; this.h.note('Порт закрито: ' + why); this.h.render(); };
  }

  async write(bytes, info) {
    this.stats.sent++;
    this.h.log('tx', bytes, info);
    await this.link.write(bytes);
  }

  rx(bytes) {
    for (const p of this.parser.feed(bytes)) {
      this.stats.recv++;
      if (!p.ok) {
        this.stats.bad++;
        this.h.log('rx', p.raw, { bad: true });
        this.check('checksum', 'Контрольні суми пакетів', 'fail', `пошкоджено: ${this.stats.bad}`);
        continue;
      }
      const pk = IAP.split(p.body);
      this.h.log('rx', p.raw, pk);
      if (this.inflight && this.match(pk)) continue;
      this.unsolicited(pk);
    }
    if (!this.stats.bad) this.check('checksum', 'Контрольні суми пакетів', 'ok', 'усі цілі');
  }

  // Does this packet answer the request in flight?
  match(pk) {
    const f = this.inflight;
    const isAck = (pk.lingo === 4 && pk.cmd === 0x01) || (pk.lingo === 0 && pk.cmd === 0x02);
    if (isAck && pk.lingo === f.lingo) {
      const st = pk.data[0];
      const ackCmd = pk.lingo === 4 ? (st === 0x06 && pk.data.length >= 6 ? pk.data[1] : (pk.data[1] << 8) | pk.data[2]) : pk.data[1];
      if ((ackCmd & 0xFF) !== (f.cmd & 0xFF)) return false;
      if (st === 0x06) {  // pending: wait as long as the device asks for
        const ms = IAP.rd32(pk.data, pk.lingo === 4 ? 2 : 2);
        f.extend(Math.min(ms + 500, 10000));
        f.pending = true;
        return true;
      }
      if (st !== 0x00) this.check('ackerr', 'Відповіді без помилок', 'warn', `${IAP.ACK[st] || st} на ${f.name}`);
      if (f.expect === 'ack' || !f.expect || st !== 0x00) { f.done(pk); return true; }
      return false;
    }
    if (Array.isArray(f.expect) && pk.lingo === f.expect[0] && pk.cmd === f.expect[1]) {
      f.got.push(pk);
      if (f.got.length >= f.count) f.done(f.count > 1 ? f.got : pk);
      return true;
    }
    return false;
  }

  // Send one request and wait for its answer (the CIC keeps one request in flight).
  request(lingo, cmd, payload = [], opt = {}) {
    const run = () => new Promise(resolve => {
      const expect = opt.expect !== undefined ? opt.expect : IAP.REPLY[IAP.key(lingo, cmd)];
      const name = (lingo === 4 ? IAP.L4 : IAP.L0)[cmd] || ('0x' + cmd.toString(16));
      const t0 = performance.now();
      let timer;
      const f = this.inflight = {
        lingo, cmd, name, expect, count: opt.count || 1, got: [], pending: false,
        done: res => {
          clearTimeout(timer); this.inflight = null;
          const ms = performance.now() - t0;
          if (!f.pending) this.stats.lat.push(ms);
          this.check('latency', 'Час відповіді', ms > 500 && !f.pending ? 'warn' : 'ok', `останній ${ms.toFixed(0)} мс, макс ${Math.max(...this.stats.lat, 0).toFixed(0)} мс`);
          resolve(res);
        },
        extend: ms => { clearTimeout(timer); timer = setTimeout(timeout, ms); },
      };
      const timeout = () => {
        this.inflight = null;
        if (!expect) return resolve(true);  // no answer expected
        this.stats.timeouts++;
        const partial = f.got.length ? ` (отримано ${f.got.length} з ${f.count})` : '';
        this.check('timeout', 'Кожен запит отримав відповідь', 'fail', `немає відповіді на ${name}${partial}`);
        resolve(f.count > 1 && f.got.length ? f.got : null);
      };
      timer = setTimeout(timeout, expect ? (opt.timeout || this.cfg.timeout) + (f.count - 1) * 30 : 250);
      const bytes = opt.raw || IAP.frame(lingo, cmd, payload);
      this.write(bytes, { lingo, cmd, data: payload, name }).catch(e => { this.h.note('Запис: ' + e.message); f.done(null); });
    });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  // ---------- strings from the device ----------
  text(pk, from, what) {
    const s = IAP.str(pk.data, from);
    if (!s.valid) {
      this.check('utf8', 'Рядки — коректний UTF-8', 'fail', `${what}: обрізано посеред літери (CIC покаже «Трек %0»)`);
      return { text: 'Трек %0', bad: true };
    }
    if (!s.terminated) this.check('nul', 'Рядки закінчуються нулем', 'warn', `${what} без 0x00 у кінці`);
    if ([...s.text].length > this.cfg.maxLine) this.check('long', `Рядки до ${this.cfg.maxLine} символів`, 'warn', `${what}: ${[...s.text].length} символів`);
    this.check('utf8', 'Рядки — коректний UTF-8', 'ok', 'усі рядки читаються');
    return { text: s.text, bad: false };
  }

  // ---------- incoming notifications ----------
  unsolicited(pk) {
    if (pk.lingo === 4 && pk.cmd === 0x27) {
      const type = pk.data[0];
      if (type === 0x04) { this.pos = IAP.rd32(pk.data, 1); this.posAt = performance.now(); this.state = 0x01; this.h.render(); return; }
      if (type === 0x00) { this.state = 0x00; this.h.render(); return; }
      if (type === 0x01) {
        const idx = IAP.rd32(pk.data, 1);
        this.lastNotifIdxAt = performance.now();
        if (idx === this.idx) this.check('index', 'Новий трек — новий номер', 'warn', `повідомлення про зміну треку з тим самим номером #${idx}: CIC лишить стару назву`);
        else this.check('index', 'Новий трек — новий номер', 'ok', `останній #${idx}`);
        this.stats.trackChanges++;
        this.loadTrack(idx);
        return;
      }
      return;
    }
    if ((pk.lingo === 4 && pk.cmd === 0x01) || (pk.lingo === 0 && pk.cmd === 0x02)) return;  // late or extra ACK
    this.check('unsolicited', 'Лише очікувані пакети', 'warn', `неочікуваний ${pk.name} (L${pk.lingo} 0x${pk.cmd.toString(16)})`);
  }

  // ---------- flows ----------
  async open(mode, baud) {
    this.resetState();
    this.parser = new IAP.Parser();
    this.screen = 'msg'; this.message = ['Підключення', 'iPod / USB'];
    this.h.render();
    const bauds = mode === 'cic' ? [57600, 19200, 57600, 19200] : [baud];
    for (const b of bauds) {
      if (this.link.isOpen) await this.link.close();
      await this.link.open(b);
      this.h.note(`Порт відкрито, ${b} бод`);
      if (await this.start()) return true;
      this.h.note(`Немає відповіді на ${b} бод`);
    }
    this.screen = 'msg'; this.message = ['iPod не відповідає', 'Перевірте USB'];
    this.h.render();
    return false;
  }

  // Opening exactly as recorded from the E70 CIC: two sync bytes, IdentifyDeviceLingoes (General + Extended, no auth),
  // then Identify(4) without its FF and RequestProtocolVersion(lingo 4) in one write.
  async start() {
    await this.write(new Uint8Array([0xFF]), { name: 'sync' });
    await new Promise(r => setTimeout(r, 80));
    await this.write(new Uint8Array([0xFF]), { name: 'sync' });
    const idl = await this.request(0, 0x13, [0x00, 0x00, 0x00, 0x11, 0, 0, 0, 0, 0, 0, 0, 0]);
    if (!idl) return false;
    this.connected = true;
    await this.request(4, 0x12, [], { raw: new Uint8Array([0x55, 0x03, 0x00, 0x01, 0x04, 0xF8, 0xFF, 0x55, 0x03, 0x04, 0x00, 0x12, 0xE7]) });
    await this.request(0, 0x01, [0x04]);
    const ui = await this.request(0, 0x03);
    await this.request(0, 0x05, [], { timeout: 1500 });
    const ui2 = await this.request(0, 0x03);
    this.ext = !!(ui2 && ui2.data[0]);
    this.check('ext', 'Розширений режим (Extended mode)', this.ext ? 'ok' : 'fail', this.ext ? 'увімкнено' : 'iPod не перейшов у розширений режим');
    const nm = await this.request(0, 0x07);
    if (nm) this.ipodName = this.text(nm, 0, 'назва iPod').text;
    const sw = await this.request(0, 0x09);
    if (sw) this.swVer = sw.data.join('.');
    const lv = await this.request(0, 0x0F, [0x04]);
    if (lv) this.lingoVer = `${lv.data[1]}.${lv.data[2]}`;
    await this.request(4, 0x16);
    await this.request(4, 0x18, [0x01]);
    const nt = await this.request(4, 0x35);
    if (nt) this.numTracks = IAP.rd32(nt.data, 0);
    const ci = await this.request(4, 0x1E);
    this.screen = 'now';
    if (ci) await this.loadTrack(IAP.rd32(ci.data, 0), true);
    await this.request(4, 0x26, [0x01]);
    this.notifOn = true;
    await this.syncModes();
    this.h.render();
    return true;
  }

  async syncModes() {
    const sh = await this.request(4, 0x2C);
    if (sh) this.shuffle = sh.data[0];
    const rp = await this.request(4, 0x2F);
    if (rp) this.repeat = rp.data[0];
  }

  // The CIC caches title/artist/album by track index: an index it has seen is not asked for again.
  async loadTrack(idx, initial) {
    const prev = this.idx;
    this.idx = idx;
    if (this.cfg.cache && this.cache.has(idx)) {
      Object.assign(this, this.cache.get(idx), { fromCache: true });
      if (this.cfg.verifyCache) {
        const t = await this.request(4, 0x20, IAP.u32(idx));
        if (t) {
          const now = this.text(t, 0, 'назва').text;
          if (now !== this.title) this.check('cache', 'Кеш CIC збігається з пристроєм', 'warn', `#${idx}: CIC показує «${this.title}», а iPod уже «${now}»`);
          else this.check('cache', 'Кеш CIC збігається з пристроєм', 'ok', 'назви збігаються');
        }
      }
    } else {
      const t = await this.request(4, 0x20, IAP.u32(idx));
      const a = await this.request(4, 0x22, IAP.u32(idx));
      const b = await this.request(4, 0x24, IAP.u32(idx));
      const m = { title: t ? this.text(t, 0, 'назва').text : '', artist: a ? this.text(a, 0, 'виконавець').text : '', album: b ? this.text(b, 0, 'альбом').text : '' };
      if (t && !m.title) this.check('empty', 'Назва треку не порожня', 'warn', `#${idx} без назви`);
      else if (t) this.check('empty', 'Назва треку не порожня', 'ok', '');
      if (t) this.cache.set(idx, m);
      Object.assign(this, m, { fromCache: false });
    }
    const ps = await this.request(4, 0x1C);
    if (ps) { this.dur = IAP.rd32(ps.data, 0); this.pos = IAP.rd32(ps.data, 4); this.state = ps.data[8]; this.posAt = performance.now(); }
    if (!initial && prev === idx && !this.fromCache) this.h.note(`Той самий трек #${idx}`);
    this.h.render();
  }

  // ---------- controls ----------
  async waitTrackChange(since) {
    // the device announces the new index with a notification; if it does not, the CIC asks
    await new Promise(r => setTimeout(r, 1500));
    if (this.lastNotifIdxAt > since) return;
    this.check('notif', 'Повідомлення про зміну треку', 'warn', 'після перемикання не прийшло PlayStatusChangeNotification');
    const ci = await this.request(4, 0x1E);
    if (ci) await this.loadTrack(IAP.rd32(ci.data, 0));
  }
  async next() {
    const t = performance.now();
    if (this.cfg.nextMode === 'select') await this.request(4, 0x28, IAP.u32(this.idx + 1), { timeout: 2500 });
    else await this.request(4, 0x29, [0x03]);
    await this.waitTrackChange(t);
  }
  async prev() {
    const t = performance.now();
    if (this.cfg.prevMode === 'select') await this.request(4, 0x28, IAP.u32(Math.max(0, this.idx - 1)), { timeout: 2500 });
    else await this.request(4, 0x29, [0x04]);
    await this.waitTrackChange(t);
  }
  seekStart(fwd) { return this.request(4, 0x29, [fwd ? 0x05 : 0x06]); }
  seekStop() { return this.request(4, 0x29, [0x07]); }
  toggle() { this.state = this.state === 0x01 ? 0x02 : 0x01; this.h.render(); return this.request(4, 0x29, [0x01]); }
  async setShuffle() { await this.request(4, 0x2E, [this.shuffle ? 0 : 1]); await this.syncModes(); this.h.render(); }
  async setRepeat() { await this.request(4, 0x31, [(this.repeat + 1) % 3]); await this.syncModes(); this.h.render(); }

  // ---------- iPod menu on the CIC screen ----------
  get menuItems() {
    return [
      { t: 'Плейлисти', cat: 1 }, { t: 'Виконавці', cat: 2 }, { t: 'Альбоми', cat: 3 }, { t: 'Жанри', cat: 4 }, { t: 'Треки', cat: 5 },
      { t: 'Випадковий порядок: ' + (this.shuffle ? 'увімк.' : 'вимк.'), act: 'shuffle' },
      { t: 'Повтор: ' + ['вимк.', 'один', 'усі'][this.repeat], act: 'repeat' },
    ];
  }
  async openList(cat, title) {
    await this.request(4, 0x16);
    const n = await this.request(4, 0x18, [cat]);
    const count = n ? IAP.rd32(n.data, 0) : 0;
    this.list = { cat, title, count, items: [], sel: 0 };
    this.screen = 'list';
    await this.fetchList(0);
  }
  async fetchList(from) {
    const L = this.list;
    if (!L || from >= L.count || L.items[from] !== undefined) return;
    const n = Math.min(8, L.count - from);
    for (let i = from; i < from + n; i++) L.items[i] = null;  // asked for
    const recs = await this.request(4, 0x1A, [L.cat, ...IAP.u32(from), ...IAP.u32(n)], { count: n });
    const arr = Array.isArray(recs) ? recs : recs ? [recs] : [];
    for (const r of arr) L.items[IAP.rd32(r.data, 0)] = this.text(r, 4, 'запис меню').text;
    this.h.render();
  }
  async selectListItem() {
    const L = this.list;
    if (!L || !L.count) return;
    if (L.cat === 5) {
      const t = performance.now();
      await this.request(4, 0x28, IAP.u32(L.sel), { timeout: 2500 });
      this.screen = 'now'; this.h.render();
      return this.waitTrackChange(t);
    }
    const t = performance.now();
    await this.request(4, 0x17, [L.cat, ...IAP.u32(L.sel)]);
    if (L.cat === 1) {
      this.screen = 'now'; this.h.render();
      return this.waitTrackChange(t);
    }
    return this.openList(5, L.items[L.sel] || 'Треки');
  }

  // iDrive controller
  async rotate(d) {
    if (this.screen === 'menu') { this.menuSel = (this.menuSel + d + this.menuItems.length) % this.menuItems.length; this.h.render(); }
    else if (this.screen === 'list' && this.list) {
      const L = this.list;
      L.sel = Math.max(0, Math.min(L.count - 1, L.sel + d));
      this.h.render();
      await this.fetchList(Math.floor(L.sel / 8) * 8);
    } else if (this.screen === 'now' && this.connected) { if (d > 0) await this.next(); else await this.prev(); }
  }
  async press() {
    if (this.screen === 'now' && this.connected) return this.toggle();
    if (this.screen === 'menu') {
      const it = this.menuItems[this.menuSel];
      if (it.act === 'shuffle') return this.setShuffle();
      if (it.act === 'repeat') return this.setRepeat();
      return this.openList(it.cat, it.t);
    }
    if (this.screen === 'list') return this.selectListItem();
  }
  back() {
    if (this.screen === 'list') { this.screen = 'menu'; this.list = null; }
    else if (this.screen === 'menu') this.screen = 'now';
    this.h.render();
  }
  menu() { if (this.connected) { this.screen = this.screen === 'menu' ? 'now' : 'menu'; this.h.render(); } }

  // position shown between notifications
  livePos() {
    if (this.state !== 0x01) return this.pos;
    return Math.min(this.dur || Infinity, this.pos + (performance.now() - this.posAt));
  }
}
