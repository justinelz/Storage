/* Smart-Regal – installierbare App. Chrome erlaubt das nur über HTTPS oder mit der Freigabe für diese Adresse (README). */

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });

let installEvt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function drawInstall() {
  $('#b-install').classList.toggle('hidden', !installEvt);
  $('#pwainfo').textContent = standalone() ? '✔ Läuft als App.' : installEvt ? '' : window.isSecureContext
    ? 'Installieren: Chrome-Menü (⋮) → „Zum Startbildschirm hinzufügen“ → „Installieren“.'
    : 'Zum Installieren braucht Chrome erst die Freigabe für diese Adresse (dieselbe wie fürs Mikrofon, siehe README).';
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; drawInstall(); });
window.addEventListener('appinstalled', () => { installEvt = null; drawInstall(); });
$('#b-install').onclick = async () => { if (!installEvt) return; const e = installEvt; installEvt = null; e.prompt(); await e.userChoice; drawInstall(); };
drawInstall();

// Tastatur offen? Dann die Navigation weg, damit „Eingelegt“ direkt über der Tastatur sitzt
let fullH = innerHeight, fullW = innerWidth;
const kbd = () => {
  if (innerWidth !== fullW) { fullW = innerWidth; fullH = innerHeight; }
  fullH = Math.max(fullH, innerHeight);
  const a = document.activeElement;
  document.body.classList.toggle('kbd', !!a && /INPUT|TEXTAREA/.test(a.tagName) && innerHeight < fullH * .75);
};
addEventListener('resize', kbd); document.addEventListener('focusout', () => setTimeout(kbd, 50));

// Android-Zurück: erst Fenster schließen, dann eine Ansicht zurück, dann zur Suche, erst danach (zweimal) raus.
// Dafür liegt immer ein Wächter-Eintrag im Verlauf; jedes Zurück landet hier und legt ihn neu an.
const BACK_TO = { order: 'shelf', inv: 'shelf', bom: 'shelf', shop: 'shelf', gaps: 'shelf', pics: 'gaps', ideas: 'shelf', game: 'deko' };
let backArmed = 0;
const guard = () => history.pushState({ regal: 'guard' }, '', location.href);
history.replaceState({ regal: 'base' }, '', location.href); guard();
addEventListener('popstate', () => {
  const open = ['picker', 'detail'].find(id => !$('#' + id).classList.contains('hidden'));
  if (open) { if (open === 'detail') closeDetail(); else $('#picker').classList.add('hidden'); return guard(); }
  if (BACK_TO[view]) { show(BACK_TO[view]); return guard(); }
  if (view !== 'search') { show('search'); return guard(); }
  if (Date.now() - backArmed < 2500) return history.back();     // zweimal Zurück auf der Startseite → App zu
  backArmed = Date.now(); toast('Nochmal Zurück zum Schließen'); guard();
});
