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
