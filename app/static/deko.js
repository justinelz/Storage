/* Smart-Regal – Deko: An/Aus, Helligkeit, Animation (WLED-Presets), Uhr, Meldungen */

const pickOn = (box, v) => $$(box + ' button').forEach(b => b.classList.toggle('on', b.dataset.v === String(v)));

async function renderDeko() {
  pickOn('#ck-mode', S.clock_mode); pickOn('#ck-layout', S.clock_layout); pickOn('#ck-style', S.clock_style);
  $('#ck-kurz').classList.toggle('hidden', S.clock_mode !== 'kurz');
  $('#ck-every').value = S.clock_every; $('#ck-sec').value = S.clock_seconds; $('#ck-color').value = '#' + S.clock_color; $('#ck-color2').value = '#' + (S.clock_color2 || S.clock_color);
  $('#ck-dim').value = S.clock_dim; $('#ck-dimrow').classList.toggle('hidden', S.clock_style !== 'dimm');
  $('#ck-colors').classList.toggle('hidden', S.clock_style === 'stanz');
  renderTimer();
  let d;
  try { d = await api('/api/deko'); } catch (e) { $('#dk-err').textContent = e.message; return; }
  $('#dk-err').textContent = d.error || '';
  pickOn('#dk-on', d.on ? 1 : 0);
  $('#dk-bri').value = d.bri || 128;
  const box = $('#dk-presets'); box.innerHTML = '';
  const names = d.presets.map(p => p.name);
  d.presets.forEach(p => {
    const twice = names.indexOf(p.name) !== names.lastIndexOf(p.name);
    const b = el('button', { className: 'chip' + (d.on && p.id === d.preset ? ' on' : ''), textContent: p.name + (twice ? ` (${p.id})` : '') });
    b.onclick = () => setDeko({ preset: p.id }); box.append(b);
  });
  if (!d.presets.length) box.append(el('span', { className: 'mut' }, 'Keine Presets in WLED gefunden.'));
  const al = $('#dk-alerts'); al.innerHTML = '';
  Object.entries(d.alerts).forEach(([id, l]) => { const b = el('button', { className: 'chip', textContent: l }); b.onclick = () => api('/api/alert', 'POST', { name: id }).then(() => toast('Läuft 20 Sekunden')).catch(e => toast(e.message, true)); al.append(b); });
}
async function setDeko(body) {
  try { await api('/api/deko', 'POST', body); } catch (e) { toast(e.message, true); }
  setTimeout(() => { if (view === 'deko') renderDeko(); }, 500);       // WLED lädt Presets leicht verzögert
}
$$('#dk-on button').forEach(b => b.onclick = () => setDeko({ on: b.dataset.v === '1' }));
$('#dk-bri').onchange = () => setDeko({ bri: +$('#dk-bri').value });

const setClock = upd => saveSetting(upd).then(() => { if (view === 'deko') renderDeko(); });
[['#ck-mode', 'clock_mode'], ['#ck-layout', 'clock_layout'], ['#ck-style', 'clock_style']].forEach(([box, key]) =>
  $$(box + ' button').forEach(b => b.onclick = () => setClock({ [key]: b.dataset.v })));
$('#ck-every').onchange = () => setClock({ clock_every: +$('#ck-every').value });
$('#ck-sec').onchange = () => setClock({ clock_seconds: +$('#ck-sec').value });
$('#ck-dim').onchange = () => setClock({ clock_dim: +$('#ck-dim').value });
[['#ck-color', 'clock_color'], ['#ck-color2', 'clock_color2']].forEach(([id, key]) => $(id).onchange = () => setClock({ [key]: $(id).value.slice(1).toUpperCase() }));

// ------------------------------------------------------- Timer & Sonnenaufgang
let tmEnd = 0, tmPoll = null;
const cmd = async (name, arg) => { try { drawTimer(await api('/api/command', 'POST', { name, arg: String(arg) })); } catch (e) { toast(e.message, true); } };
[3, 5, 10, 15, 30, 60].forEach(m => { const b = el('button', { className: 'chip' }, m + ' min'); b.onclick = () => cmd('timer', m); $('#tm-chips').append(b); });
$('#b-tmgo').onclick = () => { const m = +$('#tm-min').value; if (m > 0) cmd('timer', m); else $('#tm-min').focus(); };
$('#b-tmstop').onclick = () => cmd('timer', 'aus');
$$('[data-sun]').forEach(b => b.onclick = () => cmd('sonnenaufgang', b.dataset.sun));
$('#b-sunstop').onclick = () => cmd('sonnenaufgang', 'aus');
function drawTimer(st) {
  tmEnd = st.timer ? Date.now() + st.timer.left * 1000 : 0;
  $('#tm-run').classList.toggle('hidden', !st.timer); $('#tm-set').classList.toggle('hidden', !!st.timer);
  $('#b-sunstop').classList.toggle('hidden', !st.sunrise);
  tmTick();
}
function tmTick() { const s = Math.max(0, Math.round((tmEnd - Date.now()) / 1000)), h = Math.floor(s / 3600), p = n => String(n).padStart(2, '0'); $('#tm-left').textContent = (h ? h + ':' + p(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + p(s % 60); }
function renderTimer() {
  clearInterval(tmPoll); let n = 0;
  const get = () => api('/api/status').then(drawTimer).catch(() => { });
  get();
  tmPoll = setInterval(() => { if (view !== 'deko') return clearInterval(tmPoll); if (document.hidden) return; if (++n % 5 === 0 || (tmEnd && Date.now() > tmEnd)) get(); else tmTick(); }, 1000);
}
