/* Smart-Regal – Web-App
   Ansichten: Suchen · Regal (mit Ordnen, Inventur → inventur.js, Stückliste und Nachbestellen → listen.js) · Neu · Deko (deko.js) · Einstellungen
   Alle Daten kommen vom eigenen Server (/api/...). */

// ======================================================= Grundlagen
let S = {};          // Einstellungen
let P = [];          // Teile
let L = [];          // Einkaufsliste
let M = null;        // Regal-Modell (Fächer, Magazine)

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const el = (t, a = {}, h = '') => { const e = document.createElement(t); Object.assign(e, a); if (h) e.innerHTML = h; return e; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(t._h); t._h = setTimeout(() => t.className = 'toast', 2600);
}
async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.login) { location.reload(); throw new Error(j.error); }
  if (!r.ok) throw new Error(j.error || `Fehler ${r.status}`);
  return j;
}
async function load() {
  const st = await api('/api/state');
  S = st.settings; P = st.parts; L = st.shopping || [];
  $('#ver').textContent = `Smart-Regal ${st.version}`;
  buildModel();
}

// ======================================================= Kategorien & Werte
const catById = id => CATS.find(c => c.id === id);
const catOf = p => { const c = CATS.find(c => c.l === p.category || c.id === p.category); return c ? c.id : (p.category || 'sonstiges'); };
const catLabel = id => (catById(id) || { l: id }).l;
const catIcon = id => (catById(id) || { i: '📦' }).i;
function catColor(id) { const i = CATS.findIndex(c => c.id === id); return `hsl(${i < 0 ? 200 : (i * 47 + 280) % 360} 45% 42%)`; }

const MULT = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3, '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };
function valueOf(name) {
  // „10 kΩ“ → „10kΩ“, damit die Einheit nicht verloren geht
  const s = String(name).replace(/(\d)\s+(?=(?:[pnuµμmkKMG]?(?:Ω|Ω|[Oo]hm|F|H|A|V|W|Hz)|[kKM])(?:\s|$))/g, '$1');
  for (let t of s.split(/\s+/)) {
    if (/^0\d{3}$/.test(t)) continue;                            // Bauform (0603, 0805 …), kein Wert
    t = t.replace(/,/g, '.').replace(/Ω|Ω|ohm/gi, '');
    t = t.replace(/^(\d+)([kKMRrunpµμ])(\d+)$/, '$1.$3$2').replace(/^(\d+(?:\.\d+)?)[Rr]$/, '$1');
    const m = t.match(/^(\d+(?:\.\d+)?)([pnuµμmkKMG]?)(F|Hz|H|A|W|V)?$/);
    if (m) return +(parseFloat(m[1]) * MULT[m[2] || '']).toPrecision(9);   // 0,1µ = 100n
  }
  return Infinity;
}
// Nur hier zählt der elektrische Wert. Sonst (z. B. „M3 8 mm“) wird nach Name mit Zahlen sortiert.
const VALCATS = new Set(['widerstand', 'kondensator', 'elko', 'poti', 'spule', 'sicherung']);
function sortValue(p) {
  if (!VALCATS.has(catOf(p))) return Infinity;
  const v = valueOf(p.name);
  return isFinite(v) ? v : valueOf((p.fields || {}).wert || '');
}
const coll = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
function sortParts(list) {
  const order = id => { const i = CATS.findIndex(c => c.id === id); return i < 0 ? 99 : i; };
  return list.slice().sort((a, b) => {
    const ca = catOf(a), cb = catOf(b);
    if (ca !== cb) return order(ca) - order(cb);
    const va = sortValue(a), vb = sortValue(b);
    if (va !== vb && (isFinite(va) || isFinite(vb))) return va - vb;
    return coll.compare(a.name, b.name);
  });
}

// Normalisierung für Suche & Duplikate: 4k7 = 4.7k = 4,7kΩ, 100nF = 100n
const CATWORDS = new Set(CATS.flatMap(c => c.l.toLowerCase().split(/[\s\/]+/)));
function normTok(t) {
  t = t.toLowerCase().replace(/,/g, '.').replace(/µ/g, 'u').replace(/ω|ohm/g, '');
  t = t.replace(/^(\d+)([kmrunp])(\d+)$/, '$1.$3$2');
  t = t.replace(/^(\d+(?:\.\d+)?)r$/, '$1');
  t = t.replace(/^(\d+(?:\.\d+)?[pnum])f$/, '$1');
  return t;
}
const splitToks = s => String(s).replace(/(\d)\s+(mm|v|a|k|m|µ|u|n|p)\b/gi, '$1$2').split(/[\s,;\/()]+/).map(normTok).filter(Boolean);
const nameToks = n => splitToks(n).filter(t => !CATWORDS.has(t));
function sameSet(a, b) { if (a.length !== b.length) return false; const s = new Set(a); return b.every(x => s.has(x)); }

// ======================================================= Regal-Modell
function buildModel() {
  const R = +S.rows, C = +S.cols, mw = Math.max(1, +S.mag_w), mh = Math.max(1, +S.mag_h);
  const blocked = new Set((S.blocked || []).map(x => x[0] + ',' + x[1]));
  const cells = [], mags = [], map = {}, byRC = {};
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const br = Math.floor(r / mh), bc = Math.floor(c / mw), key = br + ':' + bc;
    if (!map[key]) { map[key] = { br, bc, cells: [] }; mags.push(map[key]); }
    const er = r - br * mh, ec = c - bc * mw;
    const cell = { r, c, er, ec, mag: map[key], part: null, blocked: blocked.has(r + ',' + c) || (S.skip_bottom && er === mh - 1) };
    map[key].cells.push(cell); cells.push(cell); byRC[r + ',' + c] = cell;
  }
  mags.sort((a, b) => b.br - a.br || a.bc - b.bc);               // unten zuerst, dann links → rechts
  mags.forEach((m, i) => { m.idx = i + 1; m.order = fillOrder(m); });
  P.forEach(p => (p.cells || []).forEach(([r, c]) => { const x = byRC[r + ',' + c]; if (x) x.part = p; }));
  mags.forEach(m => {
    const cnt = {}; m.cells.forEach(x => { if (x.part) { const k = catOf(x.part); cnt[k] = (cnt[k] || 0) + 1; } });
    m.owner = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || null;
    m.free = m.order.filter(x => !x.part);
  });
  M = { cells, mags, byRC };
}
function fillOrder(m) {
  const a = m.cells.filter(x => !x.blocked);
  if (S.fill_dir === 'row-bottom') return a.sort((x, y) => y.er - x.er || x.ec - y.ec);
  if (S.fill_dir === 'col') return a.sort((x, y) => x.ec - y.ec || x.er - y.er);
  return a.sort((x, y) => x.er - y.er || x.ec - y.ec);
}
const cellOf = p => p && p.cells && p.cells[0] ? M.byRC[p.cells[0][0] + ',' + p.cells[0][1]] : null;
const whereTxt = x => x ? `Magazin ${x.mag.idx} · Reihe ${x.er + 1} · Spalte ${x.ec + 1}` : 'kein Fach';
const whereHtml = x => x ? `Magazin <b>${x.mag.idx}</b> · Reihe <b>${x.er + 1}</b> · Spalte <b>${x.ec + 1}</b>` : '<span class="mut">kein Fach</span>';
const rc = x => x.r + ',' + x.c;

// opts: {hl:{'r,c':'hl'|'src'|'run'}, onTap, only:mag}
function drawMatrix(box, opts = {}) {
  box.innerHTML = '';
  const mw = +S.mag_w, mh = +S.mag_h, hl = opts.hl || {}, R = +S.rows, C = +S.cols;
  const g = el('div', { className: 'mx' + (opts.only ? ' small' : '') });
  let list = M.cells;
  if (opts.only) {
    list = opts.only.cells;
    g.style.gridTemplateColumns = `repeat(${mw},1fr)`;
  } else {
    // Lücken zwischen den Magazinen als eigene schmale Spuren
    const tc = [], tr = [];
    for (let c = 0; c < C; c++) { tc.push('1fr'); if ((c + 1) % mw === 0 && c + 1 < C) tc.push('5px'); }
    for (let r = 0; r < R; r++) { tr.push('auto'); if ((r + 1) % mh === 0 && r + 1 < R) tr.push('5px'); }
    g.style.gridTemplateColumns = tc.join(' '); g.style.gridTemplateRows = tr.join(' ');
  }
  list.forEach(x => {
    const i = el('i');
    let cls = x.part ? 'used' : x.blocked ? 'blk' : '';   // große Fächer sind gesperrt, können aber belegt sein
    if (hl[rc(x)]) cls += ' ' + hl[rc(x)];
    if (opts.only) { i.style.gridColumn = x.ec + 1; i.style.gridRow = x.er + 1; }
    else {
      i.style.gridColumn = x.c + Math.floor(x.c / mw) + 1; i.style.gridRow = x.r + Math.floor(x.r / mh) + 1;
      if (x.er === 0 && x.ec === 0) i.textContent = x.mag.idx;
    }
    i.className = cls;
    if (x.part) i.style.setProperty('--cc', catColor(catOf(x.part)));
    if (opts.onTap) i.onclick = () => opts.onTap(x);
    g.appendChild(i);
  });
  box.appendChild(g);
}

// ======================================================= LEDs
let ledTimer = null;
function locate(cells, delay = 200, extra = {}) {
  clearTimeout(ledTimer);
  const list = cells.filter(Boolean).map(x => Array.isArray(x) ? x : [x.r, x.c]);
  ledTimer = setTimeout(() => api('/api/locate', 'POST', Object.assign({ cells: list }, extra)).catch(e => toast(e.message, true)), delay);
}
$('#b-restore').onclick = () => { addLit = null; api('/api/leds/restore', 'POST').then(() => toast('Wieder wie vorher')).catch(e => toast(e.message, true)); };

// ======================================================= Navigation
let view = 'search';
function show(v) {
  if (view === 'order') leaveOrder();
  if (view === 'inv') leaveInv();
  if (view === 'bom' && v !== 'bom') ledsOff();
  if (view === 'pics') ledsOff();
  if (view === 'game') stopGame();
  if (view === 'add' && v !== 'add') { if (addLit) ledsOff(); addLit = null; keepAwake(false); }
  if (view === 'shelf') { if (fillLit) ledsOff(); fillLit = false; shelfMode = 'cat'; catLit = null; }
  view = v;
  $$('nav.bottom button').forEach(b => b.classList.toggle('on', b.dataset.view === (['order', 'inv', 'bom', 'shop', 'gaps', 'pics', 'ideas'].includes(v) ? 'shelf' : v === 'game' ? 'deko' : v)));
  ['search', 'shelf', 'order', 'inv', 'bom', 'shop', 'gaps', 'pics', 'ideas', 'add', 'deko', 'game', 'settings'].forEach(x => $('#v-' + x).classList.toggle('hidden', x !== v));
  stopRun(false);
  voiceIds = null;
  if (v === 'search') renderSearch();
  if (v === 'shelf') renderShelf();
  if (v === 'order') startOrder();
  if (v === 'inv') startInv();
  if (v === 'add') { renderAddCats(); renderFields(); refreshAdd(); keepAwake(true); }
  addBar();
  if (v === 'bom') renderBom();
  if (v === 'shop') renderShop();
  if (v === 'gaps') renderGaps();
  if (v === 'pics') startPics();
  if (v === 'ideas') renderIdeas();
  if (v === 'deko') renderDeko();
  if (v === 'game') renderGame();
  if (v === 'settings') renderSettings();
  window.scrollTo({ top: 0 });
}
$$('nav.bottom button').forEach(b => b.onclick = () => show(b.dataset.view));
$$('[data-go]').forEach(b => b.onclick = () => show(b.dataset.go));
$$('[data-close]').forEach(b => b.onclick = () => $('#' + b.dataset.close).classList.add('hidden'));
$$('.overlay').forEach(o => o.addEventListener('click', e => { if (e.target === o) o.classList.add('hidden'); }));

// ======================================================= SUCHEN
let catFilter = null, voiceIds = null;      // voiceIds = Treffer der letzten Sprachsuche
const isLow = p => p.qty === 0 || (p.min_qty != null && p.qty != null && p.qty <= p.min_qty);
function matches(p, qt) {
  if (!qt.length) return true;
  const hay = splitToks([p.name, p.category, Object.values(p.fields || {}).join(' '), p.notes].join(' '));
  const joined = hay.join(' ');
  return qt.every(q => hay.some(h => h.startsWith(q)) || joined.includes(q));
}
function renderSearch() {
  const q = $('#q').value.trim();
  const qt = splitToks(q);
  // Kategorie-Filter
  const present = [...new Set(P.map(catOf))];
  const cf = $('#catfilter'); cf.innerHTML = '';
  CATS.filter(c => present.includes(c.id)).forEach(c => {
    const b = el('button', { className: 'chip' + (catFilter === c.id ? ' on' : '') }, `${c.i} ${c.l}`);
    b.onclick = () => { catFilter = catFilter === c.id ? null : c.id; renderSearch(); };
    cf.appendChild(b);
  });
  const res = $('#results'); res.innerHTML = '';
  const filtered = !q && !catFilter && !voiceIds;
  let list = sortParts(P.filter(p => (!catFilter || catOf(p) === catFilter) && (voiceIds ? voiceIds.includes(p.id) : matches(p, qt))));
  if (filtered) list = P.slice().sort((a, b) => b.updated - a.updated).slice(0, 8);
  $('#lightall').classList.toggle('hidden', filtered || list.length < 2);
  $('#b-lightall').textContent = `💡 Alle ${list.length} Treffer leuchten`;
  $('#b-lightall').onclick = () => { locate(list.map(cellOf)); toast(`${list.length} Fächer leuchten`); };
  if (filtered && list.length) res.appendChild(el('p', { className: 'lbl' }, 'Zuletzt bearbeitet'));
  if (!list.length) res.appendChild(el('div', { className: 'empty' }, P.length ? 'Nichts gefunden.' : 'Noch leer. Leg unter <b>＋ Neu</b> los oder importiere aus Spotlight (Einstellungen).'));
  list.slice(0, 80).forEach(p => res.appendChild(resultRow(p)));
  // Statistik
  const st = $('#stats'); st.innerHTML = '';
  if (filtered) {
    const free = M.cells.filter(x => !x.blocked && !x.part).length;
    const low = P.filter(isLow).length;
    [['Teile', P.length], ['freie Fächer', free], ['knapp', low]].forEach(([l, v]) => st.appendChild(el('div', { className: 'stat' }, `<b>${v}</b><span class="mut">${l}</span>`)));
    st.lastChild.onclick = () => show('shop');
  }
}
function resultRow(p) {
  const x = cellOf(p);
  const b = el('button', { className: 'res' });
  const th = el('div', { className: 'thumb' + (p.image ? '' : ' none') });
  if (p.image) th.style.backgroundImage = `url("${p.image}")`; else th.textContent = catIcon(catOf(p));
  const low = isLow(p);
  b.append(th, el('div', { className: 't' }, `<div class="n">${esc(p.name)}</div><div class="s">${x ? whereTxt(x) : 'kein Fach'}</div>`),
    el('span', { className: 'badge' + (low ? ' low' : '') }, p.qty == null ? '–' : p.qty));
  b.onclick = () => openDetail(p);
  return b;
}
let searchT = null;
$('#q').oninput = () => { voiceIds = null; clearTimeout(searchT); searchT = setTimeout(renderSearch, 120); };
$('#q').onkeydown = e => {
  if (e.key === 'Enter') {
    const qt = splitToks($('#q').value);
    const list = P.filter(p => matches(p, qt));
    if (list.length === 1) openDetail(list[0]); else if (list.length) locate(list.map(cellOf));
    $('#q').blur();
  }
};

// ======================================================= DETAIL
function openDetail(p, light = true) {
  const x = cellOf(p);
  if (light && x) locate([x]);
  const sh = $('#detailsheet'); sh.innerHTML = '';
  const cat = catOf(p);
  sh.append(el('div', { className: 'sheethead' }, `<span class="chip">${catIcon(cat)} ${esc(catLabel(cat))}</span>`));
  sh.firstChild.append(Object.assign(el('button', { className: 'iconbtn' }, '✕'), { onclick: closeDetail }));
  if (p.image) { const h = el('div', { className: 'hero' }); h.style.backgroundImage = `url("${p.image}")`; sh.append(h); }
  sh.append(el('p', { className: 'dname' }, esc(p.name)), el('div', { className: 'slot' }, whereHtml(x)));
  if (x) {
    // Antippen springt direkt zum Teil im Nachbarfach
    const box = el('div', { className: 'detailmx' });
    drawMatrix(box, { only: x.mag, hl: { [rc(x)]: 'hl' }, onTap: y => {
      if (y === x) return locate([x], 0);
      if (y.part) { openDetail(y.part); $('#detailsheet').scrollTop = 0; } else { locate([y]); toast((y.blocked ? 'Gesperrt · ' : 'Frei · ') + whereTxt(y)); }
    } });
    sh.append(box, el('p', { className: 'mut center', style: 'margin:4px 0 0;font-size:13px' }, 'Fach antippen → zum Teil daneben springen'));
  }
  // Menge
  const qb = el('div', { className: 'qtybox' });
  const minus = el('button', {}, '−'), plus = el('button', {}, '＋');
  const qi = el('input', { type: 'number', inputmode: 'numeric', value: p.qty ?? '', placeholder: 'Menge' });
  const setQ = async body => { try { const r = await api(`/api/parts/${p.id}/qty`, 'POST', body); p.qty = r.qty; qi.value = r.qty ?? ''; renderSearch(); } catch (e) { toast(e.message, true); } };
  const step = d => p.qty == null ? (toast('Noch nicht gezählt – erst Menge eintippen'), qi.focus()) : setQ({ delta: d });
  minus.onclick = () => step(-1); plus.onclick = () => step(1);
  qi.onchange = () => setQ({ set: qi.value });
  qb.append(minus, qi, plus); sh.append(qb);
  if (p.notes) sh.append(el('p', { className: 'mut' }, esc(p.notes)));
  const g = el('div', { className: 'grid2' });
  const bL = el('button', { className: 'btn acc' }, '💡 Leuchten'); bL.onclick = () => locate([x], 0);
  const bS = el('button', { className: 'btn' }, '🛒 Nachkaufen'); bS.disabled = !(p.links || []).length;
  bS.onclick = () => window.open(p.links[0], '_blank');
  const bE = el('button', { className: 'btn' }, '✏️ Bearbeiten'); bE.onclick = () => openEdit(p);
  const bM = el('button', { className: 'btn' }, '📍 Umlagern');
  bM.onclick = () => openPicker('Neues Fach für ' + p.name, async c => {
    try { const r = await api(`/api/parts/${p.id}`, 'PUT', { cells: [[c.r, c.c]] }); Object.assign(p, r); buildModel(); toast('Umgelagert'); openDetail(p); } catch (e) { toast(e.message, true); }
  });
  const bN = el('button', { className: 'btn' }, L.some(i => i.part_id === p.id) ? '✔ Auf der Einkaufsliste' : '📝 Auf die Einkaufsliste');
  bN.style.gridColumn = '1 / -1';
  bN.onclick = async () => { try { if (!L.some(i => i.part_id === p.id)) L = await api('/api/shopping', 'POST', { items: [{ part_id: p.id }] }); bN.textContent = '✔ Auf der Einkaufsliste'; } catch (e) { toast(e.message, true); } };
  g.append(bL, bS, bE, bM, bN); sh.append(g);
  $('#detail').classList.remove('hidden');
}
function closeDetail() { $('#detail').classList.add('hidden'); if (view === 'gaps') renderGaps(); if (view === 'shelf') renderShelf(); }

function openEdit(p) {
  const sh = $('#detailsheet'); sh.innerHTML = '';
  sh.append(el('div', { className: 'sheethead' }, '<b>Bearbeiten</b>'));
  const f = (label, input) => { const d = el('div', { className: 'field' }); d.append(el('p', { className: 'lbl' }, label), input); sh.append(d); return input; };
  const iN = f('Name', el('input', { value: p.name }));
  const iC = f('Kategorie', el('select'));
  CATS.forEach(c => iC.append(el('option', { value: c.l, selected: c.l === p.category }, `${c.i} ${c.l}`)));
  if (!CATS.some(c => c.l === p.category) && p.category) iC.append(el('option', { value: p.category, selected: true }, p.category));
  const row = el('div', { className: 'row' });
  const iQ = el('input', { type: 'number', value: p.qty ?? '', placeholder: 'Menge' });
  const iMin = el('input', { type: 'number', value: p.min_qty ?? '', placeholder: 'Mindestbestand' });
  row.append(iQ, iMin); sh.append(el('p', { className: 'lbl' }, 'Menge · Mindestbestand'), row);
  const iL = f('Shop-Links (einer pro Zeile)', el('textarea', { rows: 2, value: (p.links || []).join('\n') }));
  const iNo = f('Notiz', el('textarea', { rows: 2, value: p.notes || '' }));
  const iImg = el('input', { type: 'file', accept: 'image/*', className: 'hidden' });
  const lab = el('label', { className: 'btn' }, '📷 Bild ersetzen'); lab.append(iImg);
  sh.append(lab);
  let newImg = null;
  iImg.onchange = async () => { newImg = await shrink(iImg.files[0], 900); lab.firstChild.textContent = '✔ Neues Bild gewählt'; };
  const g = el('div', { className: 'grid2' });
  const bSave = el('button', { className: 'btn ok' }, '✔ Speichern');
  const bDel = el('button', { className: 'btn bad' }, '🗑 Löschen');
  bSave.onclick = async () => {
    try {
      const body = { name: iN.value.trim(), category: iC.value, qty: iQ.value, min_qty: iMin.value, links: iL.value.split('\n').map(s => s.trim()).filter(Boolean), notes: iNo.value };
      if (newImg) body.image = await uploadBlob(newImg);
      const r = await api(`/api/parts/${p.id}`, 'PUT', body); Object.assign(p, r); buildModel(); toast('Gespeichert'); openDetail(p, false); renderSearch();
    } catch (e) { toast(e.message, true); }
  };
  let armed = false;
  bDel.onclick = async () => {
    if (!armed) { armed = true; bDel.textContent = 'Wirklich löschen?'; return; }
    try { await api(`/api/parts/${p.id}`, 'DELETE'); P = P.filter(x => x !== p); buildModel(); closeDetail(); renderSearch(); toast('Gelöscht'); } catch (e) { toast(e.message, true); }
  };
  g.append(bSave, bDel); sh.append(g);
  const back = el('button', { className: 'btn', style: 'margin-top:8px' }, 'Zurück'); back.onclick = () => openDetail(p, false); sh.append(back);
}

// ======================================================= FACH-AUSWAHL
let pkSel = null, pkCb = null;
function openPicker(title, cb) {
  pkSel = null; pkCb = cb; $('#pktitle').textContent = title; $('#pkinfo').textContent = 'Tipp ein freies Fach an – es leuchtet zur Kontrolle.';
  $('#b-pkok').classList.add('hidden'); $('#picker').classList.remove('hidden'); drawPicker();
}
function drawPicker() {
  drawMatrix($('#pkgrid'), {
    hl: pkSel ? { [rc(pkSel)]: 'hl' } : {}, onTap: x => {
      if (x.blocked) return toast('Fach ist gesperrt');
      if (x.part) { $('#pkinfo').innerHTML = `Belegt: <b>${esc(x.part.name)}</b> · ${whereTxt(x)}`; locate([x]); return; }
      pkSel = x; $('#pkinfo').textContent = 'Frei: ' + whereTxt(x); $('#b-pkok').classList.remove('hidden'); locate([x]); drawPicker();
    }
  });
}
$('#b-pkok').onclick = () => { $('#picker').classList.add('hidden'); if (pkSel && pkCb) pkCb(pkSel); };

// ======================================================= REGAL
// Ansichten: Kategorien (Legende antippen → Kategorie leuchtet), Füllstand (Bestand), Belegung (Fächer frei/belegt)
let shelfMode = 'cat', fillLit = false, catLit = null;
// Ohne Mindestbestand gelten weniger als 5 Stück als knapp
const FILL = [['ok', 'genug da', '00C030'], ['low', 'knapp', 'FFA000'], ['out', 'leer', 'FF0000'], ['new', 'ungezählt', '0040FF']];
const fillOf = p => p.qty == null ? 'new' : p.qty === 0 ? 'out' : p.qty <= (p.min_qty ?? 4) ? 'low' : 'ok';
const fillColor = id => FILL.find(f => f[0] === id)[2];
// Belegung: gesperrte leere Fächer bleiben am Regal dunkel
const USE = [['free', 'frei', '00C030'], ['used', 'belegt', 'FF0000']];
const useOf = x => x.part ? 'used' : x.blocked ? null : 'free';
const useColor = id => USE.find(f => f[0] === id)[2];
$$('#shelfmode button').forEach(b => b.onclick = () => {
  if (shelfMode === b.dataset.m && shelfMode === 'cat') return;
  shelfMode = b.dataset.m; catLit = null; renderShelf();
  if (shelfMode === 'fill') lightFill(FILL.map(f => f[0]));
  else if (shelfMode === 'use') lightUse(USE.map(f => f[0]));
  else { if (fillLit) ledsOff(); fillLit = false; }
});
function lightFill(ids) {
  const cells = M.cells.filter(x => x.part && ids.includes(fillOf(x.part))).map(x => [x.r, x.c, fillColor(fillOf(x.part))]);
  if (!cells.length) return toast('Nichts zum Anzeigen');
  fillLit = true; locate(cells, 0, { seconds: 120 });
}
function lightUse(ids) {
  const cells = M.cells.filter(x => ids.includes(useOf(x))).map(x => [x.r, x.c, useColor(useOf(x))]);
  if (!cells.length) return toast('Nichts zum Anzeigen');
  fillLit = true; locate(cells, 0, { seconds: 120 });
}
function lightCat(id) {
  if (catLit === id) { catLit = null; ledsOff(); fillLit = false; return renderShelf(); }
  const cells = M.cells.filter(x => x.part && catOf(x.part) === id);
  catLit = id; fillLit = true; locate(cells, 0, { seconds: 120 });
  toast(`${catLabel(id)}: ${cells.length} ${cells.length === 1 ? 'Fach leuchtet' : 'Fächer leuchten'}`); renderShelf();
}
// Anteil belegt → Farbe von grün (leer) über gelb nach rot (voll)
const usageHue = f => Math.round(120 * (1 - f));
function renderShelf() {
  $$('#shelfmode button').forEach(b => b.classList.toggle('on', b.dataset.m === shelfMode));
  drawMatrix($('#shelf'), { onTap: x => { if (x.part) openDetail(x.part); else { locate([x]); toast((x.blocked ? 'Gesperrt · ' : 'Frei · ') + whereTxt(x)); } } });
  const lg = $('#shelflegend'); lg.innerHTML = '';
  const tiles = $$('#shelf .mx i'), sum = $('#shelfsum');
  sum.classList.toggle('hidden', shelfMode !== 'use');
  if (shelfMode === 'fill') {
    tiles.forEach((i, k) => { const p = M.cells[k].part; if (p) i.style.setProperty('--cc', '#' + fillColor(fillOf(p))); });
    FILL.forEach(([id, l, col]) => {
      const n = M.cells.filter(x => x.part && fillOf(x.part) === id).length, s = el('button', { className: 'chip' }, `<span>${n} ${l}</span>`);
      s.firstChild.style.setProperty('--c', '#' + col); s.disabled = !n; s.onclick = () => lightFill([id]); lg.append(s);
    });
  } else if (shelfMode === 'use') {
    tiles.forEach((i, k) => { const u = useOf(M.cells[k]); if (u) { i.style.setProperty('--cc', '#' + useColor(u)); i.classList.add('used'); } });
    const open = M.cells.filter(x => !x.blocked), used = open.filter(x => x.part).length, big = M.cells.filter(x => x.blocked && x.part).length;
    sum.innerHTML = `<b style="color:var(--txt)">${used} von ${open.length}</b> Fächern belegt (${Math.round(used / Math.max(1, open.length) * 100)} %), <b style="color:var(--txt)">${open.length - used} frei</b>` + (big ? ` · dazu ${big} große/gesperrte Fächer belegt` : '');
    USE.forEach(([id, l, col]) => {
      const n = M.cells.filter(x => useOf(x) === id).length, s = el('button', { className: 'chip' }, `<span>${n} ${l} leuchten</span>`);
      s.firstChild.style.setProperty('--c', '#' + col); s.disabled = !n; s.onclick = () => lightUse([id]); lg.append(s);
    });
  } else {
    if (catLit) tiles.forEach((i, k) => { const p = M.cells[k].part; if (!p || catOf(p) !== catLit) i.classList.add('dim'); });
    [...new Set(P.filter(cellOf).map(catOf))].forEach(id => {
      const n = M.cells.filter(x => x.part && catOf(x.part) === id).length;
      const s = el('button', { className: 'chip' + (catLit === id ? ' on' : '') }, `<span>${esc(catLabel(id))} · ${n}</span>`);
      s.firstChild.style.setProperty('--c', catColor(id)); s.onclick = () => lightCat(id); lg.append(s);
    });
    lg.append(el('span', { className: 'hint' }, 'Kategorie antippen → ihre Fächer leuchten'));
  }
  const t = $('#magtable'); t.innerHTML = '';
  M.mags.forEach(m => {
    const used = m.order.length - m.free.length, f = used / Math.max(1, m.order.length);
    const tr = el('tr', {}, `<td>Magazin ${m.idx} <span class="mut">${m.br === 0 ? 'oben' : 'unten'}</span></td><td>${m.owner ? catIcon(m.owner) + ' ' + esc(catLabel(m.owner)) : '<span class="mut">frei</span>'}</td><td class="mut" style="text-align:right">${used}/${m.order.length}<div class="ubar"><i style="width:${f * 100}%;background:hsl(${usageHue(f)} 70% 45%)"></i></div></td>`);
    tr.onclick = () => {
      if (shelfMode === 'use') { fillLit = true; locate(m.cells.filter(useOf).map(x => [x.r, x.c, useColor(useOf(x))]), 0, { seconds: 120 }); toast(`Magazin ${m.idx}: ${m.free.length} frei (grün)`); }
      else { locate(m.order.filter(x => x.part)); toast(`Magazin ${m.idx}: belegte Fächer leuchten`); }
    };
    t.append(tr);
  });
  // Zählen-Knopf: startet die Inventur fürs ganze Regal, nur Ungezählte
  const open = invQueue('all', true).length, bc = $('#b-count');
  bc.classList.toggle('hidden', !open);
  bc.textContent = `🔢 Ungezählte zählen (${open})`;
}
$('#b-count').onclick = () => {
  show('inv');
  const label = 'Ganzes Regal (Ungezählte)';
  if (inv && inv.label === label && inv.k < inv.ids.length) { invRun = true; invGo(); }
  else invBegin(invQueue('all', true), label);
};

// ======================================================= ORDNEN
// Jeder Tausch wird sofort gespeichert. Beim Sortieren wird der nächste Schritt immer aus dem
// aktuellen Stand berechnet – Abbrechen und später weitermachen geht also jederzeit.
const COL_A = '0050FF', COL_B = '00FF00', ORDER_SECONDS = 600;
let ordMode = 'swap', ordA = null, ordB = null, ordCat = null, ordRun = false, ordDone = 0, ordUndo = [], ordBusy = false;

const partsAt = x => P.filter(p => (p.cells || []).some(([r, c]) => r === x.r && c === x.c));
const lightPair = (a, b, delay = 0) => locate([[a.r, a.c, COL_A], b && [b.r, b.c, COL_B]], delay, { seconds: ORDER_SECONDS });
const pairHl = (a, b) => Object.assign({}, a && { [rc(a)]: 'src' }, b && { [rc(b)]: 'hl' });
function ledsOff() { clearTimeout(ledTimer); api('/api/leds/restore', 'POST').catch(() => { }); }

function startOrder() { ordA = ordB = ordCat = null; ordRun = false; ordDone = 0; ordUndo = []; renderOrder(); }
function leaveOrder() { ledsOff(); }
$('#b-order').onclick = () => show('order');
$('#b-orderx').onclick = () => show('shelf');
$$('#ordermode button').forEach(b => b.onclick = () => { if (ordBusy || ordMode === b.dataset.m) return; ordMode = b.dataset.m; ledsOff(); startOrder(); });

// Sortierplan: Die Teile einer Kategorie bleiben in ihren bisherigen Fächern, nur die Reihenfolge ändert sich.
function sortPlan(catId) {
  const all = P.filter(p => catOf(p) === catId);
  const movable = all.filter(p => { const x = cellOf(p); return x && p.cells.length === 1 && !x.blocked && partsAt(x).length === 1; });
  const set = new Set(movable);
  const slots = M.mags.flatMap(m => m.order).filter(x => set.has(x.part));
  const target = sortParts(movable), now = slots.map(x => x.part), swaps = [];
  target.forEach((p, i) => {
    if (now[i] === p) return;
    const j = now.indexOf(p);
    swaps.push([slots[j], slots[i]]);
    [now[i], now[j]] = [now[j], now[i]];
  });
  return { slots, target, swaps, skipped: all.length - movable.length };
}

function pairRow(x, cls) {
  const names = partsAt(x).map(p => esc(p.name)).join(' + ');
  return el('div', { className: 'pair ' + cls }, `<div><div class="n">${names || '<span class="mut">leeres Fach</span>'}</div><div class="slot">${whereHtml(x)}</div></div>`);
}
function swapButtons(a, b) {
  const ok = el('button', { className: 'btn ok big' }, '✔ Getauscht');
  ok.disabled = ordBusy;
  ok.onclick = () => doSwap(a, b);
  const li = el('button', { className: 'btn' }, '💡 Nochmal leuchten'); li.onclick = () => lightPair(a, b);
  return [ok, li];
}

function renderOrder() {
  $$('#ordermode button').forEach(b => b.classList.toggle('on', b.dataset.m === ordMode));
  $('#b-undo').classList.toggle('hidden', !ordUndo.length);
  $('#b-undo').disabled = ordBusy;
  const box = $('#orderbox'); box.innerHTML = '';
  if (ordMode === 'swap') renderSwap(box); else if (ordRun) renderSortStep(box); else renderSortPick(box);
}
function renderSwap(box) {
  const hint = !ordA ? 'Tipp das erste Fach an – es leuchtet blau.' : !ordB ? 'Jetzt das zweite – es leuchtet grün. Darf auch leer sein.' : 'Schubladen im Regal tauschen, dann bestätigen.';
  box.append(el('p', { className: 'mut', style: 'margin-top:0' }, hint));
  if (ordA) box.append(pairRow(ordA, 'src'));
  if (ordB) box.append(pairRow(ordB, 'hl'), ...swapButtons(ordA, ordB));
  const mx = el('div'); box.append(mx);
  drawMatrix(mx, { hl: pairHl(ordA, ordB), onTap: tapSwap });
}
function tapSwap(x) {
  if (ordBusy) return;
  if (x.blocked) return toast('Fach ist gesperrt', true);
  if (ordA === x || ordB === x) { ordA = ordA === x ? ordB : ordA; ordB = null; }   // nochmal tippen = abwählen
  else if (!ordA || ordB) { ordA = x; ordB = null; }
  else if (!ordA.part && !x.part) return toast('Beide Fächer sind leer', true);
  else ordB = x;
  if (ordA) lightPair(ordA, ordB, 100); else ledsOff();
  renderOrder();
}
function renderSortPick(box) {
  const cats = CATS.map(c => c.id).concat([...new Set(P.map(catOf))].filter(id => !catById(id)));
  const list = cats.filter(id => sortPlan(id).target.length > 1);
  if (!list.length) { box.append(el('div', { className: 'empty' }, 'Noch nichts zu sortieren. Dafür braucht eine Kategorie mindestens zwei Teile im Regal.')); return; }
  box.append(el('p', { className: 'lbl' }, 'Kategorie'));
  const chips = el('div', { className: 'chips' });
  list.forEach(id => { const b = el('button', { className: 'chip' + (ordCat === id ? ' on' : '') }, `${catIcon(id)} ${esc(catLabel(id))}`); b.onclick = () => { ordCat = id; renderOrder(); }; chips.append(b); });
  box.append(chips);
  if (!ordCat) return;
  const pl = sortPlan(ordCat), n = pl.swaps.length;
  box.append(el('p', {}, n ? `<b>${pl.target.length} Teile, ${n === 1 ? 'ein Tausch' : n + ' Tausche'}.</b> So liegen sie danach:` : `<b>✔ Schon sortiert.</b> ${pl.target.length} Teile in der richtigen Reihenfolge.`));
  if (pl.skipped) box.append(el('p', { className: 'warn' }, `${pl.skipped === 1 ? 'Ein Teil bleibt' : pl.skipped + ' Teile bleiben'}, wo ${pl.skipped === 1 ? 'es ist' : 'sie sind'} – ohne Fach, im gesperrten Fach, mit mehreren Fächern oder zu zweit in einem.`));
  const ol = el('ol', { className: 'sortlist' });
  pl.target.forEach((p, i) => ol.append(el('li', {}, `${esc(p.name)}<br><span class="mut">${whereTxt(pl.slots[i])}${pl.slots[i].part === p ? ' · bleibt' : ''}</span>`)));
  box.append(ol);
  if (n) { const go = el('button', { className: 'btn acc' }, '▶ Los geht’s'); go.onclick = () => { ordRun = true; ordDone = 0; ordUndo = []; lightPair(...pl.swaps[0]); renderOrder(); window.scrollTo({ top: 0 }); }; box.append(go); }
}
function renderSortStep(box) {
  const left = sortPlan(ordCat).swaps, total = ordDone + left.length;
  box.append(el('p', { className: 'lbl' }, `${esc(catLabel(ordCat))} · ${left.length ? `Tausch ${ordDone + 1} von ${total}` : 'fertig'}`));
  box.append(el('div', { className: 'bar' }, `<i style="width:${total ? ordDone / total * 100 : 100}%"></i>`));
  if (left.length) {
    const [a, b] = left[0];
    box.append(pairRow(a, 'src'), pairRow(b, 'hl'), el('p', { className: 'mut' }, 'Die beiden Schubladen tauschen, dann bestätigen.'), ...swapButtons(a, b));
    const mx = el('div'); box.append(mx); drawMatrix(mx, { hl: pairHl(a, b) });
  } else box.append(el('div', { className: 'empty' }, `🎉 <b>${esc(catLabel(ordCat))}</b> ist sortiert.`));
  const back = el('button', { className: 'btn', style: 'margin-top:8px' }, left.length ? 'Pause – später weitermachen' : 'Andere Kategorie');
  back.onclick = () => { if (ordBusy) return; if (left.length) ledsOff(); else ordCat = null; ordRun = false; renderOrder(); };
  box.append(back);
}
async function doSwap(a, b, undo = false) {
  if (ordBusy) return;
  ordBusy = true; renderOrder();
  const ids = x => partsAt(x).map(p => p.id), pa = [a.r, a.c], pb = [b.r, b.c];
  let err = null;
  try { await api('/api/swap', 'POST', { a: pa, b: pb, a_ids: ids(a), b_ids: ids(b) }); } catch (e) { err = e; }
  if (!err) {
    if (undo) { ordUndo.pop(); ordDone = Math.max(0, ordDone - 1); } else { ordUndo.push([pa, pb]); ordDone++; }
    // Sofort lokal nachziehen, damit die Anzeige auch ohne Neuladen stimmt
    const same = (u, v) => u[0] === v[0] && u[1] === v[1];
    P.forEach(p => p.cells = (p.cells || []).map(c => same(c, pa) ? pb : same(c, pb) ? pa : c));
    buildModel(); anchor = mem.anchor = {}; remember();
  }
  await load().catch(() => { });
  ordBusy = false;
  if (view !== 'order') { if (view === 'shelf') renderShelf(); return; }
  ordA = ordB = null;
  if (err) toast(err.message, true);
  else toast(undo ? 'Zurückgenommen – Schubladen auch zurücktauschen' : 'Gespeichert');
  const next = ordMode === 'sort' && ordRun ? sortPlan(ordCat).swaps[0] : null;
  if (next) lightPair(...next);
  else if (undo && !err) lightPair(M.byRC[pa.join()], M.byRC[pb.join()]);
  else ledsOff();
  renderOrder();
}
$('#b-undo').onclick = () => { const u = ordUndo[ordUndo.length - 1]; if (u) doSwap(M.byRC[u[0].join()], M.byRC[u[1].join()], true); };

// ======================================================= NEU EINSORTIEREN
let addCat = null, vals = {}, freq = 'normal', photo = null, selImg = null, nameTouched = false;
let cands = [], candIdx = 0, anchor = {}, dupPart = null, forceNew = '', lastVibe = null;

// Serie: Kategorie und gepinnte Felder bleiben fürs nächste Teil stehen, auch nach dem Neuladen.
const LOOSE = { schraube: ['len'], stecker: ['pol'], diode: ['typ', 'wert'], feder: ['mass'], spule: ['wert'] };   // sonst: das erste Feld
let mem = { cat: null, loose: {}, vals: {} };
try { mem = Object.assign(mem, JSON.parse(localStorage.getItem('regal-serie') || '{}')); } catch { }
addCat = CATS.find(c => c.id === mem.cat) || null;
anchor = Date.now() - (mem.anchorAt || 0) < 12 * 3600e3 ? mem.anchor || {} : {};   // Reihe gilt für die laufende Sortier-Runde
const looseOf = c => mem.loose[c.id] || LOOSE[c.id] || [c.f[0][0]];
const pinned = c => Object.fromEntries(Object.entries(mem.vals[c.id] || {}).filter(([k]) => !looseOf(c).includes(k)));
if (addCat) vals = pinned(addCat);
function remember() {
  mem.cat = addCat ? addCat.id : null;
  if (addCat) mem.vals[addCat.id] = { ...vals };
  try { localStorage.setItem('regal-serie', JSON.stringify(mem)); } catch { }
}

// Beim Einsortieren leuchtet das Fach, bis etwas anderes dran ist. Der Server bekommt jede Minute ein Lebenszeichen;
// bleibt es aus (Handy weg oder gesperrt), geht das Regal nach 3 Minuten von selbst zurück (Deko und Uhr).
let addLit = null;
const ADD_SECONDS = 180;
function addLight(cells, delay) { addLit = cells; locate(cells, delay, { seconds: ADD_SECONDS }); }
async function addHold() {
  if (view !== 'add' || !addLit || document.hidden) return;
  const was = addLit, r = await api('/api/leds/hold', 'POST', { seconds: ADD_SECONDS }).catch(() => null);
  if (r && !r.ok && !r.busy && addLit === was && view === 'add') addLight(was, 0);
}
setInterval(addHold, 60000);
document.addEventListener('visibilitychange', addHold);

let catsOpen = false;
function pickCat(c) {
  if (!addCat || addCat.id !== c.id) { addCat = c; vals = pinned(c); nameTouched = false; forceNew = ''; lastQ = ''; cands = []; $('#pics').innerHTML = ''; remember(); }
  catsOpen = false; renderAddCats(); renderFields(); refreshAdd();
}
function renderAddCats() {
  const box = $('#addcats'); box.innerHTML = '';
  const small = addCat && !catsOpen;
  $('#catnow').classList.toggle('hidden', !small); box.classList.toggle('hidden', !!small);
  if (small) { $('#catname').textContent = `${addCat.i} ${addCat.l}`; return; }
  CATS.forEach(c => {
    const b = el('button', { className: 'cat' + (addCat && addCat.id === c.id ? ' on' : '') }, `<b>${c.i}</b>${c.l}`);
    b.onclick = () => pickCat(c);
    box.append(b);
  });
}
$('#b-catchange').onclick = () => { catsOpen = true; renderAddCats(); };
function renderFields() {
  $('#addform').classList.toggle('hidden', !addCat);
  const box = $('#fields'); box.innerHTML = '';
  if (!addCat) return;
  addCat.f.forEach(([k, label, sugg, unit, tabs]) => {
    const d = el('div', { className: 'field' });
    const head = el('div', { className: 'fhead' }, `<p class="lbl">${label + (unit && unit.trim() && !unit.startsWith('-') ? ` (${unit.trim()})` : '')}</p>`);
    const pin = el('button', { className: 'pin' });
    const drawPin = () => { const on = !looseOf(addCat).includes(k); pin.classList.toggle('on', on); pin.textContent = on ? '📌 bleibt' : 'wird geleert'; pin.setAttribute('aria-pressed', on); };
    pin.onclick = () => { const l = looseOf(addCat); mem.loose[addCat.id] = l.includes(k) ? l.filter(x => x !== k) : [...l, k]; remember(); drawPin(); refreshAdd(); };
    drawPin(); head.append(pin); d.append(head);
    const inp = el('input', { value: vals[k] || '', autocomplete: 'off', enterKeyHint: 'done' });
    inp.dataset.k = k; inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
    const chips = el('div', { className: 'chips' });
    const sync = () => chips.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', (x.dataset.v ?? x.textContent) === vals[k]));
    const isVal = k === 'wert' && VALCATS.has(addCat.id);
    // Wert mit Einheit-Reitern: pF | nF | µF – Bubbles zeigen die Zahlen des Reiters
    let tab = null, tabRow = null;
    const drawChips = () => {
      chips.innerHTML = '';
      const list = tab ? tab[2].map(n => ({ v: n + tab[0], t: String(n) })) : sugg.map(s => ({ v: s, t: s }));
      list.forEach(({ v, t }) => { const ch = el('button', { className: 'chip' + (vals[k] === v ? ' on' : ''), textContent: t }); ch.dataset.v = v; ch.onclick = () => { vals[k] = vals[k] === v ? '' : v; inp.value = vals[k]; sync(); refreshAdd(); }; chips.append(ch); });
      if (tabRow) tabRow.querySelectorAll('.chip').forEach((b, i) => b.classList.toggle('on', tabs[i] === tab));
    };
    if (tabs) {
      tab = tabOf(tabs, vals[k]);
      if (tabs.length > 1) {
        tabRow = el('div', { className: 'chips units' });
        tabs.forEach(t => { const b = el('button', { className: 'chip', textContent: t[1] }); b.onclick = () => {
          tab = t; const m = (vals[k] || '').match(/^(\d+(?:[.,]\d+)?)/);
          if (m) { vals[k] = m[1] + t[0]; inp.value = vals[k]; refreshAdd(); }      // Zahl schon getippt → Einheit dran
          drawChips();
        }; tabRow.append(b); });
      }
    }
    inp.oninput = () => {
      if (isVal && /\d\s?[uU]/.test(inp.value)) {                  // „10u“ → „10µ“ (µ gibt's auf der Handy-Tastatur kaum)
        const at = inp.selectionStart; inp.value = inp.value.replace(/(\d\s?)[uU]/g, '$1µ'); inp.setSelectionRange(at, at);
      }
      vals[k] = inp.value.trim();
      if (tabs) { const t = tabOf(tabs, vals[k], tab); if (t !== tab) { tab = t; drawChips(); } }
      sync(); refreshAdd();
    };
    drawChips();
    d.append(inp); if (tabRow) d.append(tabRow); d.append(chips); box.append(d);
  });
}
// Welcher Einheit-Reiter passt zum Wert? „4.7k“ → kΩ, „100“ → Ω, sonst der bisherige bzw. der Standard
function tabOf(tabs, v, cur) {
  const m = String(v || '').match(/^\d+(?:[.,]\d+)?\s*(.*)$/);
  if (m) {
    const rest = m[1].replace(/^μ/, 'µ');
    const hit = tabs.filter(t => t[0].trim() && rest.startsWith(t[0].trim())).sort((a, b) => b[0].length - a[0].length)[0];
    if (hit) return hit;
    const plain = tabs.find(t => !t[0]);
    if (plain && /^(Ω|Ω|ohm|R|F|H)?$/i.test(rest)) return plain;
  }
  return cur || tabs.find(t => t[3]) || tabs[0];
}
function fmt(v, unit) {
  if (!v) return ''; if (!unit) return v;
  if (unit.startsWith('-') || unit.startsWith(' ')) return v + unit;
  return /[a-zA-ZΩ°]$/.test(v) && !/[kMmµunp]$/.test(v) ? v : v + unit;
}
function autoName() { const parts = addCat.f.map(([k, , , u]) => fmt(vals[k], u)).filter(Boolean); return [addCat.id === 'sonstiges' ? '' : addCat.l, ...parts].filter(Boolean).join(' '); }
function shopLink() {
  const raw = [addCat.en, ...addCat.f.map(([k]) => vals[k]).filter(Boolean)].filter(Boolean).join(' ').replace(/µ/g, 'u').replace(/Ω/g, 'ohm').replace(/,/g, '.').replace(/×/g, 'x');
  return $('#shop').value === 'amz' ? `https://www.amazon.de/s?k=${encodeURIComponent(raw)}` : `https://de.aliexpress.com/w/wholesale-${raw.trim().replace(/\s+/g, '-').replace(/[^\w.\-]/g, '')}.html`;
}
function latestCell(catId) {
  if (anchor[catId] && M.byRC[anchor[catId]]) return M.byRC[anchor[catId]];
  const its = P.filter(p => catOf(p) === catId).sort((a, b) => b.created - a.created);
  for (const p of its) { const x = cellOf(p); if (x) return x; }
  return null;
}
function findSlots(catId) {
  // Zuerst die eigene Reihe fortführen: freie Fächer nach dem zuletzt eingelegten, im selben Magazin
  // (auch wenn das Fach selbst gewählt war und das Magazin eigentlich nicht zur Kategorie gehört)
  const last = anchor[catId] && M.byRC[anchor[catId]], cont = [];
  if (last) { const o = last.mag.order; o.slice(o.indexOf(last) + 1).filter(x => !x.part).forEach(x => cont.push({ x, why: 'cont' })); }
  const rest = baseSlots(catId).filter(c => !cont.some(k => k.x === c.x));
  return cont.concat(rest);
}
function baseSlots(catId) {
  const own = M.mags.filter(m => m.owner === catId);
  let seq = own.flatMap(m => m.order);
  const a = latestCell(catId), k = a ? seq.indexOf(a) : -1;
  if (k >= 0) seq = seq.slice(k + 1).concat(seq.slice(0, k));
  const out = seq.filter(x => !x.part).map(x => ({ x, why: 'own' }));
  let empty = M.mags.filter(m => !m.owner && m.free.length);
  if (freq === 'selten') empty = empty.slice().sort((p, q) => p.br - q.br || p.bc - q.bc);
  empty.forEach(m => m.free.forEach(x => out.push({ x, why: 'new' })));
  M.mags.filter(m => m.owner && m.owner !== catId).forEach(m => m.free.forEach(x => out.push({ x, why: 'foreign' })));
  return out;
}
function refreshAdd() {
  if (!addCat) return addBar();
  remember();
  if (!nameTouched) $('#name').value = autoName();
  $('#linkprev').textContent = '🔗 ' + shopLink();
  scheduleImageSearch();
  const name = $('#name').value.trim(), loose = looseOf(addCat);
  // Gepinntes allein ist noch kein neues Teil: Erst wenn etwas Neues drinsteht, gibt es ein Fach
  const ready = !!name && (nameTouched || (loose.length ? loose : addCat.f.map(f => f[0])).some(k => vals[k])), tk = nameToks(name);
  const exact = ready && tk.length ? P.find(p => sameSet(nameToks(p.name), tk)) : null;
  const key = addCat.f.map(([k]) => vals[k]).find(Boolean), kn = key ? normTok(key.replace(/\s+/g, '')) : null;
  const sim = ready && kn ? P.filter(p => p !== exact && catOf(p) === addCat.id && nameToks(p.name).includes(kn)).slice(0, 6) : [];
  dupPart = exact && forceNew !== name ? exact : null;
  $('#dupcard').classList.toggle('hidden', !dupPart);
  $('#slotcard').classList.toggle('hidden', !ready || !!dupPart);
  addReady = ready; addBar();
  const sl = $('#simlist'); sl.innerHTML = '';
  sim.forEach(p => { const x = cellOf(p); const b = el('button', {}, `${esc(p.name)} <span class="mut">· ${p.qty ?? '–'} Stk · ${whereTxt(x)}</span>`); b.onclick = () => addLight([x]); sl.append(b); });
  $('#simcard').classList.toggle('hidden', !sim.length || !!dupPart);
  if (dupPart) {
    const x = cellOf(dupPart);
    $('#duptxt').innerHTML = `„${esc(dupPart.name)}“ – <b>${dupPart.qty == null ? 'noch nicht gezählt' : dupPart.qty + ' Stk'}</b><br>liegt in ${whereHtml(x)}`;
    drawMatrix($('#dupmx'), x ? { hl: { [rc(x)]: 'hl' } } : {});
    const q = parseInt($('#qty').value) || 0;
    const counted = dupPart.qty != null;
    $('#b-addqty').textContent = $('#b-dupsave').textContent = q && counted ? `＋ ${q} Stk dazubuchen` : '✔ Dazugelegt – später zählen';
    $('#dupnote').textContent = !counted ? 'Bleibt ungezählt und kommt in der Inventur dran.' : q ? '' : 'Ohne Menge gilt das Fach wieder als ungezählt und kommt in der Inventur dran.';
    if (lastVibe !== dupPart.id) { lastVibe = dupPart.id; navigator.vibrate && navigator.vibrate([120, 60, 120]); addLight([x]); }
    return;
  }
  lastVibe = null;
  if (!ready) return;
  const keep = cands[candIdx] && cands[candIdx].why === 'manual' && !cands[candIdx].x.part ? cands[candIdx] : null;
  cands = findSlots(addCat.id);
  if (keep) cands = [keep, ...cands.filter(c => c.x !== keep.x)];
  candIdx = 0; showSlot();
}
function showSlot() {
  const cd = cands[candIdx];
  $('#b-next').disabled = cands.length < 2;
  if (!cd) { $('#slottxt').innerHTML = '<b>Kein freies Fach mehr.</b>'; $('#slotmx').innerHTML = ''; addBar(); return; }
  addBar();
  $('#slottxt').innerHTML = whereHtml(cd.x);
  $('#slotwarn').textContent = cd.why === 'manual' ? 'Selbst gewählt.' : cd.why === 'cont' && cd.x.mag.owner !== addCat.id ? 'Geht in deiner Reihe weiter.' : cd.why === 'new' ? `Neues Magazin für ${addCat.l}.` : cd.why === 'foreign' ? 'Alle Magazine haben schon eine Kategorie – kommt dazu, wo Platz ist.' : '';
  drawMatrix($('#slotmx'), { hl: { [rc(cd.x)]: 'hl' }, onTap: pickCell });
  addLight([cd.x]);
}
// Schwebende Leiste: Fach und „Eingelegt“ sind immer in Reichweite
let addReady = false, saving = false;
function addBar() {
  const on = view === 'add' && !!addCat && addReady, cd = cands[candIdx];
  $('#addbar').classList.toggle('hidden', !on);
  document.body.classList.toggle('hasbar', on);
  if (!on) return;
  const x = dupPart ? cellOf(dupPart) : cd && cd.x;
  $('#addbar').classList.toggle('dup', !!dupPart);
  $('#barname').textContent = dupPart ? 'Gibt es schon!' : $('#name').value.trim();
  $('#barwhere').innerHTML = x ? whereHtml(x) : 'Kein freies Fach mehr';
  $('#b-save').classList.toggle('hidden', !!dupPart); $('#b-dupsave').classList.toggle('hidden', !dupPart);
  $('#b-save').disabled = saving || !cd; $('#b-dupsave').disabled = saving;
}
$('#barinfo').onclick = () => $(dupPart ? '#dupcard' : '#slotcard').scrollIntoView({ behavior: 'smooth', block: 'center' });
$('#b-dupsave').onclick = () => $('#b-addqty').click();
function pickCell(x) {
  if (x.blocked) return toast('Fach ist gesperrt');
  if (x.part) { toast('Belegt: ' + x.part.name); addLight([x]); return; }
  cands = [{ x, why: 'manual' }, ...cands.filter(c => c.x !== x)]; candIdx = 0; showSlot();
}
$('#b-pick').onclick = () => openPicker('Fach wählen', pickCell);
$('#b-next').onclick = () => { if (cands.length) { candIdx = (candIdx + 1) % cands.length; showSlot(); } };
$('#name').oninput = () => { nameTouched = true; forceNew = ''; refreshAdd(); };
$('#qty').oninput = () => { if (dupPart) refreshAdd(); };
$('#shop').onchange = () => { saveSetting({ shop: $('#shop').value }); refreshAdd(); };
$$('#freq button').forEach(b => b.onclick = () => { freq = b.dataset.f; $$('#freq button').forEach(x => x.classList.toggle('on', x === b)); refreshAdd(); });
$('#b-force').onclick = () => { forceNew = $('#name').value.trim(); refreshAdd(); };
$('#b-duplight').onclick = () => dupPart && addLight([cellOf(dupPart)], 0);
$('#b-addqty').onclick = async () => {
  const q = parseInt($('#qty').value) || 0, d = dupPart; if (!d || saving) return;
  saving = true; addBar();
  try {
    const r = await api(`/api/parts/${d.id}/qty`, 'POST', q ? { delta: q } : { set: null });
    toast(r.qty == null ? `Dazugelegt: „${d.name}“ (ungezählt)` : `+${q} → ${r.qty} Stk „${d.name}“`); await afterSave();
  } catch (e) { toast(e.message, true); }
  saving = false; addBar();
};
$('#b-save').onclick = async () => {
  if (saving || !cands[candIdx]) return;
  saving = true; addBar();
  try {
    const x = cands[candIdx].x;
    let image = '';
    if (photo) image = await uploadBlob(photo);
    else if (selImg) { try { image = (await api('/api/fetch-image', 'POST', { url: selImg })).path; } catch { image = selImg; } }
    const body = { name: $('#name').value.trim(), category: addCat.l, fields: Object.fromEntries(Object.entries(vals).filter(([, v]) => v)), qty: $('#qty').value, links: [shopLink()], image, cells: [[x.r, x.c]] };
    await api('/api/parts', 'POST', body);
    anchor[addCat.id] = rc(x); mem.anchor = anchor; mem.anchorAt = Date.now(); remember();
    toast('Gespeichert: ' + body.name);
    await afterSave();
  } catch (e) { toast(e.message, true); }
  saving = false; addBar();
};
async function afterSave() {
  await load();
  vals = pinned(addCat); photo = null; selImg = null; nameTouched = false; forceNew = ''; lastQ = ''; cands = [];
  $('#prev').classList.add('hidden'); $('#cam').value = ''; $('#qty').value = ''; $('#pics').innerHTML = ''; $('#picinfo').textContent = '';
  ['#slotcard', '#simcard', '#dupcard'].forEach(s => $(s).classList.add('hidden'));
  renderFields(); refreshAdd(); window.scrollTo({ top: 0, behavior: 'smooth' });
  const first = $(`#fields [data-k="${looseOf(addCat)[0] || addCat.f[0][0]}"]`);      // gleich weitertippen
  if (first && view === 'add') first.focus({ preventScroll: true });
}

// Bilder aus dem Netz (Wikimedia Commons + Openverse, ohne Schlüssel)
let imgTimer = null, lastQ = '', imgCache = {};
function imageQueries() {
  const q = []; if (vals.typ) q.push(vals.typ);
  const v = addCat.f.map(([k]) => vals[k]).filter(Boolean).join(' ');
  if (addCat.en && v) q.push(addCat.en + ' ' + v.replace(/µ/g, 'u'));
  if (addCat.en) q.push(addCat.en);
  return [...new Set(q)];
}
function scheduleImageSearch() { const qs = imageQueries(), k = qs.join('|'); if (k === lastQ) return; lastQ = k; clearTimeout(imgTimer); imgTimer = setTimeout(() => searchImages(qs), 700); }
async function commons(q) {
  const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&prop=imageinfo&iiprop=url&iiurlwidth=400`;
  const j = await fetch(u).then(r => r.json());
  return Object.values((j.query && j.query.pages) || {}).sort((a, b) => a.index - b.index).map(p => p.imageinfo && p.imageinfo[0] && p.imageinfo[0].thumburl).filter(Boolean);
}
async function openverse(q) { const j = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=8`).then(r => r.json()); return (j.results || []).map(r => r.thumbnail || r.url).filter(Boolean); }
async function searchImages(qs) {
  const box = $('#pics'); $('#picinfo').textContent = 'Suche Bilder …';
  let urls = [];
  for (const q of qs) {
    if (!imgCache[q]) { const r = await Promise.allSettled([commons(q), openverse(q)]); imgCache[q] = r.flatMap(x => x.status === 'fulfilled' ? x.value : []); }
    urls.push(...imgCache[q]); if (urls.length >= 6) break;
  }
  if (qs.join('|') !== lastQ) return;
  urls = [...new Set(urls)].slice(0, 12); box.innerHTML = '';
  if (!photo) selImg = urls[0] || null;
  urls.forEach(u => {
    const im = el('img', { src: u, loading: 'lazy', referrerPolicy: 'no-referrer', className: !photo && u === selImg ? 'on' : '' });
    im.onerror = () => { im.remove(); if (selImg === u) { const f = box.querySelector('img'); selImg = f ? f.src : null; f && f.classList.add('on'); } };
    im.onclick = () => { selImg = u; photo = null; $('#prev').classList.add('hidden'); box.querySelectorAll('img').forEach(x => x.classList.toggle('on', x === im)); };
    box.append(im);
  });
  $('#picinfo').textContent = urls.length ? (photo ? 'Eigenes Foto ist gewählt.' : 'Erstes Bild ist vorausgewählt.') : 'Nichts gefunden – eigenes Foto oder ohne Bild.';
}
$('#cam').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  photo = await shrink(f, 900); $('#prev').src = URL.createObjectURL(photo); $('#prev').classList.remove('hidden');
  selImg = null; $$('#pics img').forEach(x => x.classList.remove('on')); $('#picinfo').textContent = 'Eigenes Foto ist gewählt.';
};
function shrink(file, max) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)); const cv = el('canvas'); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); cv.toBlob(b => res(b), 'image/jpeg', .82); };
    img.src = URL.createObjectURL(file);
  });
}
async function uploadBlob(b) {
  const fd = new FormData(); fd.append('file', b, 'bild.jpg');
  const r = await fetch('/api/upload', { method: 'POST', body: fd }); const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'Upload fehlgeschlagen'); return j.path;
}

// ======================================================= EINSTELLUNGEN
async function saveSetting(upd) {
  try { S = await api('/api/settings', 'PUT', upd); buildModel(); } catch (e) { toast(e.message, true); }
}
const bind = (id, key, conv = v => v) => { const i = $(id); i.onchange = () => saveSetting({ [key]: conv(i.type === 'checkbox' ? i.checked : i.value) }).then(() => { if (view === 'settings') drawTestGrid(); }); };
function renderSettings() {
  $('#s-ip').value = S.wled_ip || ''; $('#s-sec').value = S.locate_seconds; $('#s-col').value = '#' + String(S.locate_color || '00FF00').replace('#', '');
  $('#s-bri').value = String(S.locate_brightness || 0);
  $('#s-rows').value = S.rows; $('#s-cols').value = S.cols; $('#s-mw').value = S.mag_w; $('#s-mh').value = S.mag_h;
  $('#s-map').value = S.led_mapping || 'xy'; $('#s-st').value = S.start_top; $('#s-sl').value = S.start_left; $('#s-ser').value = S.serpentine;
  $('#s-skip').checked = !!S.skip_bottom; $('#s-dir').value = S.fill_dir;
  if (!$('#s-spot').value) $('#s-spot').value = `http://${location.hostname}:5000`;
  fillPresets([]); wledTest(true);
  drawTestGrid();
}
function fillPresets(list) {
  const s = $('#s-preset'); s.innerHTML = '';
  s.append(el('option', { value: 0 }, 'keine'));
  const ids = new Set(list.map(p => p.id));
  list.forEach(p => s.append(el('option', { value: p.id }, `Preset ${p.id}: ${p.name}`)));
  if (S.return_preset && !ids.has(+S.return_preset)) s.append(el('option', { value: S.return_preset }, `Preset ${S.return_preset}`));
  s.value = String(S.return_preset || 0);
}
async function wledTest(quiet) {
  if (!S.wled_ip) { $('#wstat').textContent = 'Noch keine IP eingetragen.'; return; }
  $('#wstat').textContent = 'Verbinde …';
  const r = await api('/api/wled/info').catch(e => ({ ok: false, error: e.message }));
  if (r.ok) { $('#wstat').textContent = `✔ ${r.name || 'WLED'} · ${r.leds} LEDs · Version ${r.version}`; fillPresets(r.presets || []); }
  else { $('#wstat').textContent = '✖ Nicht erreichbar: ' + (r.error || ''); if (!quiet) toast('WLED nicht erreichbar', true); }
}
$('#s-ip').onchange = async () => { await saveSetting({ wled_ip: $('#s-ip').value.trim() }); wledTest(); };
$('#b-wtest').onclick = () => wledTest();
bind('#s-sec', 'locate_seconds', Number); bind('#s-col', 'locate_color', v => v.replace('#', '').toUpperCase());
bind('#s-preset', 'return_preset', Number); bind('#s-bri', 'locate_brightness', Number);
bind('#s-rows', 'rows', Number); bind('#s-cols', 'cols', Number); bind('#s-mw', 'mag_w', Number); bind('#s-mh', 'mag_h', Number);
bind('#s-map', 'led_mapping'); bind('#s-st', 'start_top'); bind('#s-sl', 'start_left'); bind('#s-ser', 'serpentine'); bind('#s-skip', 'skip_bottom'); bind('#s-dir', 'fill_dir');

let tapMode = 'test', runT = null;
$$('#tapmode button').forEach(b => b.onclick = () => { tapMode = b.dataset.m; $$('#tapmode button').forEach(x => x.classList.toggle('on', x === b)); });
function drawTestGrid(hl = {}) {
  drawMatrix($('#testgrid'), {
    hl, onTap: async x => {
      stopRun(false);
      if (tapMode === 'block') {
        if (S.skip_bottom && x.er === +S.mag_h - 1) return toast('Unterste Reihe ist per Haken gesperrt');
        if (x.part) return toast('Belegte Fächer kann man nicht sperren');
        const b = (S.blocked || []).filter(v => !(v[0] === x.r && v[1] === x.c));
        if (b.length === (S.blocked || []).length) b.push([x.r, x.c]);
        await saveSetting({ blocked: b }); drawTestGrid(); return;
      }
      $('#testinfo').innerHTML = `${whereHtml(x)} · Reihe ${x.r + 1}/Spalte ${x.c + 1} gesamt${x.part ? `<br>Inhalt: <b>${esc(x.part.name)}</b>` : ''}`;
      locate([[x.r, x.c, 'FF6A00']], 0); drawTestGrid({ [rc(x)]: 'run' });
    }
  });
}
function stopRun(restore = true) {
  if (runT) { clearInterval(runT); runT = null; $('#b-run').textContent = '▶ Lauflicht'; }
  if (restore) api('/api/leds/restore', 'POST').catch(() => { });
}
$('#b-run').onclick = () => {
  if (runT) return stopRun();
  const seq = M.mags.flatMap(m => m.cells.slice().sort((a, b) => a.er - b.er || a.ec - b.ec)); let k = 0;
  $('#b-run').textContent = '⏸ Pause';
  const tick = () => {
    if (k >= seq.length) return stopRun();
    const x = seq[k++];
    $('#testinfo').innerHTML = whereHtml(x);
    api('/api/locate', 'POST', { cells: [[x.r, x.c, 'FF6A00']], seconds: 30 }).catch(() => { });
    drawTestGrid({ [rc(x)]: 'run' });
  };
  tick(); runT = setInterval(tick, 600);
};
$('#b-stop').onclick = () => { stopRun(); drawTestGrid(); };

$('#b-import').onclick = async () => {
  $('#impstat').textContent = 'Importiere … (Bilder dauern etwas)';
  try {
    const r = await api('/api/import/spotlight', 'POST', { url: $('#s-spot').value.trim() });
    $('#impstat').textContent = `✔ ${r.added} Teile übernommen, ${r.skipped} übersprungen. Raster ${r.geometry.rows}×${r.geometry.cols}.`;
    await load(); renderSettings();
  } catch (e) { $('#impstat').textContent = '✖ ' + e.message; }
};

// ======================================================= Start
(async () => {
  try { await load(); } catch (e) { toast('Server nicht erreichbar', true); return; }
  $('#shop').value = S.shop || 'ali';
  const start = location.hash.slice(1);         // Schnellzugriffe der installierten App
  show(['add', 'inv', 'bom', 'deko', 'shelf'].includes(start) ? start : P.length || S.wled_ip ? 'search' : 'settings');
})();
