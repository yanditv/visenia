const predeterminado: {
  inactividadSegundos: number;
  avisoSegundos: number;
  sesionSegundos?: number;
} = { inactividadSegundos: 40, avisoSegundos: 20, sesionSegundos: 180 };

export function instalarQuiosco(doc: Document, win: Window, alFinalizar: () => void) {
  const aviso = doc.getElementById('idle-dialog') as HTMLDialogElement;
  const final = doc.getElementById('finish-dialog') as HTMLDialogElement;
  const contador = doc.getElementById('idle-seconds')!;
  let config = predeterminado;
  let activo = false;
  let vencimiento = 0;
  // Tope de la visita completa (RF-29): termina aunque haya actividad continua.
  let inicioVisita = 0;
  let sesionAvisada = false;
  let temporizador: number | undefined;

  void fetch('/quiosco.json', {
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(3000),
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((ajustes) => {
      if (!ajustes) return;
      const { inactividadSegundos, avisoSegundos, sesionSegundos } = ajustes;
      if (
        Number.isInteger(inactividadSegundos) &&
        inactividadSegundos >= 30 &&
        inactividadSegundos <= 3600 &&
        Number.isInteger(avisoSegundos) &&
        avisoSegundos >= 20 &&
        avisoSegundos <= 120 &&
        (sesionSegundos === undefined ||
          (Number.isInteger(sesionSegundos) && sesionSegundos >= 60 && sesionSegundos <= 3600))
      ) {
        config = { inactividadSegundos, avisoSegundos, sesionSegundos };
        actividad();
      }
    })
    .catch(() => {});

  function finalizar() {
    if (!activo) return;
    activo = false;
    inicioVisita = 0;
    sesionAvisada = false;
    win.clearTimeout(temporizador);
    if (final.open) final.close();
    if (aviso.open) aviso.close();
    alFinalizar();
  }

  function comprobar() {
    if (!activo) return;
    win.clearTimeout(temporizador);
    const tope = config.sesionSegundos ? inicioVisita + config.sesionSegundos * 1000 : Infinity;
    const limitaSesion = tope <= vencimiento;
    const restante = Math.min(vencimiento, tope) - Date.now();
    if (restante <= 0) {
      finalizar();
      return;
    }
    // Tras avisar del fin de la visita, «Continuar» no la extiende: solo cierra el aviso.
    if (limitaSesion && sesionAvisada && !aviso.open) {
      temporizador = win.setTimeout(comprobar, restante);
      return;
    }
    const hastaAviso = restante - config.avisoSegundos * 1000;
    if (hastaAviso > 0) {
      temporizador = win.setTimeout(comprobar, hastaAviso);
      return;
    }
    if (!aviso.open) {
      if (final.open) final.close();
      aviso.showModal();
      if (limitaSesion) sesionAvisada = true;
    }
    contador.textContent = String(Math.ceil(restante / 1000));
    temporizador = win.setTimeout(comprobar, Math.min(1000, restante));
  }

  function actividad() {
    if (!activo || aviso.open) return;
    const tope = config.sesionSegundos ? inicioVisita + config.sesionSegundos * 1000 : Infinity;
    if (vencimiento && Date.now() >= Math.min(vencimiento, tope)) {
      finalizar();
      return;
    }
    vencimiento = Date.now() + (config.inactividadSegundos + config.avisoSegundos) * 1000;
    comprobar();
  }

  for (const evento of ['pointerdown', 'keydown', 'input', 'wheel', 'click'])
    doc.addEventListener(evento, actividad, { passive: true });
  doc.addEventListener('visibilitychange', comprobar);
  win.addEventListener('pagehide', finalizar);
  win.addEventListener('pageshow', comprobar);

  doc.getElementById('nav-finish')!.addEventListener('click', () => {
    if (activo && !aviso.open && !final.open) final.showModal();
  });
  doc.getElementById('finish-confirm')!.addEventListener('click', finalizar);
  doc.getElementById('idle-finish')!.addEventListener('click', finalizar);
  doc.getElementById('idle-continue')!.addEventListener('click', () => {
    aviso.close();
    actividad();
  });
  // Escape cancela el aviso igual que el botón Continuar.
  aviso.addEventListener('cancel', (event) => {
    event.preventDefault();
    aviso.close();
    actividad();
  });

  return {
    get activa() {
      return activo;
    },
    iniciar() {
      if (activo) return;
      activo = true;
      inicioVisita = Date.now();
      sesionAvisada = false;
      vencimiento = 0;
      actividad();
    },
  };
}
