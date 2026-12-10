// Page wiring: CIC screen, controls, protocol log, checks, scenarios, AUX level meter.
'use strict';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const T0 = performance.now();

// ---------------- log ----------------
const LOG_MAX = 3000;
const logEntries = [];
function addLog(e) {
  e.t = (performance.now() - T0) / 1000;
  logEntries.push(e);
  if (logEntries.length > LOG_MAX) logEntries.shift();
  if (!logVisible(e)) return;
  const box = $('log');
  box.appendChild(logRow(e));
  while (box.childElementCount > LOG_MAX) box.firstChild.remove();
  if ($('logFollow').checked) box.scrollTop = box.scrollHeight;
}
function logVisible(e) { return !($('logPos').checked && e.pos); }
function logRow(e) {
  const d = document.createElement('div');
  d.className = 'e ' + e.dir + (e.bad ? ' bad' : '');
  const arrow = e.dir === 'tx' ? '→' : e.dir === 'rx' ? '←' : '·';
  d.innerHTML = `<span class="tm">${e.t.toFixed(3)}</span><span class="a">${arrow}</span><span>${esc(e.text)}</span>` +
    ($('logHex').checked && e.hex ? `<span class="x">${e.hex}</span>` : '');
  return d;
}
function redrawLog() {
  const box = $('log');
  box.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const e of logEntries) if (logVisible(e)) frag.appendChild(logRow(e));
  box.appendChild(frag);
  box.scrollTop = box.scrollHeight;
}
function note(text) { addLog({ dir: 'note', text }); }

const hooks = {
  log(dir, bytes, info) {
    const hex = IAP.hex(bytes);
    if (info && info.bad) return addLog({ dir, bad: true, text: 'пошкоджений пакет (контрольна сума)', hex });
    if (info && info.name === 'sync') return addLog({ dir, text: 'sync FF', hex });
    if (info && info.lingo !== undefined) {
      const d = IAP.describe({ lingo: info.lingo, cmd: info.cmd, data: Array.from(info.data || []) }, dir === 'tx');
      const pos = info.lingo === 4 && info.cmd === 0x27 && info.data && info.data[0] === 0x04;
      return addLog({ dir, text: `${info.name}${d ? '  ' + d : ''}`, hex, pos });
    }
    addLog({ dir, text: 'байти', hex });
  },
  checks: () => scheduleChecks(),
  render: () => render(),
  note,
};

const cic = new Cic(hooks);
ui = new CicUi(cic, document.getElementById('cic'));
const links = { serial: new SerialLink(), usb: new UsbLink(), demo: new DemoLink() };

// ---------------- CIC screen ----------------
var ui;  // assigned right after the Cic is made, above
let lastConnected = false;
function render() {
  if (!ui) return;
  if (cic.connected && !lastConnected) ui.goSource();  // like selecting the iPod source once it answers
  if (!cic.connected && lastConnected && ui.stack.some(l => l.id === 'ipod' || l.id === 'list')) ui.popTo('ext');
  lastConnected = cic.connected;
  ui.render();
}
setInterval(() => ui && ui.tick(), 250);

// ---------------- checks ----------------
let chTimer = 0;
function scheduleChecks() { if (!chTimer) chTimer = setTimeout(() => { chTimer = 0; renderChecks(); }, 120); }
function renderChecks() {
  const list = Object.values(cic.checks);
  $('checks').innerHTML = list.length ? list.map(c => `<div class="c"><span class="dot ${c.status === 'idle' ? '' : c.status}"></span><span>${esc(c.label)}</span>` +
    `<span class="n">${c.n ? c.n + '×' : ''}</span>${c.detail ? `<span class="d">${esc(c.detail)}</span>` : ''}</div>`).join('')
    : '<div class="note">Ще нічого не перевірено. Підключіться або запустіть сценарій.</div>';
  const s = cic.stats, lat = s.lat.length ? s.lat.reduce((a, b) => a + b, 0) / s.lat.length : 0;
  $('stats').innerHTML = [
    [s.sent, 'надіслано'], [s.recv, 'отримано'], [s.timeouts, 'без відповіді'],
    [s.bad, 'пошкоджено'], [s.trackChanges, 'змін треку'], [lat ? lat.toFixed(0) + ' мс' : '—', 'середня відповідь'],
  ].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  const worst = list.some(c => c.status === 'fail') ? 'fail' : list.some(c => c.status === 'warn') ? 'warn' : '';
  $('linkDot').className = 'dot ' + (cic.connected ? (worst || 'ok') : '');
}
setInterval(renderChecks, 2000);

// ---------------- connection ----------------
let busy = false;
function setLinkUi() {
  const open = cic.link && cic.link.isOpen;
  $('connect').disabled = busy || open;
  $('disconnect').disabled = busy || !open;
  $('src').disabled = $('baud').disabled = open || busy;
  $('linkTxt').textContent = open ? `${cic.link.name} · ${cic.link.info()} · ${cic.link.baud} бод${cic.connected ? (cic.ext ? ' · Extended mode' : '') : ' · без відповіді'}` : 'не підключено';
  renderChecks();
}
async function connect() {
  const link = links[$('src').value];
  busy = true; setLinkUi();
  try {
    if (link instanceof SerialLink && !SerialLink.supported()) throw new Error('немає Web Serial');
    if (link instanceof UsbLink && !UsbLink.supported()) throw new Error('немає WebUSB');
    if (link.pick && !link.port) { await link.known(); if (!link.port) await link.pick(); }
    link.faults = $('sFaults').checked;
    cic.attach(link);
    const mode = $('baud').value;
    const ok = await cic.open(mode, mode === 'cic' ? 57600 : +mode);
    note(ok ? 'iPod відповів, CIC готова' : 'iPod не відповідає');
  } catch (e) {
    note('Не вдалося підключитися: ' + e.message);
  } finally { busy = false; setLinkUi(); render(); }
}
async function disconnect() {
  busy = true; setLinkUi();
  try { await cic.link.close(); } catch {}
  cic.connected = false; cic.screen = 'off';
  busy = false; setLinkUi(); render();
  note('Відключено');
}
$('connect').onclick = connect;
$('disconnect').onclick = disconnect;
$('src').onchange = () => { $('baud').disabled = false; };
$('choosePort') && ($('choosePort').onclick = () => links.serial.pick());
if (!SerialLink.supported()) { $('noSerial').style.display = 'block'; $('src').value = 'demo'; }
if (navigator.usb) navigator.usb.addEventListener('disconnect', e => {
  if (e.device !== links.usb.dev) return;
  links.usb.opened = false; links.usb.baud = 0; links.usb.dev = null;
  note('USB від’єднано'); cic.connected = false; cic.screen = 'off'; render(); setLinkUi();
});
if (navigator.serial) navigator.serial.addEventListener('disconnect', () => { note('USB від’єднано'); cic.connected = false; cic.screen = 'off'; render(); setLinkUi(); });

// ---------------- controls ----------------
const act = fn => async () => { try { await fn(); } catch (e) { note(e.message); } setLinkUi(); };
$('rotL').onclick = act(() => ui.rotate(-1));
$('rotR').onclick = act(() => ui.rotate(1));
$('knob').onclick = act(() => ui.press());
document.querySelector('.idrive').addEventListener('wheel', e => { e.preventDefault(); act(() => ui.rotate(e.deltaY > 0 ? 1 : -1))(); }, { passive: false });
for (const b of document.querySelectorAll('.idrive [data-k]')) b.onclick = act(() => {
  const k = b.dataset.k;
  if (k === 'menu') return ui.menu();
  if (k === 'back') return ui.back();
  if (k === 'option') return ui.option();
  if (k === 'tl') return ui.tilt(-1);
  if (k === 'tr') return ui.tilt(1);
  return ui.direct(k);
});

// steering wheel: short press = track, hold (> 600 ms) = seek until release
function holdButton(el, fwd) {
  let timer = 0, seeking = false, down = false;
  const start = () => {
    if (!cic.connected || down) return;
    down = true; seeking = false;
    timer = setTimeout(() => { seeking = true; cic.seekStart(fwd); }, 600);
  };
  const end = () => {
    if (!down) return;
    down = false; clearTimeout(timer);
    if (seeking) cic.seekStop(); else if (cic.connected) act(() => (fwd ? cic.next() : cic.prev()))();
  };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointerleave', end);
  return { start, end };
}
const wPrev = holdButton($('wPrev'), false), wNext = holdButton($('wNext'), true);
// Arrows work like the iDrive controller: up/down turn, right opens, left goes back.
let rotBusy = false;
const turn = d => { if (rotBusy) return; rotBusy = true; act(() => ui.rotate(d))().finally(() => { rotBusy = false; }); };
document.addEventListener('keydown', e => {
  if (e.target.matches('input, textarea') || (e.target.matches('select') && !['Escape'].includes(e.key))) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  if (k === 'ArrowUp') turn(-1);
  else if (k === 'ArrowDown') turn(1);
  else if (k === 'PageUp') turn(-5);
  else if (k === 'PageDown') turn(5);
  else if (k === 'Home') act(() => ui.jump('home'))();
  else if (k === 'End') act(() => ui.jump('end'))();
  else if (k === 'ArrowRight') { if (!e.repeat) act(() => ui.forward())(); }
  else if (k === 'Enter') { if (!e.repeat) act(() => ui.press())(); }
  else if (k === 'ArrowLeft' || k === 'Escape' || k === 'Backspace') { if (!e.repeat) ui.back(); }
  else if ('mMьЬ'.includes(k)) ui.menu();
  else if ('oOщЩ'.includes(k)) ui.option();
  else if ('cCсС'.includes(k)) ui.direct('cd');
  else if ('sSіІ'.includes(k)) { ui.split = !ui.split; ui.render(); }
  else if (k === ' ') { if (cic.connected && !e.repeat) act(() => cic.toggle())(); }
  else if (k === '[' || k === 'х') { if (!e.repeat) wPrev.start(); }
  else if (k === ']' || k === 'ї') { if (!e.repeat) wNext.start(); }
  else return;
  e.preventDefault();
  if (document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
});
// after picking a value in a dropdown or clicking a button, give the keys back to the screen
for (const el of document.querySelectorAll('header select')) el.addEventListener('change', () => el.blur());
document.addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.closest('.tab')) b.blur(); });
document.addEventListener('keyup', e => {
  if (e.key === '[' || e.key === 'х') wPrev.end();
  if (e.key === ']' || e.key === 'ї') wNext.end();
});

// ---------------- tabs, log tools, settings ----------------
$('tabs').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  for (const x of $('tabs').children) x.classList.toggle('on', x === b);
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.id === 't-' + b.dataset.t);
  if (b.dataset.t === 'log') $('log').scrollTop = $('log').scrollHeight;
};
$('logClear').onclick = () => { logEntries.length = 0; redrawLog(); };
$('logPos').onchange = $('logHex').onchange = redrawLog;
$('logSave').onclick = () => {
  const txt = logEntries.map(e => `${e.t.toFixed(3)} ${e.dir === 'tx' ? '->' : e.dir === 'rx' ? '<-' : '..'} ${e.text}${e.hex ? '  [' + e.hex + ']' : ''}`).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt + '\n'], { type: 'text/plain' }));
  a.download = `cic-log-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.txt`;
  a.click();
};
$('chReset').onclick = () => { cic.resetChecks(); Object.assign(cic.stats, { sent: 0, recv: 0, lat: [], timeouts: 0, bad: 0, trackChanges: 0 }); renderChecks(); };

const SETTINGS_KEY = 'cic-emulator-settings';
function readSettings() {
  cic.cfg.timeout = +$('sTimeout').value || 1000;
  cic.cfg.cache = $('sCache').checked;
  cic.cfg.verifyCache = $('sVerify').checked;
  cic.cfg.nextMode = $('sNext').value;
  cic.cfg.prevMode = $('sPrev').value;
  cic.cfg.maxLine = +$('sLine').value || 40;
  links.demo.faults = $('sFaults').checked;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...cic.cfg, faults: links.demo.faults, src: $('src').value, baud: $('baud').value }));
}
try {
  const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  if (s.timeout) $('sTimeout').value = s.timeout;
  if (s.cache !== undefined) $('sCache').checked = s.cache;
  if (s.verifyCache !== undefined) $('sVerify').checked = s.verifyCache;
  if (s.nextMode) $('sNext').value = s.nextMode;
  if (s.prevMode) $('sPrev').value = s.prevMode;
  if (s.maxLine) $('sLine').value = s.maxLine;
  if (s.faults !== undefined) $('sFaults').checked = s.faults;
  if (s.src && (s.src === 'usb' ? UsbLink.supported() : SerialLink.supported())) $('src').value = s.src;
  if (s.baud) $('baud').value = s.baud;
} catch {}
for (const id of ['sTimeout', 'sCache', 'sVerify', 'sNext', 'sPrev', 'sLine', 'sFaults', 'src', 'baud']) $(id).addEventListener('change', readSettings);
readSettings();

// ---------------- scenarios ----------------
let stopFlag = false;
const need = (cond, msg) => { if (!cond) throw new Error(msg); };
const SCEN = [
  {
    id: 'cold', name: 'Холодний старт', d: 'Відкриття порту й ідентифікація як записано з E70, назва треку на екрані.',
    run: async () => {
      if (cic.link.isOpen) await cic.link.close();
      const ok = await cic.open($('baud').value, $('baud').value === 'cic' ? 57600 : +$('baud').value);
      need(ok, 'iPod не відповів на IdentifyDeviceLingoes');
      need(cic.ext, 'не увімкнувся розширений режим');
      need(cic.title, 'порожня назва треку');
      return `${cic.ipodName || 'iPod'} · «${cic.title}»`;
    },
  },
  {
    id: 'quiet', name: 'Тиша 10 с', d: 'CIC проіндексувала треки й мовчить; потім пристрій мусить відповідати як раніше.',
    run: async () => {
      const t0 = cic.stats.timeouts;
      for (let i = 0; i < 10 && !stopFlag; i++) await sleep(1000);
      const a = await cic.request(4, 0x1C), b = await cic.request(4, 0x1E);
      need(a && b && cic.stats.timeouts === t0, 'після тиші немає відповіді');
      return 'відповідає';
    },
  },
  {
    id: 'next', name: '10× наступний трек', d: 'Кермо «вперед» кожні 2 с: щоразу новий номер треку й нова назва.',
    run: async () => {
      const seen = [], t0 = cic.stats.timeouts;
      for (let i = 0; i < 10 && !stopFlag; i++) {
        const before = cic.idx;
        await cic.next();
        await sleep(500);
        need(cic.idx !== before, `крок ${i + 1}: номер треку не змінився (#${before})`);
        seen.push(cic.idx);
      }
      need(cic.stats.timeouts === t0, 'були запити без відповіді');
      return 'номери: ' + seen.join(', ');
    },
  },
  {
    id: 'prev', name: '3× попередній трек', d: 'Кермо «назад».',
    run: async () => {
      const t0 = cic.stats.timeouts;
      for (let i = 0; i < 3 && !stopFlag; i++) { await cic.prev(); await sleep(500); }
      need(cic.stats.timeouts === t0, 'були запити без відповіді');
      return `зараз #${cic.idx} «${cic.title}»`;
    },
  },
  {
    id: 'seek', name: 'Перемотування', d: 'Утримання «вперед» 3 с, потім відпускання.',
    run: async () => {
      const p0 = cic.livePos();
      need(await cic.seekStart(true), 'немає ACK на SEEK_FF');
      await sleep(3000);
      need(await cic.seekStop(), 'немає ACK на STOP_SEEK');
      await sleep(800);
      return `позиція ${fmt(p0)} → ${fmt(cic.livePos())}`;
    },
  },
  {
    id: 'pause', name: 'Пауза й відтворення', d: 'PlayControl TOGGLE двічі.',
    run: async () => {
      need(await cic.request(4, 0x29, [0x01]), 'немає ACK');
      await sleep(1500);
      const a = await cic.request(4, 0x1C);
      need(await cic.request(4, 0x29, [0x01]), 'немає ACK');
      await sleep(1500);
      const b = await cic.request(4, 0x1C);
      need(a && b, 'немає стану');
      return `${IAP.STATE[a.data[8]]} → ${IAP.STATE[b.data[8]]}`;
    },
  },
  {
    id: 'menu', name: 'Меню iPod → Плейлисти', d: 'Список плейлистів, назви в UTF-8.',
    run: async () => {
      await cic.openList(1, 'Плейлисти');
      const L = cic.list;
      need(L && L.count > 0, 'плейлистів немає');
      await sleep(300);
      const names = L.items.filter(x => x != null);
      cic.list = null;
      need(names.length === Math.min(8, L.count), 'не всі записи прийшли');
      return names.join(' · ');
    },
  },
  {
    id: 'sleep', name: 'Сон і пробудження', d: 'Порт закривається на 5 с (CIC заснула), потім відкриття знову.',
    run: async () => {
      await cic.link.close();
      cic.connected = false; cic.screen = 'off'; render();
      await sleep(5000);
      const ok = await cic.open($('baud').value, $('baud').value === 'cic' ? 57600 : +$('baud').value);
      need(ok && cic.ext, 'після пробудження iPod не відповів');
      return `«${cic.title}»`;
    },
  },
];
function renderScen() {
  $('scen').innerHTML = SCEN.map(s => `<div class="sc" id="sc-${s.id}"><b>${esc(s.name)}</b><button data-id="${s.id}">Запустити</button>` +
    `<span class="d">${esc(s.d)}</span><span class="res" id="scr-${s.id}"></span></div>`).join('');
}
renderScen();
function scResult(id, status, text) { $('scr-' + id).innerHTML = `<span class="dot ${status}"></span><span>${esc(text)}</span>`; }
async function runScen(list) {
  const isOpen = cic.link && cic.link.isOpen;
  if (!isOpen) { await connect(); if (!cic.connected) return; }
  stopFlag = false;
  $('scAll').disabled = true; $('scStop').disabled = false;
  for (const b of $('scen').querySelectorAll('button')) b.disabled = true;
  let pass = 0;
  for (const s of list) {
    if (stopFlag) break;
    scResult(s.id, '', 'виконується…');
    note(`Сценарій: ${s.name}`);
    try { const r = await s.run(); scResult(s.id, 'ok', r || 'пройдено'); pass++; }
    catch (e) { scResult(s.id, 'fail', e.message); note(`Сценарій «${s.name}»: ${e.message}`); }
    setLinkUi();
  }
  note(`Сценарії: пройдено ${pass} з ${list.length}`);
  $('scAll').disabled = false; $('scStop').disabled = true;
  for (const b of $('scen').querySelectorAll('button')) b.disabled = false;
}
$('scen').onclick = e => { const b = e.target.closest('button'); if (b) runScen(SCEN.filter(s => s.id === b.dataset.id)); };
$('scAll').onclick = () => runScen(SCEN);
$('scStop').onclick = () => { stopFlag = true; };

// ---------------- AUX level meter ----------------
let audio = null;
async function listInputs() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    const sel = $('aIn'), cur = sel.value;
    sel.innerHTML = '<option value="">Вхід за замовчуванням</option>' + devs.map(d => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Вхід ' + d.deviceId.slice(0, 6))}</option>`).join('');
    sel.value = cur;
  } catch {}
}
listInputs();
async function startAudio() {
  if (audio) { audio.stream.getTracks().forEach(t => t.stop()); audio.ctx.close(); audio = null; $('aStart').textContent = 'Слухати'; return; }
  try {
    const id = $('aIn').value;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } });
    const ctx = new AudioContext(), src = ctx.createMediaStreamSource(stream), split = ctx.createChannelSplitter(2);
    const an = [ctx.createAnalyser(), ctx.createAnalyser()];
    an.forEach(a => { a.fftSize = 2048; });
    src.connect(split); split.connect(an[0], 0); split.connect(an[1], 1);
    const mon = ctx.createGain(); mon.gain.value = $('aMon').checked ? 1 : 0; src.connect(mon); mon.connect(ctx.destination);
    audio = { stream, ctx, an, mon, buf: new Float32Array(2048), clipAt: [0, 0] };
    $('aStart').textContent = 'Зупинити';
    listInputs();
    meter();
  } catch (e) { note('Звук: ' + e.message); }
}
function meter() {
  if (!audio) { ['L', 'R'].forEach(c => { $('m' + c).style.width = 0; $('v' + c).textContent = '—'; }); return; }
  audio.an.forEach((a, i) => {
    a.getFloatTimeDomainData(audio.buf);
    let peak = 0;
    for (const v of audio.buf) peak = Math.max(peak, Math.abs(v));
    const db = peak > 0 ? 20 * Math.log10(peak) : -100;
    if (peak >= 0.999) audio.clipAt[i] = performance.now();
    const c = i ? 'R' : 'L';
    $('m' + c).style.width = Math.max(0, Math.min(100, (db + 60) / 60 * 100)) + '%';
    $('v' + c).textContent = performance.now() - audio.clipAt[i] < 1500 ? 'КЛІП' : db > -99 ? db.toFixed(1) + ' дБ' : '—';
  });
  requestAnimationFrame(meter);
}
$('aStart').onclick = startAudio;
$('aMon').onchange = () => { if (audio) audio.mon.gain.value = $('aMon').checked ? 1 : 0; };

render();
setLinkUi();
note('Готово. Виберіть «Пристрій по USB» або «Демо» і натисніть «Підключити».');
