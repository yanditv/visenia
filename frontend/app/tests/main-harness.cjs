const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const load = require('./load-ts.cjs');
const { CatalogoPlayerService } = load('src/catalogo/catalogo-service.ts');
const { instalarTrayectoria } = load('src/progreso/trayectoria.ts');
const refs = require('../public/data/referencias-v1.json');

exports.deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
exports.flush = () => new Promise((resolve) => setImmediate(resolve));
exports.boot = (options = {}) => {
  const elements = new Map(),
    counts = { avatar: 0, vision: 0, camera: 0, stops: 0, renders: 0, detections: 0 },
    avatarUrls = [];
  const poses = [],
    annotationConfigs = [],
    downloads = [],
    raf = new Map();
  let frameId = 0,
    running = false,
    ready = false,
    vrm = false;
  function element(id = '') {
    if (!id) return makeElement('');
    if (!elements.has(id)) elements.set(id, makeElement(id));
    return elements.get(id);
  }
  function makeElement(id) {
    const classes = new Set();
    return {
      id,
      value: '1',
      textContent: '',
      hidden: false,
      disabled: false,
      dataset: {},
      style: {},
      children: [],
      listeners: {},
      attributes: {},
      classList: {
        add: (...xs) => xs.forEach((x) => classes.add(x)),
        remove: (...xs) => xs.forEach((x) => classes.delete(x)),
        contains: (x) => classes.has(x),
        toggle: (x, force) => {
          const yes = force ?? !classes.has(x);
          yes ? classes.add(x) : classes.delete(x);
          return yes;
        },
      },
      closest: (selector) => element(selector),
      querySelectorAll(selector) {
        return this.children
          .flatMap((c) => [c, ...c.children])
          .filter((c) => c.className === selector.slice(1));
      },
      removeAttribute(name) {
        delete this.attributes[name];
      },
      append(...children) {
        this.children.push(...children);
      },
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
      getAttribute(name) {
        return this.attributes[name] ?? null;
      },
      addEventListener(name, fn) {
        // Como en el DOM, varios manejadores del mismo evento se ejecutan en orden.
        const previous = this.listeners[name];
        this.listeners[name] = previous
          ? (...args) => {
              const results = [previous(...args), fn(...args)];
              return results.some((r) => r instanceof Promise) ? Promise.all(results) : undefined;
            }
          : fn;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      replaceChildren(...children) {
        this.children = children;
      },
      set innerHTML(value) {
        this.children = [];
      },
      get innerHTML() {
        return '';
      },
      getBoundingClientRect: () => ({ width: 640, height: 480 }),
      querySelector: (selector) => element(selector),
      focus() {
        this.focused = true;
      },
      reportValidity: () => true,
      click() {
        if (this.disabled) return;
        return this.onclick?.() ?? this.listeners.click?.();
      },
    };
  }
  Object.assign(element('webcam-video'), { videoWidth: 640, videoHeight: 480, currentTime: 0 });
  class Viewer {
    async loadModel(url) {
      avatarUrls.push(url);
      counts.avatar++;
      await options.avatar?.();
      vrm = true;
    }
    getVrm() {
      return vrm ? {} : null;
    }
    start() {
      counts.renders++;
    }
    stop() {
      counts.renders = 0;
    }
    updatePose(pose) {
      poses.push(pose);
    }
    resetPose() {
      poses.push(null);
    }
  }
  class Camera {
    async start() {
      counts.camera++;
      await options.camera?.();
      running = true;
    }
    stop() {
      counts.stops++;
      running = false;
    }
    isRunning() {
      return running;
    }
    async listDevices() {
      return [];
    }
    getActiveDeviceLabel() {
      return running ? 'Cámara de prueba' : 'Inactiva';
    }
  }
  class Vision {
    async preload() {}
    async init() {
      counts.vision++;
      await options.vision?.();
      ready = true;
    }
    getReadyStatus() {
      return ready;
    }
    resetTracking() {}
    setFaceInterval() {}
    detect() {
      counts.detections++;
      if (options.detect) return options.detect();
      return { landmarks: {}, encuadreValido: false };
    }
  }
  class Catalog extends CatalogoPlayerService {
    async loadCatalog() {
      await options.catalog?.();
      if (options.catalogError) {
        this.isLoaded = false;
        return [];
      }
      this.catalogo = options.refs ?? refs;
      this.isLoaded = true;
      return this.catalogo;
    }
  }
  class Renderer {
    resize() {}
    clear() {}
    render() {}
  }
  class Annotation {
    getIsRecording() {
      return false;
    }
    getRecordedFrames() {
      return options.recordedFrames ?? [];
    }
    buildReferenceDocument(config) {
      annotationConfigs.push(config);
      return { id: 'test-reference' };
    }
    downloadJson(doc) {
      downloads.push(doc);
    }
  }
  const modules = {
    './progreso/trayectoria': {
      instalarTrayectoria(document, actualizar) {
        options.trayectoria?.(actualizar);
        return instalarTrayectoria(document, actualizar);
      },
    },
    './interfaz/quiosco': {
      instalarQuiosco() {
        return {
          activa: false,
          iniciar() {
            this.activa = true;
          },
        };
      },
    },
    './reto/reto': load('src/reto/reto.ts'),
    './practica/resultado': { VistaResultado: load('src/practica/resultado.ts').VistaResultado },
    './practica/practica-lsec': load('src/practica/practica-lsec.ts'),
    './catalogo/tematicas': load('src/catalogo/tematicas.ts'),
    './catalogo/mapa': load('src/catalogo/mapa.ts'),
    '../i18n/es-EC/mensajes': require('./load-ts.cjs')('i18n/es-EC/mensajes.ts'),
    './camera/camera-service': { CameraService: Camera },
    './vision/vision-runner': { VisionRunner: Vision },
    './avatar/vrm-avatar-viewer': { VrmAvatarViewer: Viewer },
    './avatar/avatar-catalogo': load('src/avatar/avatar-catalogo.ts'),
    './avatar/selector-avatar': load('src/avatar/selector-avatar.ts'),
    './practica/control-guia': load('src/practica/control-guia.ts'),
    './catalogo/catalogo-service': { CatalogoPlayerService: Catalog },
    './render/skeleton-renderer': { SkeletonRenderer: Renderer },
    './anotador/annotation-panel': load('src/anotador/annotation-panel.ts'),
    './anotador/annotation-service': { AnnotationService: Annotation },
    './entorno': { PERFILES: options.perfiles === true },
    './progreso/progreso-service': load('src/progreso/progreso-service.ts'),
    './progreso/perfil-panel': load('src/progreso/perfil-panel.ts'),
    './investigacion/investigacion-service': load('src/investigacion/investigacion-service.ts'),
    './investigacion/laboratorio-panel': load('src/investigacion/laboratorio-panel.ts'),
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/main.ts'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function(
    'require',
    'exports',
    'document',
    'window',
    'navigator',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    code
  )(
    (name) => modules[name],
    {},
    { getElementById: element, querySelector: element, createElement: () => element() },
    { addEventListener() {}, location: { protocol: 'http:' } },
    {},
    (fn) => {
      raf.set(++frameId, fn);
      return frameId;
    },
    (id) => raf.delete(id)
  );
  return {
    element,
    counts,
    avatarUrls,
    poses,
    annotationConfigs,
    downloads,
    raf,
    theme: (unit) =>
      element('tematicas-grid').children.find((x) => x.dataset.unit === String(unit)),
    card: (unit) => ({
      click() {
        element('tematicas-grid')
          .children.find((x) => x.dataset.unit === String(unit))
          .click();
        return element('btn-start-level').click();
      },
    }),
    running: () => running,
    frame: (time) => {
      const [id, callback] = raf.entries().next().value;
      raf.delete(id);
      callback(time);
    },
  };
};
