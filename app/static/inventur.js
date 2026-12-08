/* Smart-Regal – Inventur: Fach leuchtet → Zahl tippen oder sagen → nächstes Fach.
   Der Stand liegt im Browser (localStorage), die Mengen gehen sofort an den Server. */

const INV_KEY = 'regal-inventur', INV_SECONDS = 600;
let inv = null;              // {label, ids:[Teile-IDs], k:Position, done:[gezählte IDs]}
let invRun = false, invBusy = false, invNum = '', invLast = '', invScope = 'all', invOnlyNew = true;

function invStore() { try { if (inv) localStorage.setItem(INV_KEY, JSON.stringify(inv)); else localStorage.removeItem(INV_KEY); } catch { } }
function invRestore() {
  try {
    const v = JSON.parse(localStorage.getItem(INV_KEY));
    return v && Array.isArray(v.ids) && Array.isArray(v.done) && Number.isInteger(v.k) ? v : null;
  } catch { return null; }
}
// Inzwischen gelöschte Teile aus der Runde nehmen, ohne die Position zu verlieren
function invClean() {
  if (!inv) return;
  const ok = new Set(P.filter(cellOf).map(p => p.id));
  inv.k = inv.ids.slice(0, inv.k).filter(id => ok.has(id)).length;
  inv.ids = inv.ids.filter(id => ok.has(id)); inv.done = inv.done.filter(id => ok.has(id));
  if (!inv.ids.length) inv = null;
}
const invPart = () => inv && invRun ? P.find(p => p.id === inv.ids[inv.k]) : null;

// Teile in Regal-Reihenfolge: Magazin 1 → 8, darin in Füllrichtung, große Fächer zuletzt
function invQueue(scope, onlyNew) {
  const pos = new Map();
  M.mags.forEach(m => [...m.order, ...m.cells.filter(x => x.blocked)].forEach(x => pos.set(x, pos.size)));
  return P.filter(p => {
    const x = cellOf(p);
    if (!x || (onlyNew && p.qty != null)) return false;
    return scope === 'all' || scope === 'm' + x.mag.idx || scope === 'c' + catOf(p);
  }).sort((a, b) => pos.get(cellOf(a)) - pos.get(cellOf(b)) || a.id - b.id);
}
function invScopes() {
  const out = [['all', 'Ganzes Regal']];
  M.mags.forEach(m => out.push(['m' + m.idx, `Magazin ${m.idx}`]));
  [...new Set(P.filter(cellOf).map(catOf))].forEach(id => out.push(['c' + id, `${catIcon(id)} ${catLabel(id)}`]));
  return out.filter(([s]) => invQueue(s, false).length);
}

$('#b-inv').onclick = () => show('inv');
$('#b-invx').onclick = () => show('shelf');
function startInv() { invRun = false; invNum = ''; invLast = ''; inv = invRestore(); invClean(); renderInv(); }
function leaveInv() { invRun = false; micOff(); ledsOff(); keepAwake(false); }

function invGo() {            // aktuelles Fach zeigen und leuchten lassen
  if (!inv) invRun = false;   // alle Teile der Runde wurden inzwischen gelöscht
  invNum = ''; invStore();
  const p = invPart();
  if (p) locate(p.cells, 0, { seconds: INV_SECONDS }); else { micOff(); ledsOff(); }
  renderInv(); keepAwake(!!p);
  if (micOn || !p) invSay(p); else hush();
  micSync();
}
// Regal spricht: gezählte Menge bestätigen und das nächste Teil ansagen
let invSaid = '';
function invSay(p) {
  const ok = invSaid; invSaid = '';
  if (p) say(`${ok} ${p.name}.${p.qty == null ? '' : ` Bisher ${p.qty}.`}`, micSync);
  else if (inv && ok) say(`${ok} Fertig. ${inv.done.length} Teile gezählt.`);
}
function invBegin(list, label) { inv = { label, ids: list.map(p => p.id), k: 0, done: [] }; invRun = true; invLast = ''; invGo(); window.scrollTo({ top: 0 }); }
function invMove(d) { if (invBusy || !invPart()) return; inv.k = Math.max(0, inv.k + d); invGo(); }

async function invCount(n) {
  const p = invPart(); if (!p || invBusy) return;
  invBusy = true;
  try {
    const r = await api(`/api/parts/${p.id}/qty`, 'POST', { set: n });
    p.qty = r.qty;
    if (!inv.done.includes(p.id)) inv.done.push(p.id);
    invLast = `${p.name} → ${r.qty} Stk`; if (micOn) invSaid = r.qty ? `${r.qty} Stück.` : 'Leer.';
    inv.k++;
    navigator.vibrate && navigator.vibrate(40);
    invBusy = false;
    if (view === 'inv' && invRun) invGo(); else invStore();
  } catch (e) {
    invBusy = false; toast(e.message, true);
    await load().catch(() => { });
    if (view === 'inv' && invRun) { const id = p.id; invClean(); if (!inv || inv.ids[inv.k] !== id) invGo(); }
  }
}

// ------------------------------------------------------- Anzeige
function renderInv() {
  const box = $('#invbox'); box.innerHTML = '';
  if (!invRun) renderInvStart(box);
  else if (invPart()) renderInvStep(box);
  else renderInvEnd(box);
}
function renderInvStart(box) {
  if (inv && inv.k < inv.ids.length) {
    const b = el('button', { className: 'btn ok big' }, `▶ Weitermachen<br><span style="font-weight:400;font-size:14px">${esc(inv.label)} · ${inv.k} von ${inv.ids.length} durch</span>`);
    b.onclick = () => { invRun = true; invGo(); };
    box.append(b, el('p', { className: 'lbl' }, 'Oder neu starten'));
  }
  const scopes = invScopes();
  if (!scopes.length || !P.some(cellOf)) { box.append(el('div', { className: 'empty' }, 'Noch nichts im Regal, das man zählen könnte.')); return; }
  if (!scopes.some(([s]) => s === invScope)) invScope = 'all';
  const seg = el('div', { className: 'seg' });
  [[true, 'Nur Ungezählte'], [false, 'Alles zählen']].forEach(([v, l]) => { const b = el('button', { className: invOnlyNew === v ? 'on' : '' }, l); b.onclick = () => { invOnlyNew = v; renderInv(); }; seg.append(b); });
  const chips = el('div', { className: 'chips', style: 'margin-top:12px' });
  scopes.forEach(([s, l]) => { const b = el('button', { className: 'chip' + (invScope === s ? ' on' : ''), textContent: l }); b.onclick = () => { invScope = s; renderInv(); }; chips.append(b); });
  const list = invQueue(invScope, invOnlyNew), label = scopes.find(([s]) => s === invScope)[1] + (invOnlyNew ? ' (Ungezählte)' : '');
  const go = el('button', { className: 'btn acc' }, list.length ? `▶ ${list.length === 1 ? 'Ein Teil' : list.length + ' Teile'} zählen` : '✔ Hier ist alles gezählt');
  go.disabled = !list.length; go.onclick = () => invBegin(list, label);
  box.append(seg, chips, go);
}
function renderInvStep(box) {
  const p = invPart(), x = cellOf(p);
  box.append(el('p', { className: 'lbl' }, `${esc(inv.label)} · ${inv.k + 1} von ${inv.ids.length}`),
    el('div', { className: 'bar' }, `<i style="width:${inv.k / inv.ids.length * 100}%"></i>`));
  const head = el('div', { className: 'invhead' }), th = el('div', { className: 'thumb' + (p.image ? '' : ' none') });
  if (p.image) th.style.backgroundImage = `url("${p.image}")`; else th.textContent = catIcon(catOf(p));
  head.append(th, el('div', {}, `<div class="n">${esc(p.name)}</div><div class="slot">${whereHtml(x)}</div><div class="mut">${p.qty == null ? 'noch nicht gezählt' : `bisher ${p.qty} Stk`}</div>`));
  const num = el('div', { className: 'invnum', id: 'invnum' });
  const pad = el('div', { className: 'pad' });
  const key = (t, fn, cls = '') => { const b = el('button', { className: cls }, t); b.onclick = () => { if (!invBusy) fn(); }; pad.append(b); };
  const digit = d => { if (invNum.length < 5) invNum = String(+(invNum + d)); drawNum(); };
  '123456789'.split('').forEach(d => key(d, () => digit(d)));
  key('⌫', () => { invNum = invNum.slice(0, -1); drawNum(); }); key('0', () => digit('0'));
  key('✔', () => invNum === '' ? toast('Erst eine Zahl – oder „Weiter“', true) : invCount(+invNum), 'ok');
  const row = el('div', { className: 'row', style: 'margin:8px 0 0' });
  const act = (t, fn, dis) => { const b = el('button', { className: 'btn' }, t); b.disabled = !!dis; b.onclick = fn; row.append(b); };
  act('← Zurück', () => invMove(-1), inv.k === 0); act('Leer', () => invCount(0)); act('Weiter →', () => invMove(1));
  box.append(head, num, pad, row);
  if (SR) { const m = el('button', { className: 'btn', id: 'b-invmic', style: 'margin-top:8px' }); m.onclick = () => micOn ? micOff() : micStartUser(); box.append(m); }
  if (invLast) box.append(el('p', { className: 'mut' }, `Zuletzt: ${esc(invLast)}`));
  const later = el('button', { className: 'btn', style: 'margin-top:8px' }, 'Später weitermachen'); later.onclick = () => show('shelf'); box.append(later);
  drawNum(); drawMic();
}
function drawNum() { const n = $('#invnum'); if (n) { n.textContent = invNum || '–'; n.classList.toggle('none', !invNum); } }
function renderInvEnd(box) {
  const open = inv.ids.filter(id => !inv.done.includes(id)).map(id => P.find(p => p.id === id)).filter(Boolean);
  box.append(el('div', { className: 'empty' }, `🎉 <b>Fertig!</b><br>${inv.done.length} gezählt${open.length ? `, ${open.length} übersprungen` : ''}.`));
  if (invLast) box.append(el('p', { className: 'mut center' }, `Zuletzt: ${esc(invLast)}`));
  const label = inv.label;
  if (open.length) { const b = el('button', { className: 'btn acc' }, 'Übersprungene nochmal'); b.onclick = () => invBegin(open, label); box.append(b); }
  const back = el('button', { className: 'btn', style: 'margin-top:8px' }, '← Letztes korrigieren'); back.onclick = () => { inv.k = inv.ids.length - 1; invGo(); };
  const end = el('button', { className: 'btn', style: 'margin-top:8px' }, 'Neue Runde'); end.onclick = () => { inv = null; invStore(); startInv(); };
  box.append(back, end);
}

// ------------------------------------------------------- Sprache
const NUMW = { null: 0, ein: 1, eins: 1, eine: 1, einen: 1, einer: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20, dreißig: 30, dreissig: 30, vierzig: 40, fünfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90 };
function numWord(w) {
  for (const [word, f] of [['tausend', 1000], ['hundert', 100]]) {
    const i = w.indexOf(word); if (i < 0) continue;
    const l = w.slice(0, i), r = w.slice(i + word.length).replace(/^und(?=.)/, '');
    const a = l ? numWord(l) : 1, b = r ? numWord(r) : 0;
    return a === null || b === null || a < 1 || b >= f ? null : a * f + b;
  }
  if (Object.hasOwn(NUMW, w)) return NUMW[w];
  const m = w.match(/^(.+?)und(.+)$/); if (!m) return null;
  const e = NUMW[m[1]], z = NUMW[m[2]];
  return e >= 1 && e <= 9 && z >= 20 ? z + e : null;
}
// „sieben“, „7 Stück“, „hundert fünfzig“ → Zahl · „weiter“, „zurück“, „leer“, „nochmal“, „stopp“ → Befehl · sonst null
function parseSpoken(text) {
  const t = String(text).toLowerCase().replace(/(\d)\.(?=\d{3}(?!\d))/g, '$1').replace(/[.!?](?=\s|$)/g, '');
  const w = t.split(/\s+/).filter(x => x && !/^(stück|stücke|stk|es|sind|das|da|noch|genau|etwa|ungefähr|circa|ca|äh|ähm)$/.test(x));
  if (!w.length) return null;
  if (w.length === 1) {
    if (/^\d{1,5}$/.test(w[0])) return { n: +w[0] };
    if (/^(weiter|nächste[sr]?|überspringen)$/.test(w[0])) return { cmd: 'next' };
    if (/^(nochmal|wiederholen|was|wie|bitte)$/.test(w[0])) return { cmd: 'again' };
    if (/^(zurück|falsch|korrektur)$/.test(w[0])) return { cmd: 'back' };
    if (/^(leer|keine[rs]?|nichts|nix)$/.test(w[0])) return { n: 0 };
    if (/^(stopp|stop|pause)$/.test(w[0])) return { cmd: 'stop' };
  }
  const n = numWord(w.join(''));
  return n === null || n > 99999 ? null : { n };
}

let micOn = false, rec = null, micHeard = '';
function drawMic() {
  const b = $('#b-invmic'); if (!b) return;
  b.classList.toggle('acc', micOn);
  b.textContent = micOn ? `🔴 Höre zu … ${micHeard || '„sieben“, „weiter“, „zurück“, „leer“'}` : '🎤 Freihändig zählen';
}
function micStartUser() {
  if (!window.isSecureContext) return toast('Mikrofon gesperrt – braucht HTTPS oder die Chrome-Einstellung (README)', true);
  micOn = true; micHeard = ''; drawMic(); invSay(invPart()); micSync();
}
function micOff() { micOn = false; hush(); if (rec) rec.abort(); drawMic(); }
// Eine Aufnahme gehört immer zu genau einem Fach. So landet eine späte Antwort nie beim falschen Teil.
function micSync() {
  const p = invPart();
  if (rec) { if (!micOn || !p || rec.forId !== p.id) rec.abort(); return; }
  if (!micOn || !p || view !== 'inv' || document.hidden || speaking) return;   // nie sich selbst zuhören
  const r = rec = new SR(); r.forId = p.id; r.lang = 'de-DE'; r.interimResults = false; r.maxAlternatives = 5;
  r.onresult = e => {
    const cur = invPart();
    if (!micOn || invBusy || !cur || cur.id !== r.forId) return;
    const alts = [...e.results[0]].map(a => a.transcript), hit = alts.map(parseSpoken).find(Boolean);
    micHeard = hit ? '' : `„${alts[0]}“ nicht verstanden`; drawMic();
    if (!hit) { navigator.vibrate && navigator.vibrate([60, 60, 60]); say('Nicht verstanden.', micSync); return; }
    if (hit.cmd === 'again') return invSay(cur);
    if (hit.cmd === 'next') invMove(1); else if (hit.cmd === 'back') invMove(-1); else if (hit.cmd === 'stop') micOff(); else invCount(hit.n);
  };
  r.onerror = e => {
    if (e.error === 'aborted' || e.error === 'no-speech') return;
    micOn = false; drawMic();
    toast(/not-allowed|service-not-allowed/.test(e.error) ? 'Mikrofon gesperrt – siehe README' : e.error === 'network' ? 'Spracherkennung braucht Internet' : 'Mikrofon geht gerade nicht', true);
  };
  r.onend = () => { if (rec === r) rec = null; setTimeout(micSync, 250); };
  try { r.start(); } catch { rec = null; micOn = false; drawMic(); toast('Mikrofon geht gerade nicht', true); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (rec) rec.abort(); } else micSync(); });
