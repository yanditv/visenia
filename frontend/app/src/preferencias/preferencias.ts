import { preferencias } from '../../i18n/es-EC/mensajes';

const size = document.querySelector<HTMLSelectElement>('#text-size')!;
const contrast = document.querySelector<HTMLInputElement>('#high-contrast')!;
const hand = document.querySelector<HTMLSelectElement>('#preferred-hand')!;
const handDisplay = document.querySelector<HTMLElement>('#preferred-hand-display')!;
const annotationHand = document.querySelector<HTMLSelectElement>('#select-mano-dom')!;
const fullscreen = document.getElementById('toggle-fullscreen') as HTMLButtonElement;
const status = document.getElementById('settings-status')!;

try {
  localStorage.removeItem('visenia:preferencias-locales');
  localStorage.removeItem('visenia-participant-key');
} catch {
  // El almacenamiento puede estar bloqueado en un terminal compartido.
}

function applyPreferences() {
  if (size.value === '18') document.documentElement.style.removeProperty('--vs-font-base');
  else document.documentElement.style.setProperty('--vs-font-base', `${size.value}px`);
  document.documentElement.dataset.contrast = contrast.checked ? 'high' : 'normal';
  handDisplay.textContent = preferencias.manoDominante(hand.selectedOptions[0].text);
  annotationHand.value = hand.value;
}

applyPreferences();
for (const field of [size, contrast, hand]) field.addEventListener('change', applyPreferences);
window.addEventListener('visenia:fin-visita', () => {
  size.value = '18';
  contrast.checked = false;
  hand.value = 'derecha';
  status.textContent = '';
  applyPreferences();
});

fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener('click', async () => {
  fullscreen.disabled = true;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
    status.textContent = '';
  } catch {
    status.textContent = 'El navegador no permitió cambiar a pantalla completa.';
  } finally {
    fullscreen.disabled = false;
  }
});
document.addEventListener('fullscreenchange', () => {
  fullscreen.textContent = document.fullscreenElement
    ? 'Salir de pantalla completa'
    : 'Pantalla completa';
});
