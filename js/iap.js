// iAP framing and decoding (serial transport, as the BMW CIC speaks it over the PL2303 cable).
// Small packet: FF 55 len lingo cmd... chk; large: FF 55 00 hi lo ... chk. Lingo 4 has 2-byte command IDs.
'use strict';

const IAP = (() => {
  const L0 = {
    0x00: 'RequestIdentify', 0x01: 'Identify', 0x02: 'ACK', 0x03: 'RequestRemoteUIMode', 0x04: 'ReturnRemoteUIMode',
    0x05: 'EnterRemoteUIMode', 0x06: 'ExitRemoteUIMode', 0x07: 'RequestiPodName', 0x08: 'ReturniPodName',
    0x09: 'RequestiPodSoftwareVersion', 0x0A: 'ReturniPodSoftwareVersion', 0x0B: 'RequestiPodSerialNum',
    0x0C: 'ReturniPodSerialNum', 0x0D: 'RequestiPodModelNum', 0x0E: 'ReturniPodModelNum',
    0x0F: 'RequestLingoProtocolVersion', 0x10: 'ReturnLingoProtocolVersion', 0x13: 'IdentifyDeviceLingoes',
    0x24: 'GetiPodOptions', 0x25: 'RetiPodOptions', 0x27: 'GetAccessoryInfo', 0x28: 'RetAccessoryInfo',
  };
  const L4 = {
    0x01: 'ACK', 0x0C: 'GetIndexedPlayingTrackInfo', 0x0D: 'ReturnIndexedPlayingTrackInfo',
    0x12: 'RequestProtocolVersion', 0x13: 'ReturnProtocolVersion', 0x16: 'ResetDBSelection', 0x17: 'SelectDBRecord',
    0x18: 'GetNumberCategorizedDBRecords', 0x19: 'ReturnNumberCategorizedDBRecords',
    0x1A: 'RetrieveCategorizedDatabaseRecords', 0x1B: 'ReturnCategorizedDatabaseRecord', 0x1C: 'GetPlayStatus',
    0x1D: 'ReturnPlayStatus', 0x1E: 'GetCurrentPlayingTrackIndex', 0x1F: 'ReturnCurrentPlayingTrackIndex',
    0x20: 'GetIndexedPlayingTrackTitle', 0x21: 'ReturnIndexedPlayingTrackTitle', 0x22: 'GetIndexedPlayingTrackArtistName',
    0x23: 'ReturnIndexedPlayingTrackArtistName', 0x24: 'GetIndexedPlayingTrackAlbumName',
    0x25: 'ReturnIndexedPlayingTrackAlbumName', 0x26: 'SetPlayStatusChangeNotification', 0x27: 'PlayStatusChangeNotification',
    0x28: 'PlayCurrentSelection', 0x29: 'PlayControl', 0x2C: 'GetShuffle', 0x2D: 'ReturnShuffle', 0x2E: 'SetShuffle',
    0x2F: 'GetRepeat', 0x30: 'ReturnRepeat', 0x31: 'SetRepeat', 0x33: 'GetMonoDisplayImageLimits',
    0x34: 'ReturnMonoDisplayImageLimits', 0x35: 'GetNumPlayingTracks', 0x36: 'ReturnNumPlayingTracks',
    0x37: 'SetCurrentPlayingTrack', 0x38: 'SelectSortDBRecord', 0x39: 'GetColorDisplayImageLimits',
    0x3A: 'ReturnColorDisplayImageLimits',
  };
  const ACK = {
    0x00: 'OK', 0x01: 'UnknownDBCat', 0x02: 'CmdFailed', 0x03: 'OutOfResources', 0x04: 'BadParam', 0x05: 'UnknownID',
    0x06: 'Pending', 0x07: 'NotAuthenticated', 0x10: 'CmdUnavail', 0x14: 'LingoBusy',
  };
  const PLAY = {
    0x01: 'TOGGLE', 0x02: 'STOP', 0x03: 'NEXT_TRACK', 0x04: 'PREV_TRACK', 0x05: 'SEEK_FF', 0x06: 'SEEK_RW',
    0x07: 'STOP_SEEK', 0x08: 'NEXT', 0x09: 'PREV', 0x0A: 'PLAY', 0x0B: 'PAUSE',
  };
  const STATE = { 0x00: 'stopped', 0x01: 'playing', 0x02: 'paused', 0xFF: 'error' };
  const CAT = { 0x01: 'playlist', 0x02: 'artist', 0x03: 'album', 0x04: 'genre', 0x05: 'track', 0x06: 'composer', 0x07: 'audiobook', 0x08: 'podcast' };
  const NOTIF = { 0x00: 'stopped', 0x01: 'track index', 0x02: 'FF seek stop', 0x03: 'REW seek stop', 0x04: 'position ms', 0x05: 'chapter' };

  // Expected answer for each request the head unit sends: [lingo, cmd] of the response, or 'ack'.
  const REPLY = {
    '0:03': [0, 0x04], '0:05': 'ack', '0:07': [0, 0x08], '0:09': [0, 0x0A], '0:0b': [0, 0x0C], '0:0d': [0, 0x0E],
    '0:0f': [0, 0x10], '0:13': 'ack', '0:24': [0, 0x25],
    '4:12': [4, 0x13], '4:16': 'ack', '4:17': 'ack', '4:18': [4, 0x19], '4:1a': [4, 0x1B], '4:1c': [4, 0x1D],
    '4:1e': [4, 0x1F], '4:20': [4, 0x21], '4:22': [4, 0x23], '4:24': [4, 0x25], '4:26': 'ack', '4:28': 'ack',
    '4:29': 'ack', '4:2c': [4, 0x2D], '4:2e': 'ack', '4:2f': [4, 0x30], '4:31': 'ack', '4:35': [4, 0x36],
    '4:37': 'ack', '4:38': 'ack', '4:0c': [4, 0x0D],
  };
  const key = (lingo, cmd) => lingo + ':' + cmd.toString(16).padStart(2, '0');

  function frame(lingo, cmd, payload = []) {
    const body = [lingo, ...(lingo === 4 ? [cmd >> 8, cmd & 0xFF] : [cmd]), ...payload];
    const len = body.length > 255 ? [0, body.length >> 8, body.length & 0xFF] : [body.length];
    const sum = [...len, ...body].reduce((a, b) => a + b, 0);
    return new Uint8Array([0xFF, 0x55, ...len, ...body, (-sum) & 0xFF]);
  }
  const u32 = v => [(v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF];
  const rd32 = (a, i) => ((a[i] << 24) | (a[i + 1] << 16) | (a[i + 2] << 8) | a[i + 3]) >>> 0;
  const hex = a => Array.from(a, b => b.toString(16).padStart(2, '0')).join(' ');

  // Stream parser: feed bytes, get {body, ok, raw} packets. Resyncs on bad checksum.
  class Parser {
    constructor() { this.buf = []; this.errors = 0; }
    feed(bytes) {
      for (const b of bytes) this.buf.push(b);
      const out = [];
      for (;;) {
        const i = this.buf.indexOf(0x55);
        if (i < 0) { this.buf.length = 0; break; }
        if (i > 0) this.buf.splice(0, i);  // FF sync bytes and noise before the start byte
        if (this.buf.length < 2) break;
        let n = this.buf[1], hdr = 2;
        if (n === 0) {
          if (this.buf.length < 4) break;
          n = (this.buf[2] << 8) | this.buf[3]; hdr = 4;
        }
        if (this.buf.length < hdr + n + 1) break;
        const lenBytes = this.buf.slice(1, hdr), body = this.buf.slice(hdr, hdr + n), chk = this.buf[hdr + n];
        const ok = ((lenBytes.reduce((a, b) => a + b, 0) + body.reduce((a, b) => a + b, 0) + chk) & 0xFF) === 0;
        if (!ok || n === 0) { this.errors++; out.push({ body, ok: false, raw: this.buf.slice(0, hdr + n + 1) }); this.buf.splice(0, 1); continue; }
        out.push({ body, ok: true, raw: [0xFF, ...this.buf.slice(0, hdr + n + 1)] });
        this.buf.splice(0, hdr + n + 1);
      }
      return out;
    }
  }

  const utf8 = new TextDecoder('utf-8', { fatal: true });
  // NUL-terminated string; {text, valid, bytes}
  function str(a, from = 0) {
    let end = a.indexOf(0, from);
    const terminated = end >= 0;
    if (end < 0) end = a.length;
    const bytes = a.slice(from, end);
    let text, valid = true;
    try { text = utf8.decode(new Uint8Array(bytes)); } catch { valid = false; text = new TextDecoder().decode(new Uint8Array(bytes)); }
    return { text, valid, terminated, bytes: bytes.length };
  }

  // Split a packet body into {lingo, cmd, data, name}
  function split(body) {
    const lingo = body[0];
    if (lingo === 4) return { lingo, cmd: (body[1] << 8) | body[2], data: body.slice(3), name: L4[(body[1] << 8) | body[2]] || '?' };
    return { lingo, cmd: body[1], data: body.slice(2), name: (lingo === 0 ? L0 : {})[body[1]] || '?' };
  }

  // Human-readable details of a packet from either side
  function describe(p, fromHost) {
    const { lingo, cmd, data } = p;
    const s = [];
    if (lingo === 4) {
      switch (cmd) {
        case 0x01: {
          const st = ACK[data[0]] || ('0x' + data[0].toString(16));
          if (data[0] === 0x06 && data.length >= 6) s.push(`${st} cmd 0x${data[1].toString(16)} ${rd32(data, 2)} ms`);
          else s.push(`${st} ${L4[(data[1] << 8) | data[2]] || ''}`);
          break;
        }
        case 0x17: case 0x18: case 0x1A: s.push(CAT[data[0]] || data[0]);
          if (cmd !== 0x18) s.push('#' + rd32(data, 1)); if (cmd === 0x1A) s.push('×' + rd32(data, 5)); break;
        case 0x19: case 0x1F: case 0x36: s.push(rd32(data, 0)); break;
        case 0x1B: s.push('#' + rd32(data, 0), '"' + str(data, 4).text + '"'); break;
        case 0x1D: s.push(`${STATE[data[8]] || data[8]} ${(rd32(data, 4) / 1000).toFixed(1)}/${(rd32(data, 0) / 1000).toFixed(1)} s`); break;
        case 0x20: case 0x22: case 0x24: case 0x28: case 0x37: s.push('#' + rd32(data, 0)); break;
        case 0x21: case 0x23: case 0x25: s.push('"' + str(data, 0).text + '"'); break;
        case 0x26: s.push(data[0] ? 'on' : 'off'); break;
        case 0x27: s.push(NOTIF[data[0]] || data[0]); if (data.length >= 5) s.push(data[0] === 0x04 ? (rd32(data, 1) / 1000).toFixed(1) + ' s' : '#' + rd32(data, 1)); break;
        case 0x29: s.push(PLAY[data[0]] || data[0]); break;
        case 0x2D: case 0x2E: s.push(['off', 'tracks', 'albums'][data[0]] || data[0]); break;
        case 0x30: case 0x31: s.push(['off', 'one', 'all'][data[0]] || data[0]); break;
      }
    } else if (lingo === 0) {
      switch (cmd) {
        case 0x02: s.push((ACK[data[0]] || data[0]) + ' ' + (L0[data[1]] || '0x' + (data[1] ?? 0).toString(16))); break;
        case 0x04: s.push(data[0] ? 'extended' : 'standard'); break;
        case 0x08: case 0x0C: case 0x0E: s.push('"' + str(data, 0).text + '"'); break;
        case 0x0A: s.push(data.join('.')); break;
        case 0x10: s.push(`lingo ${data[0]} v${data[1]}.${data[2]}`); break;
        case 0x0F: case 0x01: s.push('lingo ' + data[0]); break;
      }
    }
    return s.join(' ');
  }

  return { L0, L4, ACK, PLAY, STATE, CAT, NOTIF, REPLY, key, frame, u32, rd32, hex, Parser, str, split, describe };
})();
