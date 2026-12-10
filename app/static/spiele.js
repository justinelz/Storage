/* Smart-Regal – Spiele: Das Regal ist der Bildschirm, das Handy der Controller.
   Das Spiel läuft hier im Browser, jedes Bild geht an den Server (/api/game). */

const GW = 16, GH = 18, OFF = '000000';
let game = null, gameGen = null, gameDirty = false, gameSending = false, gameLast = 0, gameTick = null, gameCtx = null;

// Rekorde liegen auf dem Server (/data/highscores.json), damit sie auf jedem Gerät gleich sind.
// localStorage ist nur der Zwischenspeicher, falls der Pi gerade nicht antwortet.
const HS = {};   // id → {score, date}
const lsBest = id => { try { return +localStorage.getItem('regal-best-' + id) || 0; } catch { return 0; } };
const best = id => Math.max((HS[id] || {}).score || 0, lsBest(id));
const bestTxt = id => { const b = best(id), d = (HS[id] || {}).score === b && HS[id].date; return b + (d ? ` · ${+d.slice(8)}. ${+d.slice(5, 7)}.` : ''); };
function mergeScores(sc) { Object.entries(sc || {}).forEach(([id, v]) => { if (v && v.score >= ((HS[id] || {}).score || 0)) HS[id] = v; try { if (v.score > lsBest(id)) localStorage.setItem('regal-best-' + id, v.score); } catch {} }); }
const postScore = (id, score) => fetch('/api/highscores', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: id, score }) }).then(r => r.json());
async function loadScores() {
  try {
    mergeScores((await api('/api/highscores')).scores);
    for (const id of ['snake', 'tetris']) if (lsBest(id) > ((HS[id] || {}).score || 0)) mergeScores((await postScore(id, lsBest(id))).scores);   // alte Rekorde aus dem Browser übernehmen
  } catch {}
  if (view === 'game' && !game) drawGameUi();
}
// Punkte sichern – beim Verlieren, aber auch beim Abbrechen, Pausieren und Schließen. Gibt zurück, ob es ein Rekord ist.
function saveScore(g) {
  if (!g || g.noScore || !g.score || g.score <= (g.saved || 0)) return !!g?.record;
  g.saved = g.score;
  const rec = g.score > best(g.id);
  if (rec) { HS[g.id] = { score: g.score, date: new Date().toISOString().slice(0, 10) }; try { localStorage.setItem('regal-best-' + g.id, g.score); } catch {} }
  postScore(g.id, g.score).then(j => mergeScores(j.scores)).catch(() => {});
  return rec;
}
const blank = () => Array(GW * GH).fill(OFF);
const rnd = n => Math.floor(Math.random() * n);

// ------------------------------------------------------- Snake (durch die Wand geht's auf der anderen Seite weiter)
function Snake() {
  const g = { id: 'snake', name: 'Snake', score: 0, over: false };
  let body = [[7, 12], [7, 13], [7, 14]], dir = [0, -1], queue = [], food;
  const place = () => { const free = []; for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (!body.some(b => b[0] === x && b[1] === y)) free.push([x, y]); food = free[rnd(free.length)]; };
  place();
  g.delay = () => Math.max(110, 240 - g.score * 4);
  g.key = k => { const d = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[k], l = queue[queue.length - 1] || dir; if (d && queue.length < 3 && (d[0] !== -l[0] || d[1] !== -l[1]) && (d[0] !== l[0] || d[1] !== l[1])) queue.push(d); };
  g.step = () => {
    dir = queue.shift() || dir;
    const h = [(body[0][0] + dir[0] + GW) % GW, (body[0][1] + dir[1] + GH) % GH], eat = food && h[0] === food[0] && h[1] === food[1];
    if (!eat) body.pop();
    if (body.some(b => b[0] === h[0] && b[1] === h[1])) { g.over = true; return; }
    body.unshift(h);
    if (eat) { g.score++; place(); if (!food) g.over = true; buzz(30); }
  };
  g.draw = () => {
    const p = blank();
    body.forEach(([x, y], i) => p[y * GW + x] = i ? '00' + Math.max(50, 190 - i * 6).toString(16).padStart(2, '0').toUpperCase() + '20' : 'C0FF40');
    if (food) p[food[1] * GW + food[0]] = 'FF0020';
    return p;
  };
  return g;
}

// ------------------------------------------------------- Tetris (10 breit, mittig)
const SHAPES = [['00E0FF', [[0, 1], [1, 1], [2, 1], [3, 1]], 4], ['FFD000', [[0, 0], [1, 0], [0, 1], [1, 1]], 2], ['B000FF', [[1, 0], [0, 1], [1, 1], [2, 1]], 3],
  ['00FF30', [[1, 0], [2, 0], [0, 1], [1, 1]], 3], ['FF0020', [[0, 0], [1, 0], [1, 1], [2, 1]], 3], ['0040FF', [[0, 0], [0, 1], [1, 1], [2, 1]], 3], ['FF6000', [[2, 0], [0, 1], [1, 1], [2, 1]], 3]];
function Tetris() {
  const W = 10, X0 = 3, g = { id: 'tetris', name: 'Tetris', score: 0, over: false };
  const grid = Array.from({ length: GH }, () => Array(W).fill(null));
  let bag = [], cur, next, lines = 0;
  const draw1 = () => { if (!bag.length) { bag = [0, 1, 2, 3, 4, 5, 6]; for (let i = 6; i; i--) { const j = rnd(i + 1); [bag[i], bag[j]] = [bag[j], bag[i]]; } } return bag.pop(); };
  const hit = (c, x, y) => c.some(([a, b]) => a + x < 0 || a + x >= W || b + y >= GH || (b + y >= 0 && grid[b + y][a + x]));
  const spawn = () => { const n = next ?? draw1(); next = draw1(); const [col, cells, size] = SHAPES[n]; cur = { col, cells, size, x: Math.floor((W - size) / 2), y: 0 }; if (hit(cur.cells, cur.x, cur.y)) g.over = true; };
  const lock = () => {
    cur.cells.forEach(([a, b]) => { grid[b + cur.y][a + cur.x] = cur.col; });
    let n = 0;
    for (let y = GH - 1; y >= 0; y--) if (grid[y].every(Boolean)) { grid.splice(y, 1); n++; }
    for (let i = 0; i < n; i++) grid.unshift(Array(W).fill(null));
    if (n) { lines += n; g.score += [0, 1, 3, 5, 8][n] * 10; buzz(n > 3 ? [60, 40, 120] : 40); }
    spawn();
  };
  spawn();
  g.delay = () => Math.max(130, 700 - Math.floor(lines / 5) * 70);
  g.step = () => { if (hit(cur.cells, cur.x, cur.y + 1)) lock(); else cur.y++; };
  g.key = k => {
    if (k === 'left' && !hit(cur.cells, cur.x - 1, cur.y)) cur.x--;
    if (k === 'right' && !hit(cur.cells, cur.x + 1, cur.y)) cur.x++;
    if (k === 'down') { g.step(); return 'restart'; }
    if (k === 'drop') { while (!hit(cur.cells, cur.x, cur.y + 1)) cur.y++; lock(); return 'restart'; }
    if (k === 'up') { const r = cur.cells.map(([a, b]) => [cur.size - 1 - b, a]); for (const dx of [0, -1, 1, -2, 2]) if (!hit(r, cur.x + dx, cur.y)) { cur.cells = r; cur.x += dx; break; } }
  };
  g.draw = () => {
    const p = blank();
    for (let y = 0; y < GH; y++) { p[y * GW + X0 - 1] = p[y * GW + X0 + W] = '202028'; grid[y].forEach((c, x) => { if (c) p[y * GW + X0 + x] = c; }); }
    cur.cells.forEach(([a, b]) => { if (b + cur.y >= 0) p[(b + cur.y) * GW + X0 + a + cur.x] = cur.col; });
    return p;
  };
  g.next = () => SHAPES[next];
  return g;
}


// ------------------------------------------------------- Pong (unten du, oben das Regal oder ein zweites Handy)
// Spielfeld sind die Reihen 0–16, Reihe 17 (die großen Fächer unten) bleibt dunkel.
function Pong(duo) {
  const W = GW, PH = 17, PW = 4, MAX = W - PW, WIN = 7;
  const g = { id: duo ? 'pong2' : 'pong', make: () => Pong(duo), name: duo ? 'Pong zu zweit' : 'Pong', score: 0, over: false, noScore: true, duo, waiting: duo };
  const sc = [0, 0];                 // [unten (du), oben]
  let p1 = 6, p2 = 6, bx, by, vx, vy, hits, pause = 0, cpuSlow = 0;
  const serve = toTop => { bx = 6 + rnd(4); by = toTop ? 9 : 7; vx = rnd(2) ? 1 : -1; vy = toTop ? -1 : 1; hits = 0; pause = 8; };
  serve(rnd(2));
  g.delay = () => pause ? 120 : Math.max(60, 150 - hits * 6);
  g.move = x => { p1 = Math.max(0, Math.min(MAX, x)); };
  g.key = k => { if (k === 'left') g.move(p1 - 1); if (k === 'right') g.move(p1 + 1); };
  g.pos = () => p1 / MAX;
  const on = (x, p) => x >= p && x < p + PW;
  const bounce = p => { const o = bx + vx - p; vx = o <= 0 ? -1 : o >= PW - 1 ? 1 : vx || (rnd(2) ? 1 : -1); if (o === 1 || o === 2) vx = rnd(3) ? vx : 0; hits++; buzz(15); };
  const point = top => {
    sc[top ? 1 : 0]++; g.score = sc[0]; buzz(top ? [80, 40, 80] : 40);
    if (sc[0] >= WIN || sc[1] >= WIN) { g.over = true; g.won = sc[0] > sc[1]; return; }
    serve(!top);
  };
  g.step = () => {
    if (g.waiting) return;
    if (!duo && ++cpuSlow % (hits > 8 ? 1 : 2) === 0) {          // Regal-Gegner: läuft dem Ball hinterher, nicht perfekt
      const want = vy < 0 ? bx - 1 - rnd(2) + (vx > 0 ? 1 : 0) : 6;
      if (rnd(10) < 9) p2 += Math.sign(want - p2);
      p2 = Math.max(0, Math.min(MAX, p2));
    }
    if (pause) { pause--; return; }
    if (bx + vx < 0 || bx + vx >= W) vx = -vx;
    if (by + vy === PH - 1) { if (on(bx + vx, p1) || on(bx, p1)) { bounce(p1); vy = -1; if (bx + vx < 0 || bx + vx >= W) vx = -vx; } else { bx += vx; by += vy; return point(true); } }
    else if (by + vy === 0) { if (on(bx + vx, p2) || on(bx, p2)) { bounce(p2); vy = 1; if (bx + vx < 0 || bx + vx >= W) vx = -vx; } else { bx += vx; by += vy; return point(false); } }
    bx += vx; by += vy;
  };
  g.draw = () => {
    const p = blank();
    if (pause || g.over || g.waiting) {                            // Spielstand als Punkte: oben rot, unten grün
      for (let i = 0; i < sc[1]; i++) p[3 * GW + 1 + i * 2] = 'FF3000';
      for (let i = 0; i < sc[0]; i++) p[13 * GW + 1 + i * 2] = '00FF40';
    }
    for (let i = 0; i < PW; i++) { p[(PH - 1) * GW + p1 + i] = '00FF40'; p[p2 + i] = g.waiting ? '401000' : 'FF3000'; }
    if (!g.over && !g.waiting && (!pause || pause % 2)) p[by * GW + bx] = 'FFFFFF';
    return p;
  };
  g.badge = () => `${sc[0]} : ${sc[1]}`;
  g.overText = () => `<b>${g.won ? 'Gewonnen!' : duo ? 'Oben hat gewonnen.' : 'Das Regal hat gewonnen.'}</b> ${sc[0]} : ${sc[1]}`;
  if (duo) {
    g.netOut = () => ({ score: [sc[0], sc[1]], over: g.over, paused: !!g.paused, win: WIN });
    g.net = st => {
      if (!st) return;
      p2 = Math.round((st.pos ?? 0.5) * MAX);
      if (g.waiting && st.joined) { g.waiting = false; serve(rnd(2)); buzz([30, 30, 30]); drawGameUi(); }
    };
  }
  return g;
}

// Zweites Handy bei „Pong zu zweit“: schickt nur die eigene Schlägerposition, das Spiel läuft auf dem ersten.
let guest = null;
function joinPong() {
  stopGame();
  guest = { pos: 0.5, sending: false, dirty: true, st: null, beat: setInterval(() => { guest && (guest.dirty = true, guestSend()); }, 2000) };
  keepAwake(true); guestSend(); drawGameUi();
}
function leaveGuest() { if (!guest) return; clearInterval(guest.beat); guest = null; keepAwake(false); }
async function guestSend() {
  const me = guest; if (!me || me.sending) return;
  me.sending = true;
  while (guest === me && me.dirty) {
    me.dirty = false;
    try { me.st = await api('/api/pong', 'POST', { pos: me.pos }); } catch (e) { me.st = { open: false, msg: e.message }; }
    if (guest === me) guestUi();
  }
  me.sending = false;
}
function guestMove(p) { if (!guest) return; const v = Math.max(0, Math.min(1, p)); if (v === guest.pos) return; guest.pos = v; guest.dirty = true; guestSend(); guestUi(); }
function guestUi() {
  const st = guest && guest.st, s = $('#guestscore'), m = $('#guestmsg'), k = $('#guestknob');
  if (k) k.style.left = (guest.pos * 75) + '%';
  if (!st) return;
  if (s && st.score) s.textContent = `${st.score[1]} : ${st.score[0]}`;
  if (m) m.innerHTML = !st.open ? '<b>Kein Spiel offen.</b> ' + esc(st.msg || 'Das erste Handy hat Pong beendet.') : st.over ? (st.score[1] > st.score[0] ? '<b>Du hast gewonnen! 🎉</b>' : '<b>Unten hat gewonnen.</b>') : st.paused ? 'Pause' : 'Du spielst oben (rot). Wisch hier unten hin und her.';
}

// ------------------------------------------------------- Ablauf
const buzz = x => navigator.vibrate && navigator.vibrate(x);
$('#b-games').onclick = () => show('game');
$('#b-gamex').onclick = () => show('deko');
let pongOpen = false;
function renderGame() { stopGame(); pongOpen = false; drawGameUi(); loadScores(); api('/api/pong').then(st => { pongOpen = st.open && !st.joined; if (view === 'game' && !game && !guest && pongOpen) drawGameUi(); }).catch(() => {}); }
function stopGame() {
  clearTimeout(gameTick); gameTick = null; keepAwake(false); saveScore(game); leaveGuest();
  if (game && game.netOut) api('/api/pong', 'POST', { open: false }).catch(() => {});
  if (gameGen !== null) ledsOff();
  game = null; gameGen = null; gameDirty = false;
}
function startGame(make) {
  clearTimeout(gameTick); saveScore(game);
  game = make(); game.paused = false; gameGen = null;
  keepAwake(true); drawGameUi(); pushFrame(true); gameLoop();
}
function gameLoop() {
  clearTimeout(gameTick);
  if (!game || game.paused || game.over) return;
  gameTick = setTimeout(() => { game.step(); afterMove(); gameLoop(); }, game.delay());
}
function afterMove() {
  if (game.over) { clearTimeout(gameTick); game.record = saveScore(game) || game.record; buzz([100, 60, 200]); drawGameUi(); }
  pushFrame(true);
}
function gameKey(k) {
  if (!game || game.over) return;
  if (game.paused) return pauseGame();
  const r = game.key(k); afterMove(); if (r === 'restart') gameLoop();
}
function pauseGame(msg) { if (!game || game.over) return; game.paused = !game.paused; if (game.paused) game.record = saveScore(game) || game.record; game.msg = msg || ''; drawGameUi(); pushFrame(true); gameLoop(); }

// Immer nur ein Bild unterwegs. Kommt das WLAN nicht hinterher, wird gleich das neueste geschickt.
async function pushFrame(changed) {
  if (!game) return;
  const px = game.draw(); paintBoard(px);
  if (changed) gameDirty = true;
  if (gameSending) return;
  gameSending = true;
  while (game && gameDirty) {
    gameDirty = false; const me = game;
    try {
      const r = await api('/api/game', 'POST', { px: game.draw().join(''), gen: gameGen, pong: game.netOut && game.netOut() });
      if (game === me) { gameGen = r.gen; gameLast = Date.now(); if (game.net) game.net(r.pong); } else if (!game) ledsOff();
    } catch (e) {
      if (game === me) { gameGen = null; gameDirty = false; if (!game.paused && !game.over) pauseGame(e.message === 'Unterbrochen' ? 'Das Regal hat kurz etwas anderes gezeigt.' : e.message); }
      break;
    }
  }
  gameSending = false;
}
setInterval(() => { if (game && gameGen !== null && !document.hidden && Date.now() - gameLast > 3500) pushFrame(true); }, 1000);   // Regal wachhalten
document.addEventListener('visibilitychange', () => { if (document.hidden && game && !game.paused) pauseGame(); });
window.addEventListener('pagehide', () => saveScore(game));

function paintBoard(px) {
  const cv = $('#gameboard'); if (!cv) return;
  const c = gameCtx || (gameCtx = cv.getContext('2d')), s = 20;
  c.fillStyle = '#0b0e12'; c.fillRect(0, 0, cv.width, cv.height);
  px.forEach((v, i) => { c.fillStyle = v === OFF ? '#171c23' : '#' + v; c.fillRect(i % GW * s * 1.25 + 1, Math.floor(i / GW) * s + 1, s * 1.25 - 2, s - 2); });
  if (game && game.next) { const [col, cells] = game.next(); c.fillStyle = '#' + col; cells.forEach(([a, b]) => c.fillRect(350 + a * 11, 8 + b * 9, 10, 8)); }
}
function drawGameUi() {
  const box = $('#gamebox'); box.innerHTML = ''; gameCtx = null;
  if (guest) {
    box.append(el('div', { className: 'sheethead' }, '<b>🏓 Pong zu zweit</b><span class="badge" id="guestscore">0 : 0</span>'));
    box.append(el('p', { id: 'guestmsg', className: 'center', style: 'margin:10px 0' }, 'Verbinde …'));
    const strip = el('div', { className: 'pongstrip' }, '<div id="guestknob"></div>');
    const at = e => { const r = strip.getBoundingClientRect(); guestMove((e.clientX - r.left - r.width / 8) / (r.width * 0.75)); };
    strip.onpointerdown = e => { strip.setPointerCapture(e.pointerId); at(e); }; strip.onpointermove = e => { if (e.buttons || e.pointerType === 'touch') at(e); };
    const pad = el('div', { className: 'gpad pong' });
    [['left', '◀', -1], ['right', '▶', 1]].forEach(([k, l, d]) => { const b = el('button', { className: 'g-' + k }, l); let rep; const stop = () => clearInterval(rep);
      b.onpointerdown = e => { e.preventDefault(); stop(); guestMove(guest.pos + d / 12); rep = setInterval(() => b.isConnected ? guestMove(guest.pos + d / 12) : stop(), 90); };
      b.onpointerup = b.onpointerleave = b.onpointercancel = stop; pad.append(b); });
    const x = el('button', { className: 'btn', style: 'margin-top:10px;width:100%' }, 'Verlassen'); x.onclick = () => { leaveGuest(); drawGameUi(); };
    box.append(strip, pad, x); guestUi(); return;
  }
  if (!game) {
    box.append(el('p', { className: 'mut', style: 'margin-top:0' }, 'Gespielt wird auf dem Regal, gesteuert mit dem Handy: Knöpfe oder Wischen.'));
    [[Snake, '🐍 Snake', 'snake'], [Tetris, '🧱 Tetris', 'tetris']].forEach(([make, l, id]) => { const b = el('button', { className: 'btn acc big' }, `${l}<br><span style="font-weight:400;font-size:14px">Rekord: ${bestTxt(id)}</span>`); b.onclick = () => startGame(make); box.append(b); });
    if (pongOpen) { const j = el('button', { className: 'btn acc big' }, '🏓 Pong beitreten<br><span style="font-weight:400;font-size:14px">Ein anderes Handy wartet auf dich</span>'); j.onclick = joinPong; box.append(j); }
    box.append(el('p', { style: 'margin:14px 0 6px' }, '<b>🏓 Pong</b> <span class="mut">– du spielst unten</span>'));
    const pg = el('div', { className: 'grid2' }), a = el('button', { className: 'btn' }, 'Gegen das Regal'), b = el('button', { className: 'btn' }, 'Zu zweit (2 Handys)');
    a.onclick = () => startGame(() => Pong(false)); b.onclick = () => startGame(() => Pong(true));
    pg.append(a, b); box.append(pg);
    box.append(el('p', { style: 'margin:18px 0 6px' }, '<b>📜 Lauftext</b> <span class="mut">– später auch aus Home Assistant: <code>/text rot Hallo</code></span>'));
    const tf = el('div', { className: 'grid2' }), ti = el('input', { placeholder: 'Text fürs Regal', maxLength: 120 }), tb = el('button', { className: 'btn' }, 'Zeigen');
    tb.onclick = async () => { if (!ti.value.trim()) return ti.focus(); tb.disabled = true; try { await api('/api/text', 'POST', { text: ti.value }); toast('Läuft übers Regal'); } catch (e) { toast(e.message); } tb.disabled = false; };
    ti.onkeydown = e => { if (e.key === 'Enter') tb.click(); };
    tf.append(ti, tb); box.append(tf);
    return;
  }
  const head = el('div', { className: 'sheethead' }, `<b>${game.name}</b>`);
  head.append(el('span', { className: 'badge', id: 'gamescore' }));
  const cv = el('canvas', { id: 'gameboard', width: GW * 25, height: GH * 20 });
  box.append(head, cv);
  if (game.over || game.paused) {
    box.append(el('p', { className: 'center', style: 'margin:10px 0' }, game.over ? game.overText ? game.overText() : `<b>Vorbei!</b> ${game.score} Punkte${game.record ? ' – neuer Rekord 🎉' : ` · Rekord ${bestTxt(game.id)}`}` : `<b>Pause</b>${game.msg ? '<br><span class="mut">' + esc(game.msg) + '</span>' : ''}`));
    const g = el('div', { className: 'grid2' }), a = el('button', { className: 'btn acc' }, game.over ? 'Nochmal' : 'Weiter'), b = el('button', { className: 'btn' }, 'Anderes Spiel');
    const make = game.make || (game.id === 'snake' ? Snake : Tetris);
    a.onclick = () => game.over ? startGame(make) : pauseGame(); b.onclick = renderGame;
    g.append(a, b); box.append(g);
  } else if (game.move) {
    if (game.waiting) box.append(el('p', { className: 'center', style: 'margin:10px 0' }, '<b>Warte aufs zweite Handy …</b><br><span class="mut">Dort Regal-App öffnen → Deko → Spiele → „Pong beitreten“. Bis dahin kannst du deinen Schläger schon schieben.</span>'));
    const pad = el('div', { className: 'gpad pong' });
    [['left', '◀'], ['pause', '⏸'], ['right', '▶']].forEach(([k, l]) => { const b = el('button', { className: 'g-' + k }, l); let rep; const stop = () => clearInterval(rep);
      b.onpointerdown = e => { e.preventDefault(); stop(); if (k === 'pause') return pauseGame(); gameKey(k); rep = setInterval(() => b.isConnected ? gameKey(k) : stop(), 70); };
      b.onpointerup = b.onpointerleave = b.onpointercancel = stop; b.oncontextmenu = e => e.preventDefault(); pad.append(b); });
    box.append(pad);
    const at = e => { const r = cv.getBoundingClientRect(); game && game.move && (game.move(Math.round((e.clientX - r.left) / r.width * GW - 2)), pushFrame(true)); };
    cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); at(e); }; cv.onpointermove = e => { if (e.buttons || e.pointerType === 'touch') at(e); };
  } else {
    const pad = el('div', { className: 'gpad' }), t = game.id === 'tetris';
    [['up', t ? '⟳' : '▲'], ['left', '◀'], ['down', '▼'], ['right', '▶'], t ? ['drop', '⤓'] : null, ['pause', '⏸']].filter(Boolean).forEach(([k, l]) => {
      const b = el('button', { className: 'g-' + k }, l); let rep = null;
      const stop = () => { clearInterval(rep); rep = null; };
      b.onpointerdown = e => { e.preventDefault(); stop(); if (k === 'pause') return pauseGame(); gameKey(k); if (t && ['left', 'right', 'down'].includes(k)) { let n = 0; rep = setInterval(() => { if (!b.isConnected) return stop(); if (++n > 2) gameKey(k); }, 80); } };
      b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
      b.oncontextmenu = e => e.preventDefault();
      pad.append(b);
    });
    box.append(pad);
    let sx, sy;
    cv.onpointerdown = e => { sx = e.clientX; sy = e.clientY; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = e => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return; gameKey(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : t ? null : 'up'); sx = e.clientX; sy = e.clientY; cv._moved = true; };
    cv.onpointerup = () => { if (t && !cv._moved) gameKey('up'); cv._moved = false; sx = null; };
  }
  paintBoard(game.draw()); scoreLoop();
}
function scoreLoop() { const s = $('#gamescore'); if (s && game) { s.textContent = game.badge ? game.badge() : game.score + ' Punkte'; requestAnimationFrame(scoreLoop); } }
document.addEventListener('keydown', e => {
  if (view !== 'game' || !game) return;
  const k = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'drop', p: 'pause' }[e.key];
  if (!k) return; e.preventDefault(); if (k === 'pause') pauseGame(); else gameKey(k);
});

// Pause und Spielende geben das Regal frei, damit Deko und Uhr zurückkommen (bisher hielt der „Vorbei!“-Bildschirm
// das Regal endlos im Spielmodus). Endbild bleibt 3 s stehen, eine Pause 5 s. Beim Weiterspielen startet ein neues Bild.
setInterval(() => {
  if (!game) return;
  if (!game.over && !game.paused) { game.idleSince = null; return; }
  game.idleSince = game.idleSince || Date.now();
  if (gameGen === null || gameSending || Date.now() - game.idleSince < (game.over ? 3000 : 5000)) return;
  if (game.over) keepAwake(false);
  ledsOff(); gameGen = null;
}, 1000);
