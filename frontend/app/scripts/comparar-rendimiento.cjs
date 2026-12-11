// Repite el mismo recorrido y contrabalancea el orden para las tres compilaciones.
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { resolve, join } = require('node:path');
const { mkdirSync } = require('node:fs');
const [video, destino, fase2, fase3, fase4, tomas = '3'] = process.argv.slice(2);
async function comparar() {
  if (!fase4) throw Error('Indica vídeo, carpeta de resultados y los tres dist.');
  mkdirSync(destino, { recursive: true });
  const etapas = [fase2, fase3, fase4];
  for (const [i, etapa] of [0, 1, 2, 2, 1, 0].entries()) {
    const url = 'http://127.0.0.1:4194';
    const server = spawn(
      process.execPath,
      [join(__dirname, 'servir-perfil.cjs'), resolve(etapas[etapa]), '4194'],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    );
    try {
      await Promise.race([
        once(server.stdout, 'data'),
        once(server, 'exit').then(() => {
          throw Error('Falló el servidor de ensayo');
        }),
      ]);
      const child = spawn(
        process.execPath,
        [
          join(__dirname, 'medir-reconocimiento.cjs'),
          video,
          join(destino, `pasada-${i + 1}-fase${etapa + 2}.json`),
          url,
          tomas,
          'libre',
        ],
        { stdio: 'inherit' }
      );
      const [code] = await once(child, 'exit');
      if (code !== 0) throw Error('Falló el recorrido de Chrome.');
    } finally {
      if (server.exitCode === null) {
        const fin = once(server, 'exit');
        server.kill();
        await fin;
      }
    }
  }
}
comparar().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
