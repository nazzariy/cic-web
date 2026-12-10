// Transports: the real device over Web Serial (S3 seen by the PC as a PL2303 /dev/ttyUSB*), over WebUSB (Windows,
// WinUSB bound to the device), or a built-in demo iPod.
'use strict';

class SerialLink {
  constructor() { this.port = null; this.reader = null; this.onData = null; this.onClose = null; this.baud = 0; this.closing = false; }
  get name() { return 'USB'; }
  static supported() { return 'serial' in navigator; }

  async pick() {
    const filters = [{ usbVendorId: 0x067B, usbProductId: 0x2303 }];
    try { this.port = await navigator.serial.requestPort({ filters }); }
    catch (e) { if (e.name === 'NotFoundError') this.port = await navigator.serial.requestPort(); else throw e; }
    return this.port;
  }
  async known() {
    const ports = await navigator.serial.getPorts();
    this.port = ports.find(p => p.getInfo().usbVendorId === 0x067B) || ports[0] || null;
    return this.port;
  }
  info() {
    if (!this.port) return '';
    const i = this.port.getInfo();
    return i.usbVendorId ? `${i.usbVendorId.toString(16).padStart(4, '0')}:${(i.usbProductId || 0).toString(16).padStart(4, '0')}` : 'порт';
  }

  async open(baud) {
    if (!this.port) throw new Error('порт не вибрано');
    this.closing = false;
    await this.port.open({ baudRate: baud, bufferSize: 4096 });
    this.baud = baud;
    this.loop();
  }
  async loop() {
    while (this.port && this.port.readable && !this.closing) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value && this.onData) this.onData(value);
        }
      } catch (e) {
        if (!this.closing && this.onClose) this.onClose(e.message || String(e));
        break;
      } finally {
        try { this.reader.releaseLock(); } catch {}
      }
    }
  }
  async write(bytes) {
    if (!this.port || !this.port.writable) throw new Error('порт закритий');
    const w = this.port.writable.getWriter();
    try { await w.write(bytes); } finally { w.releaseLock(); }
  }
  async close() {
    this.closing = true;
    try { if (this.reader) await this.reader.cancel(); } catch {}
    try { await this.port.close(); } catch {}
    this.baud = 0;
  }
  get isOpen() { return !!(this.port && this.port.readable); }
}

// The same device over WebUSB, for Windows: there the Prolific driver cannot start the S3's PL2303 emulation
// (Code 10) and newer ones reject PL2303HXA outright. Bind WinUSB to 067B:2303 once (README), then this class
// plays the PL2303 host driver itself, the way Linux's pl2303 does: SET_LINE, SET_CONTROL, bulk EP2 out / EP3 in.
class UsbLink {
  constructor() { this.dev = null; this.onData = null; this.onClose = null; this.baud = 0; this.closing = false; this.opened = false; }
  get name() { return 'USB (WinUSB)'; }
  get port() { return this.dev; }
  static supported() { return 'usb' in navigator; }

  async pick() {
    this.dev = await navigator.usb.requestDevice({ filters: [{ vendorId: 0x067B, productId: 0x2303 }] });
    return this.dev;
  }
  async known() {
    const devs = await navigator.usb.getDevices();
    this.dev = devs.find(d => d.vendorId === 0x067B && d.productId === 0x2303) || null;
    return this.dev;
  }
  info() { return this.dev ? '067b:2303 WinUSB' : ''; }

  ctrl(request, value, data) {
    const setup = { requestType: 'class', recipient: 'interface', request, value, index: 0 };
    return data ? this.dev.controlTransferOut(setup, data) : this.dev.controlTransferOut(setup);
  }
  async open(baud) {
    if (!this.dev) throw new Error('пристрій не вибрано');
    this.closing = false;
    await this.dev.open();
    if (!this.dev.configuration) await this.dev.selectConfiguration(1);
    await this.dev.claimInterface(0);
    const line = new Uint8Array(7);
    new DataView(line.buffer).setUint32(0, baud, true);
    line[6] = 8;  // 8N1
    await this.ctrl(0x20, 0, line);  // SET_LINE
    await this.ctrl(0x22, 0x03);     // SET_CONTROL: DTR + RTS, as when a program opens the tty
    this.baud = baud;
    this.opened = true;
    this.loop();
  }
  async loop() {
    while (this.opened && !this.closing) {
      try {
        const r = await this.dev.transferIn(3, 64);
        if (r.status === 'stall') { await this.dev.clearHalt('in', 3); continue; }
        if (r.data && r.data.byteLength && this.onData) this.onData(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength));
      } catch (e) {
        if (!this.closing) { this.opened = false; this.baud = 0; if (this.onClose) this.onClose(e.message || String(e)); }
        break;
      }
    }
  }
  async write(bytes) {
    if (!this.opened) throw new Error('порт закритий');
    const r = await this.dev.transferOut(2, bytes);
    if (r.status !== 'ok') throw new Error('USB: ' + r.status);
  }
  async close() {
    this.closing = true;
    try { if (this.opened) await this.ctrl(0x22, 0x00); } catch {}  // drop DTR/RTS like closing the tty
    this.opened = false;
    try { await this.dev.releaseInterface(0); } catch {}
    try { await this.dev.close(); } catch {}  // also ends the pending transferIn
    this.baud = 0;
  }
  get isOpen() { return this.opened; }
}

// A small simulated iPod that answers like the BMW Music firmware (espod) does. For trying the emulator without hardware.
class DemoLink {
  constructor() {
    this.onData = null; this.onClose = null; this.baud = 0; this.faults = false;
    this.tracks = [
      ['Ніч яка місячна', 'Демо-виконавець', 'Народні пісні', 214000],
      ['Червона рута', 'Демо-виконавець', 'Народні пісні', 187000],
      ['Океан', 'Гурт «Тест»', 'Альбом для перевірки', 241000],
      ['Дуже довга назва треку, щоб перевірити, як магнітола обрізає рядок', 'Виконавець з дуже довгим ім’ям для перевірки', 'Альбом', 199000],
      ['Track in English', 'Test Artist', 'Demo Album', 175000],
    ];
    this.playlists = ['Зараз грає', 'Підключити телефон', 'Wi-Fi налаштування'];
    this.reset();
  }
  get name() { return 'демо'; }
  reset() {
    this.idx = 0; this.song = 0; this.pos = 0; this.state = 0x02; this.notif = false; this.ext = false;
    this.shuffle = 0; this.repeat = 0; this.total = 1000; clearInterval(this.timer); this.timer = null;
  }
  info() { return 'вбудований iPod'; }
  async open(baud) {
    this.baud = baud; this.reset(); this.isOpen = true;
    this.timer = setInterval(() => this.tick(), 1000);
  }
  async close() { this.isOpen = false; clearInterval(this.timer); this.timer = null; this.baud = 0; }
  tick() {
    if (this.state !== 0x01) return;
    this.pos += 1000;
    const dur = this.tracks[this.song][3];
    if (this.pos >= dur) return this.change(this.idx + 1, this.song + 1);
    if (this.notif) this.send(4, 0x27, [0x04, ...IAP.u32(this.pos)]);
  }
  send(lingo, cmd, payload = [], delay = 8) {
    const f = IAP.frame(lingo, cmd, payload);
    if (this.faults && Math.random() < 0.03) f[f.length - 1] ^= 0x5A;  // broken checksum
    setTimeout(() => this.isOpen && this.onData && this.onData(f), delay);
  }
  ack4(cmd, st = 0) { this.send(4, 0x01, [st, 0x00, cmd]); }
  ack0(cmd, st = 0) { this.send(0, 0x02, [st, cmd]); }
  sz(s) { return [...new TextEncoder().encode(s), 0]; }
  meta(i) { return this.tracks[((i % this.tracks.length) + this.tracks.length) % this.tracks.length]; }
  change(newIdx, song) {
    // faults: sometimes keep the same index for a new song (the CIC would keep showing the old title)
    this.idx = this.faults && Math.random() < 0.3 ? this.idx : newIdx;
    this.song = ((song % this.tracks.length) + this.tracks.length) % this.tracks.length;
    this.pos = 0; this.state = 0x01;
    if (this.notif) this.send(4, 0x27, [0x01, ...IAP.u32(this.idx)], 300);
  }
  async write(bytes) {
    if (!this.isOpen) throw new Error('порт закритий');
    if (!this.parser) this.parser = new IAP.Parser();
    for (const p of this.parser.feed(bytes)) if (p.ok) this.handle(IAP.split(p.body));
  }
  handle({ lingo, cmd, data }) {
    const r32 = i => IAP.rd32(data, i);
    if (lingo === 0) {
      switch (cmd) {
        case 0x13: case 0x01: return this.ack0(cmd);
        case 0x03: return this.send(0, 0x04, [this.ext ? 1 : 0]);
        case 0x05: this.ext = true; return this.ack0(cmd);
        case 0x06: this.ext = false; return this.ack0(cmd);
        case 0x07: return this.send(0, 0x08, this.sz('BMW Music DEMO'));
        case 0x09: return this.send(0, 0x0A, [1, 0, 0]);
        case 0x0F: return this.send(0, 0x10, [data[0], 1, 12]);
        default: return this.ack0(cmd, 0x05);
      }
    }
    if (lingo !== 4) return;
    switch (cmd) {
      case 0x12: return this.send(4, 0x13, [1, 12]);
      case 0x16: case 0x38: return this.ack4(cmd);
      case 0x17: this.ack4(cmd); if (data[0] === 1 && r32(1) === 1) this.change(this.idx + 1, this.song); return;
      case 0x18: return this.send(4, 0x19, IAP.u32(data[0] === 1 ? this.playlists.length : data[0] === 5 ? this.total : 1));
      case 0x1A: {
        const cat = data[0], from = r32(1), n = r32(5);
        for (let i = from; i < from + n; i++) {
          const name = cat === 1 ? (this.playlists[i] || '-') : cat === 2 ? this.meta(this.song)[1] : cat === 3 ? this.meta(this.song)[2] : this.meta(this.song)[0];
          this.send(4, 0x1B, [...IAP.u32(i), ...this.sz(name)], 8 + (i - from) * 4);
        }
        return;
      }
      case 0x1C: return this.send(4, 0x1D, [...IAP.u32(this.meta(this.song)[3]), ...IAP.u32(this.pos), this.state]);
      case 0x1E: return this.send(4, 0x1F, IAP.u32(this.idx));
      case 0x20: return this.send(4, 0x21, this.sz(this.meta(this.song)[0]));
      case 0x22: return this.send(4, 0x23, this.sz(this.meta(this.song)[1]));
      case 0x24: return this.send(4, 0x25, this.sz(this.meta(this.song)[2]));
      case 0x26: this.notif = !!data[0]; return this.ack4(cmd);
      case 0x28: case 0x37: {
        const want = r32(0);
        if (want === this.idx) return this.ack4(cmd);
        this.send(4, 0x01, [0x06, cmd & 0xFF, ...IAP.u32(1500)]);  // pending, like espod
        const fwd = want > this.idx || (want === 0 && this.idx > 1);
        this.change(want, this.song + (fwd ? 1 : -1));
        return this.send(4, 0x01, [0x00, 0x00, cmd], 450);
      }
      case 0x29: {
        const c = data[0];
        if (c === 0x01) this.state = this.state === 0x01 ? 0x02 : 0x01;
        else if (c === 0x0A) this.state = 0x01;
        else if (c === 0x0B || c === 0x02) this.state = 0x02;
        else if (c === 0x03 || c === 0x08) { this.ack4(cmd); return this.change(this.idx + 1, this.song + 1); }
        else if (c === 0x04 || c === 0x09) { this.ack4(cmd); return this.change(this.idx + 1, this.song - 1); }
        return this.ack4(cmd);
      }
      case 0x2C: return this.send(4, 0x2D, [this.shuffle]);
      case 0x2E: this.shuffle = data[0]; return this.ack4(cmd);
      case 0x2F: return this.send(4, 0x30, [this.repeat]);
      case 0x31: this.repeat = data[0]; return this.ack4(cmd);
      case 0x35: return this.send(4, 0x36, IAP.u32(this.total));
      default: return this.ack4(cmd, 0x05);
    }
  }
}
