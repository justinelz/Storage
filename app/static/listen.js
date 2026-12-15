/* Smart-Regal – Stückliste (alle Fächer leuchten, abbuchen) und Einkaufsliste */

const LIST_SECONDS = 600;
let bom = null, bomStep = -1, bomUsed = false;        // bom = [{qty,text,ref,ids,exact,pick}], bomStep = Fach-für-Fach-Position
const partById = id => P.find(p => p.id === id);
const shopSearch = t => (S.shop === 'amz' ? 'https://www.amazon.de/s?k=' : 'https://de.aliexpress.com/w/wholesale-') + (S.shop === 'amz' ? encodeURIComponent(t) : encodeURIComponent(t.trim().replace(/\s+/g, '-')) + '.html');
const safeLink = u => /^https?:\/\//i.test(u || '') ? u : null;

$('#b-bom').onclick = () => show('bom');
$('#b-shop').onclick = () => show('shop');

// ------------------------------------------------------- Stückliste
$('#bomfile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('#bomtext').value = await f.text(); searchBom(); };
$('#b-bomgo').onclick = searchBom;
async function searchBom() {
  try {
    const r = await api('/api/bom', 'POST', { text: $('#bomtext').value });
    await load();
    bom = r.items.map(i => ({ ...i, pick: i.exact && i.ids.length ? i.ids[0] : null })); bomStep = -1; bomUsed = false;
    if (!bom.length) toast('Keine Teile erkannt', true);
    renderBom(); lightBom();
  } catch (e) { toast(e.message, true); }
}
const bomPicked = () => (bom || []).filter(i => partById(i.pick) && cellOf(partById(i.pick)));
function lightBom() {
  const list = bomStep >= 0 ? [bomPicked()[bomStep]] : bomPicked();
  const cells = list.filter(Boolean).flatMap(i => partById(i.pick).cells);
  if (cells.length) locate(cells, 0, { seconds: LIST_SECONDS }); else ledsOff();
}
// Was fehlt? Gleiche Teile aus mehreren Zeilen zusammenrechnen.
function bomState(i) {
  const p = partById(i.pick);
  if (!p) return i.ids.length ? ['', 'auswählen'] : ['bad', 'nicht da'];
  if (p.qty == null) return ['', 'ungezählt'];
  const need = bom.filter(x => x.pick === i.pick).reduce((s, x) => s + x.qty, 0);
  return bomUsed ? ['', `noch ${p.qty}`] : p.qty >= need ? ['ok', `${p.qty} da`] : ['bad', `nur ${p.qty} da`];
}
function renderBom() {
  const box = $('#bombox'); box.innerHTML = '';
  if (!bom || !bom.length) return;
  const ok = bomPicked();
  const card = el('div', { className: 'card' });
  card.append(el('p', { style: 'margin:0 0 8px' }, `<b>${ok.length} von ${bom.length}</b> ${bom.length === 1 ? 'Teil' : 'Teilen'} im Regal gefunden.`));
  if (ok.length) {
    const g = el('div', { className: 'grid2' });
    const all = el('button', { className: 'btn acc' }, '💡 Alle leuchten'); all.onclick = () => { bomStep = -1; lightBom(); renderBom(); };
    const st = el('button', { className: 'btn' }, bomStep < 0 ? '▶ Fach für Fach' : bomStep + 1 < ok.length ? `Weiter (${bomStep + 1} von ${ok.length})` : '✔ Das war das letzte');
    st.onclick = () => { bomStep = bomStep + 1 < ok.length ? bomStep + 1 : -1; lightBom(); renderBom(); };
    g.append(all, st); card.append(g);
    if (bomStep >= 0) card.append(el('p', { className: 'dname', style: 'margin-top:12px' }, `${ok[bomStep].qty} × ${esc(partById(ok[bomStep].pick).name)}`), el('div', { className: 'slot' }, whereHtml(cellOf(partById(ok[bomStep].pick)))));
    const counted = bom.filter(i => partById(i.pick) && partById(i.pick).qty != null);
    if (counted.length && !bomUsed) {
      let armed = false; const u = el('button', { className: 'btn', style: 'margin-top:8px' }, '− Verbrauch abbuchen');
      u.onclick = async () => {
        if (!armed) { armed = true; u.textContent = 'Wirklich abbuchen?'; return; }
        u.disabled = true;
        try { const r = await api('/api/bom/use', 'POST', { items: counted.map(i => ({ id: i.pick, qty: i.qty })) }); bomUsed = true; await load(); toast(`Bei ${r.count} ${r.count === 1 ? 'Teil' : 'Teilen'} abgebucht`); } catch (e) { toast(e.message, true); }
        renderBom();
      };
      card.append(u);
    }
  }
  const miss = bomUsed ? [] : bom.filter(i => bomState(i)[0] === 'bad');
  if (miss.length) {
    const b = el('button', { className: 'btn', style: 'margin-top:8px' }, `🛒 ${miss.length} ${miss.length === 1 ? 'fehlendes Teil' : 'fehlende Teile'} auf die Einkaufsliste`);
    b.onclick = async () => {
      const sum = new Map();      // gleiche Teile zusammenfassen, vom Bedarf den Bestand abziehen
      miss.forEach(i => { const k = i.pick || i.text; sum.set(k, (sum.get(k) || 0) + i.qty); });
      const items = [...sum].map(([k, q]) => { const p = typeof k === 'number' && partById(k); return p ? { part_id: p.id, qty: Math.max(1, q - p.qty) } : { text: k, qty: q }; });
      try { L = await api('/api/shopping', 'POST', { items }); b.disabled = true; b.textContent = '✔ Auf der Einkaufsliste'; } catch (e) { toast(e.message, true); }
    };
    card.append(b);
  }
  box.append(card);
  bom.forEach(i => {
    const p = partById(i.pick), [cls, txt] = bomState(i), d = el('div', { className: 'item' });
    d.append(el('div', { className: 'h' }, `<div><div class="n">${i.qty} × ${esc(i.text)}${i.ref ? ` <span class="mut">${esc(i.ref)}</span>` : ''}</div><div class="mut">${p ? esc(p.name) + ' · ' + whereTxt(cellOf(p)) : i.ids.length ? 'Nur Ähnliches gefunden' : 'Nicht im Regal'}</div></div><span class="badge ${cls}">${txt}</span>`));
    if (i.ids.length > 1 || (i.ids.length && !i.exact)) {
      const s = el('select');
      s.append(el('option', { value: '' }, 'Keins davon'));
      i.ids.map(partById).filter(Boolean).forEach(q => s.append(el('option', { value: q.id, textContent: `${q.name} (${q.qty ?? 'ungezählt'})` })));
      s.value = i.pick || ''; s.disabled = bomUsed;
      s.onchange = () => { i.pick = +s.value || null; bomStep = -1; lightBom(); renderBom(); };
      d.append(s);
    }
    box.append(d);
  });
}

// ------------------------------------------------------- Einkaufsliste
const addShop = async items => { try { L = await api('/api/shopping', 'POST', { items }); renderShop(); } catch (e) { toast(e.message, true); } };
const delShop = async (id, body) => { try { L = await api(`/api/shopping/${id}`, 'DELETE', body); if (body) await load(); renderShop(); } catch (e) { toast(e.message, true); } };
$('#b-shopnew').onclick = () => { const t = $('#shopnew').value.trim(); if (!t) return; $('#shopnew').value = ''; addShop([{ text: t }]); };
$('#shopnew').onkeydown = e => { if (e.key === 'Enter') $('#b-shopnew').click(); };

function renderShop() {
  const box = $('#shopbox'); box.innerHTML = '';
  const listed = new Set(L.map(i => i.part_id).filter(Boolean));
  const low = sortParts(P.filter(p => isLow(p) && !listed.has(p.id))).map(p => ({ part_id: p.id, low: true }));
  const todo = [...L.filter(i => !i.ordered), ...low], done = L.filter(i => i.ordered);
  if (!todo.length && !done.length) { box.append(el('div', { className: 'empty' }, 'Nichts zu bestellen.<br>Leere Teile und alles unter Mindestbestand (Teil → Bearbeiten) kommen von selbst hierher.')); return; }
  const title = i => i.part_id ? (partById(i.part_id) || { name: 'Gelöschtes Teil' }).name : i.text;
  if (todo.length) {
    box.append(el('p', { className: 'lbl' }, 'Zu bestellen'));
    todo.forEach(i => shopItem(box, i, title(i)));
    const c = el('button', { className: 'btn', style: 'margin-bottom:12px' }, 'Liste kopieren');
    c.onclick = () => copyText(todo.map(i => (i.qty ? i.qty + ' × ' : '') + title(i)).join('\n'));
    box.append(c);
  }
  if (done.length) { box.append(el('p', { className: 'lbl' }, 'Bestellt')); done.forEach(i => shopItem(box, i, title(i))); }
}
function shopItem(box, i, name) {
  const p = partById(i.part_id), d = el('div', { className: 'item' }), acts = el('div', { className: 'acts' });
  const info = p ? (p.qty == null ? 'ungezählt' : `${p.qty} da`) + (p.min_qty != null ? `, mindestens ${p.min_qty}` : '') : 'noch kein Fach';
  d.append(el('div', { className: 'h' }, `<div><div class="n">${i.qty ? i.qty + ' × ' : ''}${esc(name)}</div><div class="mut">${info}</div></div>`));
  const act = (t, fn) => { const b = el('button', { className: 'btn' }, t); b.onclick = () => fn(b); acts.append(b); return b; };
  if (!i.ordered) {
    acts.append(el('a', { className: 'btn acc', href: (p && safeLink((p.links || [])[0])) || shopSearch(name), target: '_blank', rel: 'noopener', textContent: 'Shop' }));
    act('Bestellt', () => addShop([p ? { part_id: p.id, ordered: 1 } : { text: i.text, ordered: 1 }]));
    if (!i.low) act('Streichen', () => delShop(i.id));
  } else {
    act('Angekommen', b => {
      if (!p || p.qty == null) { toast(p ? 'Erledigt – das Teil ist noch ungezählt' : 'Erledigt – unter „Neu“ einsortieren'); return delShop(i.id); }
      const n = el('input', { type: 'number', inputMode: 'numeric', min: 1, placeholder: 'Wie viele?', value: i.qty || '' });
      const ok = el('button', { className: 'btn ok' }, '✔ Dazubuchen'); ok.onclick = () => +n.value > 0 ? delShop(i.id, { add: +n.value }) : n.focus();
      acts.replaceChildren(n, ok); n.focus(); locate(p.cells, 0);
    });
    act('Doch nicht', async () => { try { L = await api(`/api/shopping/${i.id}`, 'PUT', { ordered: 0 }); renderShop(); } catch (e) { toast(e.message, true); } });
  }
  d.append(acts); box.append(d);
}
async function copyText(t) {
  try { if (!navigator.clipboard) throw 0; await navigator.clipboard.writeText(t); }
  catch { const a = el('textarea', { value: t }); document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); }   // ohne HTTPS
  toast('Kopiert');
}

// ------------------------------------------------------- Was kann ich bauen?
// Kostenlos: Die App baut nur die Frage, beantworten lässt man sie im eigenen Claude.
$('#b-ideas').onclick = () => show('ideas');
['#id-time', '#id-buy'].forEach(s => $$(s + ' button').forEach(b => b.onclick = () => $$(s + ' button').forEach(x => x.classList.toggle('on', x === b))));
const ideaParts = () => sortParts(P.filter(p => p.qty !== 0));
function renderIdeas() {
  const n = ideaParts().length, few = n < 15;
  $('#id-info').textContent = n ? `${n} ${n === 1 ? 'Teil' : 'Teile'} aus dem Regal kommen mit in die Frage.${few ? ' Mit mehr einsortierten Teilen werden die Ideen besser.' : ''}` : 'Im Regal ist noch nichts. Erst einsortieren, dann gibt es Ideen.';
  $('#b-idgo').disabled = $('#b-idcopy').disabled = !n;
}
function ideaText() {
  const by = {}; ideaParts().forEach(p => (by[catLabel(catOf(p))] ||= []).push(p.name + (p.qty == null ? '' : ` (${p.qty} Stück)`)));
  const pick = s => $(s + ' .on').dataset.v, wish = $('#id-wish').value.trim();
  return `Ich habe ein Regal mit Elektronik-Teilen und suche Bastelprojekte. Schlag mir 5 verschiedene vor, die zu meinem Bestand passen.

Aufwand: ${pick('#id-time')}
Zukaufen: ${pick('#id-buy')}
${wish ? `Worauf ich Lust habe: ${wish}\n` : ''}Werkzeug zum Löten und ein 3D-Drucker sind da.

Schreib zu jedem Projekt kurz: was es kann, was daran Spaß macht, wie schwer es ist und was ich zukaufen müsste. Sei ehrlich, wenn etwas mit meinen Teilen nicht gut geht. Keine Schaltungen direkt an 230 V.
Häng an jedes Projekt eine Stückliste als Codeblock an, eine Zeile pro Teil, genau in der Form „3x Widerstand 10k“. Nimm für vorhandene Teile die Namen aus meiner Liste.

Mein Bestand (ohne Zahl = da, aber nicht gezählt):
${Object.entries(by).map(([c, l]) => `${c}: ${l.join('; ')}`).join('\n')}`;
}
$('#b-idcopy').onclick = () => copyText(ideaText());
$('#b-idgo').onclick = () => { copyText(ideaText()); window.open('https://claude.ai/new', '_blank', 'noopener'); };

// ------------------------------------------------------- Lücken: Teile, denen noch etwas fehlt
const GAPS = [
  ['qty', 'ohne Menge', p => p.qty == null],
  ['img', 'ohne Bild', p => !p.image],
  ['val', 'ohne Wert', p => VALCATS.has(catOf(p)) && !isFinite(sortValue(p))],
  ['link', 'ohne Shop-Link', p => !(p.links || []).length],
  ['cell', 'ohne Fach', p => !cellOf(p)],
];
let gapSel = null;
const gapsOf = p => GAPS.filter(g => g[2](p));
$('#b-gaps').onclick = () => show('gaps');
function renderGaps() {
  const f = $('#gapfilter'); f.innerHTML = '';
  const all = P.filter(p => gapsOf(p).length);
  const chip = (id, l, n) => { const b = el('button', { className: 'chip' + (gapSel === id ? ' on' : '') }, `${l} · ${n}`); b.disabled = !n && gapSel !== id; b.onclick = () => { gapSel = id; renderGaps(); }; f.append(b); };
  chip(null, 'Alle', all.length);
  GAPS.forEach(([id, l, t]) => chip(id, l, P.filter(t).length));
  const g = GAPS.find(x => x[0] === gapSel);
  const list = sortParts(g ? P.filter(g[2]) : all);
  const box = $('#gapbox'); box.innerHTML = '';
  if (!list.length) { box.append(el('div', { className: 'empty' }, '🎉 Hier fehlt nichts.')); return; }
  const lit = list.map(cellOf).filter(Boolean);
  if (lit.length > 1) { const b = el('button', { className: 'btn', style: 'margin-bottom:8px' }, `💡 Alle ${lit.length} Fächer leuchten`); b.onclick = () => { locate(lit, 0, { seconds: 120 }); toast(`${lit.length} Fächer leuchten`); }; box.append(b); }
  if (gapSel === 'img') { const b = el('button', { className: 'btn ok', style: 'margin-bottom:8px' }, '📷 Bilder nachholen'); b.onclick = () => show('pics'); box.append(b); }
  if (gapSel === 'qty') { const b = el('button', { className: 'btn ok', style: 'margin-bottom:8px' }, '🔢 Jetzt zählen'); b.onclick = () => $('#b-count').onclick(); box.append(b); }
  list.slice(0, 150).forEach(p => {
    const r = resultRow(p);
    r.querySelector('.t').append(el('div', { className: 'gaptags' }, gapsOf(p).map(([, l]) => `<span>${l}</span>`).join('')));
    box.append(r);
  });
  if (list.length > 150) box.append(el('p', { className: 'mut center' }, `… und ${list.length - 150} weitere`));
}

// ------------------------------------------------------- Bilder nachholen
// Läuft im Browser (Wikimedia sperrt Anfragen vom Server/aus der Cloud). Teil für Teil: Treffer zeigen,
// erstes vorausgewählt, Übernehmen → Bild landet über /api/fetch-image auf dem Pi. Gleicher Suchbegriff = gleiches Bild.
const PIC_DE = { zugfeder: 'extension spring', druckfeder: 'compression spring', kippschalter: 'toggle switch', taster: 'tactile switch',
  schiebeschalter: 'slide switch', lautsprecher: 'loudspeaker', kugellager: 'ball bearing', kabelbinder: 'cable tie', krokodilklemme: 'crocodile clip',
  breadboard: 'breadboard', pinzette: 'tweezers', magnet: 'neodymium magnet', kupferlackdraht: 'magnet wire', lochraster: 'perfboard',
  kupferplatine: 'copper clad board', fotowiderst: 'photoresistor', isolierband: 'electrical tape', klebeband: 'double-sided tape', batterie: 'AA battery',
  schrumpfschlauch: 'heat shrink tubing', jumper: 'jumper wire', stiftleiste: 'pin header', buchsenleiste: 'female header', summer: 'piezo buzzer', relais: 'relay' };
function picQuery(p) {
  const c = catById(catOf(p)), n = String(p.name).replace(/\(.*?\)/g, ' '), low = n.toLowerCase();
  const de = Object.keys(PIC_DE).find(k => low.includes(k));
  if (de) return PIC_DE[de];
  if (c && c.en && VALCATS.has(c.id)) return c.en;      // Widerstand 10k → „resistor“, ein Bild für alle
  const codes = (n.match(/[A-Za-z]*\d+[A-Za-z0-9\-]*|[A-Z]{2,}[A-Za-z0-9\-]*/g) || []).filter(t => /[A-Za-z]/.test(t) && t.length > 2 && !/^\d+(mm|cm|m|v|a|w|pol|x)$/i.test(t));
  if (codes.length) return codes.slice(0, 2).join(' ');
  return (c && c.en) || n.trim();
}
const PIC_KEY = 'regal-bilder';
let pic = null, picQ = '', picUrls = [], picSel = null, picBusy = false, picSeq = 0;   // pic = {ids, k, q:{id:Suchbegriff}}
const picPart = () => pic && P.find(p => p.id === pic.ids[pic.k]);
const picStore = () => { try { localStorage.setItem(PIC_KEY, JSON.stringify(pic)); } catch { } };
const qOf = p => (pic.q && pic.q[p.id]) || picQuery(p);
function startPics() {
  let old = null; try { old = JSON.parse(localStorage.getItem(PIC_KEY)); } catch { }
  const todo = sortParts(P.filter(p => !p.image && cellOf(p)));
  if (old && Array.isArray(old.ids)) {           // weitermachen: nur Teile, die immer noch kein Bild haben
    const keep = new Set(todo.map(p => p.id));
    pic = { ids: old.ids.filter(id => keep.has(id)), k: 0, q: old.q || {} };
    todo.forEach(p => { if (!pic.ids.includes(p.id)) pic.ids.push(p.id); });
    const skipped = old.ids.slice(0, old.k).filter(id => keep.has(id));      // Übersprungene ans Ende
    pic.ids = [...pic.ids.filter(id => !skipped.includes(id)), ...skipped];
  } else pic = { ids: todo.map(p => p.id), k: 0, q: {} };
  picStore(); picShow();
}
function picShow() {
  const p = picPart();
  picUrls = []; picSel = null; picQ = p ? qOf(p) : '';
  if (p && cellOf(p)) locate(p.cells, 0, { seconds: 600 });
  renderPics(); if (p) picSearch();
}
async function picSearch() {
  const q = picQ, seq = ++picSeq;
  if (!imgCache[q]) { const r = await Promise.allSettled([commons(q), openverse(q)]); imgCache[q] = r.flatMap(x => x.status === 'fulfilled' ? x.value : []); }
  if (seq !== picSeq) return;
  picUrls = [...new Set(imgCache[q])].slice(0, 8); picSel = picUrls[0] || null; renderPics();
}
const picSame = p => pic.ids.slice(pic.k).map(id => P.find(x => x.id === id)).filter(x => x && !x.image && qOf(x) === qOf(p));
async function picSave(path, parts) {
  for (const x of parts) { const r = await api(`/api/parts/${x.id}`, 'PUT', { image: path }); Object.assign(x, r); }
  const done = new Set(parts.map(x => x.id));
  const cur = pic.ids[pic.k];
  pic.ids = pic.ids.filter((id, i) => i < pic.k || !done.has(id) || id === cur);   // gleiche weiter hinten rausnehmen
  pic.k++; picStore();
  toast(parts.length > 1 ? `Bild für ${parts.length} Teile gespeichert` : 'Bild gespeichert'); picShow();
}
async function picTake(all) {
  const p = picPart(); if (!p || !picSel || picBusy) return;
  picBusy = true; renderPics();
  try { const r = await api('/api/fetch-image', 'POST', { url: picSel }); await picSave(r.path, all ? picSame(p) : [p]); }
  catch (e) { toast(e.message, true); }
  picBusy = false; renderPics();
}
function renderPics() {
  const box = $('#picbox'); box.innerHTML = '';
  const p = picPart();
  if (!p) {
    const left = P.filter(x => !x.image && cellOf(x)).length;
    box.append(el('div', { className: 'empty' }, left ? `Runde fertig. ${left} Teile sind noch ohne Bild (übersprungen).` : '🎉 Alle Teile haben ein Bild.'));
    if (left) { const b = el('button', { className: 'btn acc' }, 'Übersprungene nochmal'); b.onclick = () => { localStorage.removeItem(PIC_KEY); startPics(); }; box.append(b); }
    ledsOff(); return;
  }
  const x = cellOf(p), same = picSame(p);
  box.append(el('p', { className: 'lbl' }, `${pic.k + 1} von ${pic.ids.length}`), el('div', { className: 'bar' }, `<i style="width:${pic.k / pic.ids.length * 100}%"></i>`));
  box.append(el('div', {}, `<div class="dname" style="margin:0">${esc(p.name)}</div><div class="slot">${whereHtml(x)}</div>`));
  const row = el('div', { className: 'row', style: 'margin:10px 0 0' });
  const qi = el('input', { value: picQ, enterkeyhint: 'search' }), qs = el('button', { className: 'btn', style: 'flex:0 0 auto;width:auto' }, '🔍');
  const go = () => { picQ = qi.value.trim() || picQuery(p); pic.q[p.id] = picQ; picStore(); picUrls = []; picSel = null; renderPics(); picSearch(); };
  qs.onclick = go; qi.onkeydown = e => { if (e.key === 'Enter') { qi.blur(); go(); } };
  row.append(qi, qs); box.append(row);
  const pics = el('div', { className: 'pics wrap' });
  if (!picUrls.length) pics.append(el('p', { className: 'mut' }, picSeq && imgCache[picQ] ? 'Nichts gefunden – anderen Suchbegriff probieren oder Foto machen.' : 'Suche Bilder …'));
  picUrls.forEach(u => {
    const im = el('img', { src: u, loading: 'lazy', referrerPolicy: 'no-referrer', className: u === picSel ? 'on' : '' });
    im.onerror = () => { picUrls = picUrls.filter(v => v !== u); if (picSel === u) picSel = picUrls[0] || null; renderPics(); };
    im.onclick = () => { picSel = u; renderPics(); };
    pics.append(im);
  });
  box.append(pics);
  const take = el('button', { className: 'btn ok', style: 'margin-top:8px' }, picBusy ? 'Speichere …' : '✔ Übernehmen');
  take.disabled = !picSel || picBusy; take.onclick = () => picTake(false); box.append(take);
  if (same.length > 1) {
    const b = el('button', { className: 'btn acc', style: 'margin-top:8px' }, `✔ Für alle ${same.length} mit „${esc(picQ)}“`);
    b.disabled = !picSel || picBusy; b.onclick = () => picTake(true); box.append(b);
  }
  const g = el('div', { className: 'grid2', style: 'margin-top:8px' });
  const cam = el('label', { className: 'btn' }, '📷 Eigenes Foto'), fi = el('input', { type: 'file', accept: 'image/*', capture: 'environment', className: 'hidden' });
  cam.append(fi);
  fi.onchange = async () => {
    if (!fi.files[0] || picBusy) return; picBusy = true; renderPics();
    try { await picSave(await uploadBlob(await shrink(fi.files[0], 900)), [p]); } catch (e) { toast(e.message, true); }
    picBusy = false; renderPics();
  };
  const skip = el('button', { className: 'btn' }, 'Überspringen →'); skip.onclick = () => { pic.k++; picStore(); picShow(); };
  g.append(cam, skip); box.append(g);
  const later = el('button', { className: 'btn', style: 'margin-top:8px' }, 'Später weitermachen'); later.onclick = () => show('gaps'); box.append(later);
}
