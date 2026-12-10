// CIC screen, drawn after the BMW CIC training material (ST815, 2009): near-black background, a champagne arc that
// splits the screen, the previous menu level dimmed on the left, the controller symbol on the arc with a red line to
// the red-framed selection, a header with a dark time box, a scroll bar and the "+" for the split screen.
// Drawn in a fixed 1280 x 480 space and scaled to fit. Car menus in English; device texts shown as they come.
'use strict';

const ICON = {
  media: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 13a8 8 0 0 1 13.7-5.6"/><path d="M7 13a5 5 0 0 1 8.5-3.5"/><path d="M14 20V11l6-1.5v8.5"/><circle cx="12" cy="20" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M7 9h4M7 12h4M7 15h4M14 9h3M14 12h3"/></svg>',
  artist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2z"/></svg>',
  album: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 5a7 7 0 0 1 7 7"/></svg>',
  usb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3v14M12 3l-2 3h4zM12 13l-4-3V8M12 15l4-3v-2"/><circle cx="12" cy="19" r="2"/></svg>',
  opt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
};
const CHECK = '&#10003;';
const cfmt = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

class CicUi {
  constructor(cic, el) {
    this.cic = cic; this.el = el;
    this.stack = [{ id: 'main', sel: 0 }];
    this.split = false;
    el.innerHTML = '<div class="scr" id="cicScr"></div>';
    this.scr = el.firstChild;
    new ResizeObserver(() => this.fit()).observe(el);
  }
  fit() { this.scr.style.transform = `scale(${this.el.clientWidth / 1280})`; }
  get top() { return this.stack[this.stack.length - 1]; }

  // ---------- menu model ----------
  level(L) {
    const c = this.cic, name = c.ipodName || 'iPod';
    switch (L.id) {
      case 'main': return { title: 'Main menu', icon: 'menu', items: [
        { t: 'CD/Multimedia', go: 'mm' }, { t: 'Radio', stub: 1 }, { t: 'Telephone', stub: 1 }, { t: 'Navigation', stub: 1 },
        { t: 'Contacts', stub: 1 }, { t: 'BMW Services', stub: 1 }, { t: 'Vehicle information', stub: 1 }, { t: 'Settings', stub: 1 }] };
      case 'mm': return { title: 'CD/Multimedia', icon: 'media', items: [
        { t: 'CD/DVD', stub: 1 }, { t: 'Music collection', stub: 1 },
        { t: 'External devices', go: 'ext', check: c.connected }, { t: 'Tone', stub: 1 }] };
      case 'ext': return { title: 'External devices', icon: 'usb', items: [
        { t: c.connected ? name : 'USB/iPod', go: 'ipod', check: c.connected, disabled: !c.connected },
        { t: 'AUX front', stub: 1 }] };
      case 'ipod': return { title: name, icon: 'usb', info: true, items: c.connected ? [
        { t: c.title || '—', now: true, check: true },
        { t: 'Playlists', cat: 1 }, { t: 'Artists', cat: 2 }, { t: 'Albums', cat: 3 }, { t: 'Songs', cat: 5 }, { t: 'Genres', cat: 4 }]
        : [{ t: 'iPod not available', disabled: true }] };
      case 'list': {
        const list = L.list || { count: 0, items: [], sel: 0, cat: 0 };
        const items = [];
        for (let i = 0; i < list.count; i++) items.push({ t: list.items[i] == null ? '…' : list.items[i], wait: list.items[i] == null, check: list.cat === 5 && i === c.idx, li: i });
        if (!list.count) items.push({ t: 'No entries', disabled: true });
        return { title: L.title, icon: 'usb', items, list };
      }
      case 'options': return { title: 'Options', icon: 'opt', items: [
        { t: 'Random', box: c.shuffle ? 1 : 0, act: 'shuffle' },
        { t: 'Repeat: ' + (['off', 'track', 'all'][c.repeat] || 'off'), act: 'repeat' },
        { t: 'Split screen', box: this.split ? 1 : 0, act: 'split' },
        { t: 'Tone', stub: 1 }] };
      case 'stub': return { title: L.title, icon: 'menu', items: [{ t: 'Not available in the emulator', disabled: true }] };
    }
    return { title: '', items: [] };
  }
  sel(L) { return L.id === 'list' ? (L.list ? L.list.sel : 0) : L.sel || 0; }

  // ---------- controller ----------
  async rotate(d) {
    const L = this.top, m = this.level(L);
    if (L.id === 'list') {
      const list = L.list; if (!list || !list.count) return;
      list.sel = Math.max(0, Math.min(list.count - 1, list.sel + d));
      this.render();
      return this.cic.fetchList(Math.floor(list.sel / 8) * 8);
    }
    L.sel = Math.max(0, Math.min(m.items.length - 1, (L.sel || 0) + d));
    this.render();
  }
  async press() {
    const c = this.cic, L = this.top, m = this.level(L);
    if (L.id === 'list') {
      const list = L.list; if (!list || !list.count) return;
      const cat = list.cat;
      c.list = list;
      await c.selectListItem();
      if (cat === 1 || cat === 5) { this.popTo('ipod'); this.top.sel = 0; }
      else if (c.list && c.list !== list) this.stack.push({ id: 'list', list: c.list, title: c.list.title });
      return this.render();
    }
    const it = m.items[L.sel || 0];
    if (!it || it.disabled) return;
    if (it.go) { this.stack.push({ id: it.go, sel: 0 }); return this.render(); }
    if (it.stub) { this.stack.push({ id: 'stub', sel: 0, title: it.t }); return this.render(); }
    if (it.now) return c.toggle();
    if (it.cat) {
      await c.openList(it.cat, it.t);
      this.stack.push({ id: 'list', list: c.list, title: it.t });
      return this.render();
    }
    if (it.act === 'shuffle' && c.connected) await c.setShuffle();
    else if (it.act === 'repeat' && c.connected) await c.setRepeat();
    else if (it.act === 'split') this.split = !this.split;
    this.render();
  }
  // keyboard "right": open what is selected, like tilting the controller into a submenu (no play/pause here)
  forward() {
    const L = this.top;
    if (L.id === 'list') return this.press();
    const it = this.level(L).items[L.sel || 0];
    if (it && !it.now && !it.disabled) return this.press();
  }
  jump(to) {
    const L = this.top, n = L.id === 'list' ? (L.list ? L.list.count : 0) : this.level(L).items.length;
    if (!n) return;
    return this.rotate((to === 'end' ? n - 1 : 0) - this.sel(L));
  }
  back() {
    if (this.stack.length > 1) this.stack.pop();
    if (this.top.id === 'list') this.cic.list = this.top.list;
    this.render();
  }
  popTo(id) { while (this.stack.length > 1 && this.top.id !== id) this.stack.pop(); }
  menu() { this.stack = [{ id: 'main', sel: 0 }]; this.render(); }
  option() { if (this.top.id === 'options') this.back(); else { this.stack.push({ id: 'options', sel: 0 }); this.render(); } }
  tilt(d) { if (d > 0 && this.top.id !== 'options') { this.split = !this.split; return this.render(); } return d > 0 ? null : this.back(); }
  direct(key) {
    if (key === 'cd') return this.goSource();
    const t = { radio: 'Radio', tel: 'Telephone', nav: 'Navigation' }[key];
    this.stack = [{ id: 'main', sel: { radio: 1, tel: 2, nav: 3 }[key] }, { id: 'stub', sel: 0, title: t }];
    this.render();
  }
  goSource() {
    this.stack = [{ id: 'main', sel: 0 }, { id: 'mm', sel: 2 }, { id: 'ext', sel: 0 }];
    if (this.cic.connected) this.stack.push({ id: 'ipod', sel: 0 });
    this.render();
  }

  // ---------- drawing ----------
  render() {
    const c = this.cic, L = this.top, m = this.level(L), prev = this.stack[this.stack.length - 2];
    const right = this.split ? 800 : L.id === 'main' ? 1235 : 1150;
    let h = '<div class="bgl"></div>';

    // left side: previous level dimmed, or the rings of the main menu
    if (prev) {
      const pm = this.level(prev), ps = this.sel(prev);
      h += `<div class="ptitle">${esc(pm.title)}</div><div class="prev">` +
        pm.items.slice(0, 7).map((it, i) => `<div class="pr${i === ps ? ' on' : ''}">${it.check ? `<i>${CHECK}</i>` : '<i></i>'}${esc(it.t)}</div>`).join('') + '</div>' +
        `<div class="lband"></div><div class="srcic">${ICON[pm.icon || 'menu']}</div>`;
    } else {
      h += '<div class="rings"></div>';
    }
    h += '<svg class="arc" viewBox="0 0 1280 480" preserveAspectRatio="none"><defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#6d6150"/><stop offset=".45" stop-color="#e6d6b4"/><stop offset=".6" stop-color="#cbb790"/><stop offset="1" stop-color="#5b5142"/></linearGradient></defs>' +
      '<path d="M372 0 Q318 240 372 480" fill="none" stroke="#000" stroke-width="16" opacity=".6"/>' +
      '<path d="M372 0 Q318 240 372 480" fill="none" stroke="url(#ag)" stroke-width="4"/></svg>';

    // header
    const d = new Date(), clock = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    h += `<div class="hd" style="right:${1280 - right - 40}px"><span class="hic">${ICON[m.icon || 'menu']}</span><span class="ht">${esc(m.title)}</span>` +
      `<span class="tbox"><span class="clk">${clock}</span><span class="tst">${c.connected && c.state === 0x01 ? ICON.note : ''}</span></span></div>`;

    // rows
    const rowsTop = 62, info = m.info && c.connected ? 3 : 0;
    const rowH = L.id === 'main' ? 51.5 : 57.5;
    const visible = Math.floor((480 - rowsTop) / rowH) - info;
    const s = this.sel(L), n = m.items.length;
    const first = Math.max(0, Math.min(s - Math.floor(visible / 2), n - visible));
    let y = rowsTop;
    h += `<div class="rows" style="right:${1280 - right}px">`;
    if (info) {
      const pos = `<span data-pos>${cfmt(c.livePos())}</span>`;
      h += `<div class="row inf" style="top:${y}px"><i class="ri">${ICON.artist}</i><span class="tx">${esc(c.artist || '—')}</span></div>`; y += rowH;
      h += `<div class="row inf" style="top:${y}px"><i class="ri">${ICON.album}</i><span class="tx">${esc(c.album || '—')}</span></div>`; y += rowH;
      h += `<div class="row inf tm" style="top:${y}px"><i class="ri"></i>${pos}<span class="pb"><b data-bar></b></span><span class="nn">${c.idx + 1}/${c.numTracks || '?'}</span>` +
        `${c.fromCache ? '<span class="cache" title="Назву взято з кешу CIC за номером треку">cache</span>' : ''}</div>`; y += rowH;
    }
    let selY = null;
    for (let i = first; i < Math.min(n, first + visible); i++, y += rowH) {
      const it = m.items[i], on = i === s;
      if (on) selY = y;
      const lead = it.box !== undefined ? `<i class="bx${it.box ? ' on' : ''}"></i>` : it.check ? `<i class="ck">${CHECK}</i>` : '<i class="ck"></i>';
      const tail = it.now ? `<i class="st">${c.state === 0x01 ? ICON.play : ICON.pause}</i>` : '';
      h += `<div class="row${on ? ' sel' : ''}${it.disabled ? ' dis' : ''}${it.wait ? ' wait' : ''}${L.id === 'main' ? ' band' : ''}" style="top:${y}px;height:${rowH}px">${lead}<span class="tx">${esc(it.t)}</span>${tail}</div>`;
    }
    h += '</div>';
    if (n > visible) {
      const trackTop = rowsTop + info * rowH + 8, trackH = 480 - trackTop - 12, bh = Math.max(24, trackH * visible / n);
      h += `<div class="sb" style="left:${right + 34}px;top:${trackTop + (trackH - bh) * first / Math.max(1, n - visible)}px;height:${bh}px"></div>`;
    }

    // controller symbol on the arc and the red line to the selection
    const ky = 290;
    h += L.id === 'main' ? `<div class="knob ic">${ICON.media}</div>` : '<div class="knob"><span>&#9664;</span><span>&#9654;</span></div>';
    if (selY !== null) {
      const ty = selY + rowH / 2;
      h += `<svg class="link" viewBox="0 0 1280 480"><path d="M438 ${ky} L476 ${ty}" stroke="#d8442b" stroke-width="2" fill="none"/></svg>`;
      h += `<div class="frame" style="top:${selY + 3}px;height:${rowH - 6}px;right:${1280 - right + 6}px"></div>`;
    }
    h += this.split ? this.drawSplit() : L.id === 'main' ? '' : '<div class="plus">+</div>';
    this.scr.innerHTML = h;
    this.fit();
    this.tick();
  }

  drawSplit() {
    const c = this.cic;
    return `<div class="split"><div class="sph">${esc(c.connected ? (c.ipodName || 'iPod') : 'Entertainment')}</div>` +
      (c.connected ? `<div class="cov">${ICON.note}</div><div class="s1">${esc(c.title || '—')}</div><div class="s2">${esc(c.artist || '')}</div>` +
      `<div class="s2"><span data-pos>0:00</span> / ${fmt(c.dur)}</div>` : '<div class="s2" style="margin-top:160px">No signal</div>') + '</div>';
  }

  tick() {
    const c = this.cic, p = c.livePos();
    for (const e of this.scr.querySelectorAll('[data-pos]')) e.textContent = cfmt(p);
    for (const e of this.scr.querySelectorAll('[data-bar]')) e.style.width = c.dur ? Math.min(100, p / c.dur * 100) + '%' : '0';
    const clk = this.scr.querySelector('.clk');
    if (clk) { const d = new Date(); clk.textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }
  }
}
