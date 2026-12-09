// Servidor de ensayo de un dist compilado. Instrumenta en memoria las llamadas síncronas.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const [dist, port = '4184', upstream = 'http://127.0.0.1'] = process.argv.slice(2);
const root = path.resolve(dist);
const types = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};
const timing = `globalThis.__costes ??= {}; function medirEtapa(k, fn) {
 const t = performance.now(); try { return fn(); } finally {
 const s = globalThis.__costes[k] ??= {ms:0,n:0}; s.ms += performance.now()-t; s.n++;
 } }`;
function instrumentar(nombre, fuente) {
  if (nombre.startsWith('vision-worker-')) {
    const recibirPose = `if (typeof Worker === 'function') { const WorkerNativo=Worker;
    globalThis.Worker=class extends WorkerNativo {constructor(...args){super(...args);
    this.addEventListener('message',({data})=>{if(data.poseMs != null){const s=globalThis.__costes.poseParalela ??= {ms:0,n:0};s.ms+=data.poseMs;s.n++}})}};}`;
    const reloj =
      "let recibido;self.addEventListener('message',e=>{if(e.data.kind==='frame')recibido=performance.timeOrigin+performance.now()});";
    return (
      timing +
      reloj +
      recibirPose +
      fuente
        .replace(
          /\b\w+\.detect\(\w+\.image,\w+\.timestamp,\w+\.manos,\w+,\w+\.rostroContinuo\)/g,
          (e) => `medirEtapa('coordenadasYEncuadre',()=>${e})`
        )
        .replace(
          /this\.(hand|face|pose)Landmarker\.detectForVideo\([^()]*\)/g,
          (expr, name) => `medirEtapa('${name}',()=>${expr})`
        )
        .replace(
          /(self\.postMessage\(\{)([^{}]*?detection:)/g,
          '$1recibido,enviado:performance.timeOrigin+performance.now(),costes:globalThis.__costes,$2'
        )
    );
  }
  if (nombre.startsWith('vrm-avatar-viewer-') || nombre.startsWith('index-')) {
    return (
      timing +
      fuente
        .replace(
          /this\.renderer\.render\(this\.scene,this\.camera\)/g,
          (e) => `medirEtapa('renderAvatar',()=>${e})`
        )
        .replace(
          /this\.applyDirectMirrorKinematics\([^()]+\)/g,
          (e) => `medirEtapa('poseAvatar',()=>${e})`
        )
        .replace(/\b\w+\.render\(\w+,\w+\.colores\)/g, (e) => `medirEtapa('esqueleto',()=>${e})`)
    );
  }
  return fuente;
}
http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const proxy = http.request(
        new URL(req.url, upstream),
        { method: req.method, headers: { ...req.headers, host: new URL(upstream).host } },
        (reply) => {
          res.writeHead(reply.statusCode, reply.headers);
          reply.pipe(res);
        }
      );
      proxy.on('error', () => {
        res.writeHead(502);
        res.end();
      });
      req.pipe(proxy);
      return;
    }
    const file = path.resolve(
      root,
      '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)
    );
    if (
      !file.startsWith(root + path.sep) ||
      !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
    if (path.extname(file) === '.js' && path.dirname(file) === path.join(root, 'assets'))
      res.end(instrumentar(path.basename(file), fs.readFileSync(file, 'utf8')));
    else fs.createReadStream(file).pipe(res);
  })
  .listen(Number(port), '127.0.0.1', () => console.log('Servidor de ensayo preparado'));
