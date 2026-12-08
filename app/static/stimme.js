/* Smart-Regal – Stimme: Vorlesen (Browser) und Sprachsuche mit Antwort.
   Zuhören geht nur über HTTPS oder mit der Chrome-Freigabe (README). */

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let speaking = false, sayId = 0, sayTimer = null;

// Einheiten ausschreiben, damit „10kΩ“ nicht als „zehn ka Omega“ rauskommt
const speakable = t => String(t).replace(/kΩ/g, ' Kiloohm').replace(/MΩ/g, ' Megaohm').replace(/[ΩΩ]/g, ' Ohm')
  .replace(/µF/g, ' Mikrofarad').replace(/nF\b/g, ' Nanofarad').replace(/pF\b/g, ' Pikofarad').replace(/(\d)\s*mm\b/g, '$1 Millimeter')
  .replace(/(\d)\s*V\b/g, '$1 Volt').replace(/(\d)\.(\d)/g, '$1,$2').replace(/\s+/g, ' ').trim();

function say(text, done) {
  const synth = window.speechSynthesis, id = ++sayId;
  clearTimeout(sayTimer);
  const end = () => { if (id !== sayId || !speaking) return; speaking = false; clearTimeout(sayTimer); done && setTimeout(() => { if (id === sayId) done(); }, 150); };
  speaking = true;
  if (typeof rec !== 'undefined' && rec) rec.abort();
  if (!synth) return end();
  synth.cancel();
  const u = new SpeechSynthesisUtterance(speakable(text)); u.lang = 'de-DE'; u.rate = 1.1;
  const v = synth.getVoices().find(x => x.lang.replace('_', '-').startsWith('de')); if (v) u.voice = v;
  u.onend = u.onerror = end;
  sayTimer = setTimeout(end, 3000 + text.length * 120);          // manche Handys melden das Ende nie
  synth.speak(u);
}
function hush() { sayId++; speaking = false; clearTimeout(sayTimer); window.speechSynthesis && speechSynthesis.cancel(); }

// Bildschirm anlassen (nur über HTTPS bzw. mit Chrome-Freigabe möglich)
let awake = null, wantAwake = false;
async function keepAwake(on) {
  wantAwake = on;
  try {
    if (on && !awake && navigator.wakeLock) { const l = awake = await navigator.wakeLock.request('screen'); l.onrelease = () => { if (awake === l) awake = null; }; }
    if (!wantAwake && awake) { const l = awake; awake = null; await l.release(); }
  } catch { }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && wantAwake) keepAwake(true); });

// Sprachsuche: gleiche Suche wie über Home Assistant, das Regal antwortet laut
async function askShelf(text) {
  if (/\binventur\b/i.test(text)) return show('inv');
  try {
    const r = await api('/api/voice/search', 'POST', { text });
    $('#q').value = text; catFilter = null; voiceIds = r.ids || []; renderSearch();
    toast(r.speech, !r.count); say(r.speech);
  } catch (e) { toast(e.message, true); }
}
if (SR) {
  $('#b-mic').classList.remove('hidden');
  let listening = null;
  $('#b-mic').onclick = () => {
    if (listening) return listening.abort();
    if (!window.isSecureContext) return toast('Mikrofon gesperrt – Sprache braucht HTTPS oder die Chrome-Einstellung (README)', true);
    hush();
    const r = listening = new SR(); r.lang = 'de-DE'; r.interimResults = false;
    $('#b-mic').textContent = '🔴';
    r.onresult = e => askShelf(e.results[0][0].transcript);
    r.onerror = e => { if (e.error !== 'aborted') toast(e.error === 'not-allowed' ? 'Mikrofon gesperrt – siehe README' : 'Nicht verstanden', true); };
    r.onend = () => { listening = null; $('#b-mic').textContent = '🎤'; };
    r.start();
  };
}
