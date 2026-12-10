// CIC-style screen: menu levels that open to the right, the previous ones stacked at the left edge, a highlight bar
// moved by the controller, Options panel from the right, optional split screen. Car menus are in English (as set in
// the car); everything the device sends (titles, playlists, overlays) is shown as is.
'use strict';

const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><path d="M6 6h12v12H6z" fill="currentColor"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  disc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/></svg>',
  radio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8l10-5"/><circle cx="8" cy="14" r="2.5"/><path d="M14 13h4M14 16h4"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/></svg>',
  nav: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 2l7 19-7-4-7 4z"/></svg>',
  car: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 15l2-6a2 2 0 0 1 2-1.4h10A2 2 0 0 1 19 9l2 6v4h-3v-2H6v2H3z"/><circle cx="7.5" cy="14" r="1"/><circle cx="16.5" cy="14" r="1"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
  usb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 3v15M12 3l-2 3h4zM12 13l-4-3V8M12 15l4-3v-2"/><circle cx="12" cy="19.5" r="1.8"/><rect x="7" y="6.5" width="2" height="2"/><circle cx="16" cy="9" r="1"/></svg>',
  aux: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 2v9M10 11h4v4h-4zM11 15v4h2v-4M12 19v3"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M19 4l2 3-2 3M19 14l2 3-2 3"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/></svg>',
};

class CicUi {
  constructor(cic, el) {
    this.cic = cic; this.el = el;
    this.stack = [{ id: 'main', sel: 0 }];
    this.options = null;  // {sel}
    this.split = false;
    this.popup = null;    // {text, until}
  }
  get top() { return this.stack[this.stack.length - 1]; }
  title(id) {
    return { main: 'Main menu', mm: 'CD/Multimedia', ipod: this.cic.ipodName || 'iPod', stub: this.top.stubTitle || '', list: '' }[id] || '';
  }

  items(level) {
    const c = this.cic;
    switch (level.id) {
      case 'main': return [
        { t: 'CD/Multimedia', icon: 'disc', go: 'mm' }, { t: 'Radio', icon: 'radio', stub: 'Radio' },
        { t: 'Telephone', icon: 'phone', stub: 'Telephone' }, { t: 'Navigation', icon: 'nav', stub: 'Navigation' },
        { t: 'Vehicle Info', icon: 'car', stub: 'Vehicle Info' }, { t: 'Settings', icon: 'gear', stub: 'Settings' },
      ];
      case 'mm': return [
        { t: 'CD/DVD', icon: 'disc', sub: 'No disc', disabled: true },
        { t: c.connected ? (c.ipodName || 'iPod') : 'USB/iPod', icon: 'usb', sub: c.connected ? (c.title ? '' : '') : 'No device', disabled: !c.connected, go: 'ipod' },
        { t: 'AUX front', icon: 'aux', disabled: true },
      ];
      case 'ipod': return [
        { now: true },
        { t: 'Playlists', cat: 1 }, { t: 'Artists', cat: 2 }, { t: 'Albums', cat: 3 },
        { t: 'Songs', cat: 5 }, { t: 'Genres', cat: 4 },
      ];
      case 'stub': return [{ t: 'Not available in the emulator', disabled: true }];
    }
    return [];
  }
  optionItems() {
    const c = this.cic;
    return [
      { t: 'Random', val: c.shuffle ? 'On' : 'Off', act: 'shuffle', icon: 'shuffle' },
      { t: 'Repeat', val: ['Off', 'Track', 'All'][c.repeat] || 'Off', act: 'repeat', icon: 'repeat' },
      { t: 'Split screen', val: this.split ? 'On' : 'Off', act: 'split' },
      { t: 'Tone', disabled: true },
    ];
  }

  // ---------- controller ----------
  async rotate(d) {
    if (this.options) { const n = this.optionItems().length; this.options.sel = (this.options.sel + d + n) % n; return this.render(); }
    const L = this.top;
    if (L.id === 'list') {
      const list = L.list; if (!list || !list.count) return;
      list.sel = Math.max(0, Math.min(list.count - 1, list.sel + d));
      this.render();
      return this.cic.fetchList(Math.floor(list.sel / 8) * 8);
    }
    const n = this.items(L).length;
    L.sel = Math.max(0, Math.min(n - 1, L.sel + d));
    this.render();
  }
  async press() {
    const c = this.cic;
    if (this.options) {
      const it = this.optionItems()[this.options.sel];
      if (it.act === 'shuffle' && c.connected) await c.setShuffle();
      else if (it.act === 'repeat' && c.connected) await c.setRepeat();
      else if (it.act === 'split') this.split = !this.split;
      return this.render();
    }
    const L = this.top;
    if (L.id === 'list') {
      const list = L.list; if (!list || !list.count) return;
      const before = list.cat;
      c.list = list;
      await c.selectListItem();
      if (before === 1 || before === 5) { this.popTo('ipod'); this.top.sel = 0; }
      else if (c.list && c.list !== list) this.stack.push({ id: 'list', list: c.list, title: c.list.title });
      return this.render();
    }
    const it = this.items(L)[L.sel];
    if (!it || it.disabled) return;
    if (it.go) { this.stack.push({ id: it.go, sel: it.go === 'ipod' ? 0 : 1 }); return this.render(); }
    if (it.stub) { this.stack.push({ id: 'stub', sel: 0, stubTitle: it.stub }); return this.render(); }
    if (it.now) return c.toggle();
    if (it.cat) {
      await c.openList(it.cat, it.t);
      this.stack.push({ id: 'list', list: c.list, title: it.t });
      return this.render();
    }
  }
  back() {
    if (this.options) { this.options = null; return this.render(); }
    if (this.stack.length > 1) this.stack.pop();
    const L = this.top;
    if (L.id === 'list') this.cic.list = L.list;
    this.render();
  }
  popTo(id) { while (this.stack.length > 1 && this.top.id !== id) this.stack.pop(); }
  menu() { this.options = null; this.stack = [{ id: 'main', sel: 0 }]; this.render(); }
  option() { this.options = this.options ? null : { sel: 0 }; this.render(); }
  tilt(d) { return d > 0 ? this.press() : this.back(); }
  direct(key) {
    this.options = null;
    if (key === 'cd') this.goSource();
    else this.stack = [{ id: 'main', sel: { radio: 1, tel: 2, nav: 3 }[key] || 0 }, { id: 'stub', sel: 0, stubTitle: { radio: 'Radio', tel: 'Telephone', nav: 'Navigation' }[key] }];
    this.render();
  }
  goSource() {
    this.options = null;
    this.stack = [{ id: 'main', sel: 0 }, { id: 'mm', sel: 1 }];
    if (this.cic.connected) this.stack.push({ id: 'ipod', sel: 0 });
    this.render();
  }
  flash(text, ms = 2500) { this.popup = { text, until: performance.now() + ms }; this.render(); setTimeout(() => this.render(), ms + 50); }

  // ---------- drawing ----------
  render() {
    const c = this.cic;
    const now = new Date(), clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const playing = c.connected && c.title;
    const status = `<div class="st"><span class="src">${playing ? ICON.note + `<span>${esc(c.title)}</span>` : ''}</span><span class="clk">${clock}</span></div>`;
    const levels = this.stack.slice(-3), hidden = this.stack.length - levels.length;
    let panels = '';
    levels.forEach((L, i) => {
      const last = i === levels.length - 1;
      panels += `<div class="pn${last ? ' cur' : ''}" style="--i:${i + hidden};--n:${this.stack.length - 1}">` +
        `<div class="pt">${i > 0 || hidden ? '<span class="ar">&#9664;</span>' : ''}${esc(L.id === 'list' ? L.title : this.title(L.id))}</div>` +
        (last ? this.drawLevel(L) : '') + '</div>';
    });
    const split = this.split ? `<div class="split">${this.drawSplit()}</div>` : '';
    const opts = this.options ? `<div class="opt"><div class="pt">Options</div>${this.optionItems().map((it, i) =>
      `<div class="row${i === this.options.sel ? ' sel' : ''}${it.disabled ? ' dis' : ''}">${it.icon ? `<i class="ic">${ICON[it.icon]}</i>` : '<i class="ic"></i>'}<span class="tx">${esc(it.t)}</span>${it.val ? `<span class="val">${it.val}</span>` : ''}</div>`).join('')}</div>` : '';
    const pop = this.popup && performance.now() < this.popup.until ? `<div class="pop">${esc(this.popup.text)}</div>` : '';
    this.el.classList.toggle('split-on', this.split);
    this.el.innerHTML = `<div class="glow"></div>${status}<div class="stage">${panels}</div>${split}${opts}${pop}`;
    this.tick();
  }

  drawLevel(L) {
    const c = this.cic;
    if (L.id === 'list') return this.drawList(L.list);
    const items = this.items(L);
    if (L.id === 'ipod' && !c.connected) return '<div class="rows"><div class="row dis"><i class="ic"></i><span class="tx">iPod not available</span></div></div>';
    return '<div class="rows">' + items.map((it, i) => {
      const sel = i === L.sel ? ' sel' : '';
      if (it.now) return this.drawNow(sel);
      return `<div class="row${sel}${it.disabled ? ' dis' : ''}">${it.icon ? `<i class="ic">${ICON[it.icon]}</i>` : '<i class="ic"></i>'}` +
        `<span class="tx">${esc(it.t)}</span>${it.sub ? `<span class="val">${esc(it.sub)}</span>` : ''}${it.go || it.cat ? '<span class="more">&#9654;</span>' : ''}</div>`;
    }).join('') + '</div>';
  }

  drawNow(sel) {
    const c = this.cic, st = c.state === 0x01 ? 'play' : c.state === 0x02 ? 'pause' : 'stop';
    return `<div class="row now${sel}"><i class="ic big">${ICON[st]}</i><div class="nw"><div class="t1">${esc(c.title || '—')}</div>` +
      `<div class="t2">${esc([c.artist, c.album].filter(Boolean).join(' · '))}</div></div>` +
      `<div class="tm"><span class="pos" data-pos>0:00</span><span class="bar"><b data-bar></b></span><span>${fmt(c.dur)}</span></div>` +
      `<div class="flags">${c.shuffle ? `<i>${ICON.shuffle}</i>` : ''}${c.repeat ? `<i>${ICON.repeat}</i>` : ''}<span>${c.idx + 1}/${c.numTracks || '?'}</span>${c.fromCache ? '<span class="cache" title="Назву взято з кешу CIC за номером треку">cache</span>' : ''}</div></div>`;
  }

  drawList(list) {
    if (!list) return '';
    if (!list.count) return '<div class="rows"><div class="row dis"><i class="ic"></i><span class="tx">No entries</span></div></div>';
    const rows = 7, top = Math.max(0, Math.min(list.sel - 3, list.count - rows));
    let h = '<div class="rows">';
    for (let i = top; i < Math.min(list.count, top + rows); i++) {
      const v = list.items[i];
      const playing = list.cat === 5 && i === this.cic.idx;
      h += `<div class="row${i === list.sel ? ' sel' : ''}${v == null ? ' wait' : ''}"><i class="ic">${playing ? ICON.play : ''}</i><span class="tx">${v == null ? '…' : esc(v)}</span></div>`;
    }
    h += '</div>';
    if (list.count > rows) {
      const hgt = Math.max(8, rows / list.count * 100), pos = list.sel / Math.max(1, list.count - 1) * (100 - hgt);
      h += `<div class="scroll"><b style="height:${hgt}%;top:${pos}%"></b></div>`;
    }
    return h;
  }

  drawSplit() {
    const c = this.cic;
    if (!c.connected) return '<div class="sp-empty">Entertainment</div>';
    return `<div class="pt">${esc(c.ipodName || 'iPod')}</div><div class="cover">${ICON.note}</div>` +
      `<div class="s1">${esc(c.title || '—')}</div><div class="s2">${esc(c.artist || '')}</div><div class="s2">${esc(c.album || '')}</div>` +
      `<div class="s3"><span data-pos>0:00</span> / ${fmt(c.dur)}</div>`;
  }

  tick() {
    const c = this.cic, p = c.livePos();
    for (const e of this.el.querySelectorAll('[data-pos]')) e.textContent = fmt(p);
    for (const e of this.el.querySelectorAll('[data-bar]')) e.style.width = c.dur ? Math.min(100, p / c.dur * 100) + '%' : '0';
    const clk = this.el.querySelector('.clk');
    if (clk) { const d = new Date(); clk.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
  }
}
