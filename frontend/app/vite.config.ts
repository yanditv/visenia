import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { createRequire } from 'module';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import interfaz from './i18n/es-EC/interfaz.json';
import { AVATAR_PREDETERMINADO, buscarAvatar } from './src/avatar/avatar-catalogo';

/**
 * Fuera del inventario offline: los avatares no predeterminados y las guías por seña pesan decenas
 * de MB; el service worker los guarda al usarlos (`bajoDemanda` en `public/sw.js`).
 */
function bajoDemanda(path: string): boolean {
  if (path === buscarAvatar(AVATAR_PREDETERMINADO).url) return false;
  return /^\/models\/[^/]+\.vrm$/.test(path) || /^\/data\/guias-v2\/[^/]+\.json$/.test(path);
}

const require = createRequire(import.meta.url);
const kalidokitEsPath = require.resolve('kalidokit/dist/kalidokit.es.js');

export default defineConfig({
  plugins: [
    tailwindcss(),
    {
      name: 'visenia-offline',
      apply: 'build',
      closeBundle() {
        const dist = resolve(import.meta.dirname, 'dist');
        const files = readdirSync(dist, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile() && !['sw.js', 'quiosco.json'].includes(entry.name))
          .map((entry) => resolve(entry.parentPath, entry.name))
          .sort();
        const hash = createHash('sha256');
        for (const file of files) hash.update(file).update(readFileSync(file));
        const paths = files.map((file) => '/' + file.slice(dist.length + 1).replaceAll('\\', '/'));
        const worker = resolve(dist, 'sw.js');
        const source = readFileSync(worker, 'utf8');
        hash.update(source);
        writeFileSync(
          worker,
          `self.__VISENIA_CACHE = "visenia-${hash.digest('hex').slice(0, 16)}";\n` +
            `self.__VISENIA_PRECACHE = ${JSON.stringify(paths.filter((path) => !bajoDemanda(path)))};\n` +
            source
        );
      },
    },
    {
      name: 'visenia-vision-dev',
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          const url = new URL(request.url ?? '/', 'http://localhost');
          // MediaPipe imports its worker runtime as a module. Serve the vendor file unchanged.
          if (/^\/wasm\/vision_wasm_(?:module_|nosimd_)?internal\.js$/.test(url.pathname)) {
            url.searchParams.delete('import');
            request.url = url.pathname + url.search;
          }
          next();
        });
      },
    },
    {
      name: 'visenia-es-ec',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          const page = html.replace(/<!-- view:([a-z]+) -->/g, (_, view: string) =>
            readFileSync(resolve(import.meta.dirname, 'views', `${view}.html`), 'utf8')
          );
          const messages: Record<string, string> = interfaz;
          const entities: Record<string, string> = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
          };
          return page.replace(/\{\{([a-z0-9_]+)\}\}/g, (_, key: string) => {
            if (!Object.hasOwn(messages, key)) throw new Error(`Missing es-EC message: ${key}`);
            return messages[key].replace(/[&<>"']/g, (character) => entities[character]);
          });
        },
      },
      handleHotUpdate({ file, server }) {
        if (file.endsWith('.html') && file.split(/[\\/]/).at(-2) === 'views') {
          server.ws.send({ type: 'full-reload' });
        }
      },
    },
  ],
  resolve: {
    alias: {
      kalidokit: kalidokitEsPath,
    },
  },
  server: {
    proxy: {
      '/api': {
        target: process.env.VISENA_API_ORIGIN ?? 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
    port: 5173,
    host: '127.0.0.1',
    watch: {
      ignored: ['**/public/models/**'],
    },
  },
  build: {
    target: 'esnext',
  },
});
