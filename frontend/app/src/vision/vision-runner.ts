import type { VisionService } from './vision-service';
import type { Work, Reply, Detection, Manos } from './vision-worker';

// Keep the rendering thread available while MediaPipe processes a camera frame.
export class VisionRunner {
  private worker?: Worker;
  private local?: VisionService;
  private ready = false;
  private workerLoad?: Promise<void>;
  private workerFailed = false;
  private disposed = false;
  private sequence = 0;
  private readonly requests = new Map<
    number,
    { resolve: (value: Reply) => void; reject: (error: Error) => void }
  >();

  preload(): Promise<void> {
    if (
      !this.disposed &&
      !this.workerLoad &&
      !this.workerFailed &&
      typeof Worker !== 'undefined' &&
      typeof OffscreenCanvas !== 'undefined' &&
      typeof createImageBitmap === 'function'
    ) {
      this.workerLoad = this.prepareWorker().catch((error) => {
        if (this.disposed) return;
        this.workerFailed = true;
        this.stopWorker(new Error('Seguimiento en segundo plano no disponible'));
        console.warn('[Viseña] Se usará el seguimiento local.', error);
      });
    }
    return this.workerLoad ?? Promise.resolve();
  }

  private async prepareWorker() {
    this.worker = new Worker(new URL('./vision-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const request = this.requests.get(data.id);
      if (!request) return;
      this.requests.delete(data.id);
      if (data.error) request.reject(new Error(data.error));
      else request.resolve(data);
    };
    this.worker.onerror = (event) =>
      this.stopWorker(new Error(event.message || 'Error del seguimiento'));
    this.worker.onmessageerror = () =>
      this.stopWorker(new Error('Respuesta de seguimiento ilegible'));
    await this.request({ kind: 'init' });
    this.ready = true;
  }

  async init() {
    await this.preload();
    if (this.disposed) return;
    if (this.ready) return;
    const { VisionService } = await import('./vision-service');
    if (this.disposed) return;
    this.local ??= new VisionService();
    await this.local.init();
    this.ready = !this.disposed;
  }

  dispose() {
    this.disposed = true;
    this.stopWorker(new Error('Visita finalizada.'));
    this.local?.dispose();
    this.local = undefined;
  }

  private stopWorker(error: Error) {
    this.ready = false;
    this.worker?.terminate();
    this.worker = undefined;
    for (const request of this.requests.values()) request.reject(error);
    this.requests.clear();
  }

  private request(work: Work): Promise<Reply> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.stopWorker(new Error('El detector no respondió a tiempo.'));
        },
        work.kind === 'init' ? 45000 : 15000
      );
      this.requests.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try {
        this.worker!.postMessage({ ...work, id }, work.kind === 'frame' ? [work.image] : []);
      } catch (error) {
        clearTimeout(timer);
        this.requests.delete(id);
        if (work.kind === 'frame') work.image.close();
        reject(error);
      }
    });
  }

  async detect(
    video: HTMLVideoElement,
    timestamp: number,
    manos: Manos = 'ambas',
    rostroContinuo = true
  ): Promise<Detection> {
    if (this.local) return this.local.detect(video, timestamp, manos, undefined, rostroContinuo);
    if (!this.ready || !this.worker) throw new Error('El seguimiento requiere reiniciarse.');
    const image =
      typeof VideoFrame === 'function'
        ? new VideoFrame(video, { timestamp: Math.round(timestamp * 1000) })
        : await createImageBitmap(video);
    try {
      return (await this.request({ kind: 'frame', image, timestamp, manos, rostroContinuo }))
        .detection!;
    } catch (error) {
      this.stopWorker(new Error('Se interrumpió el detector de cámara.'));
      throw error;
    }
  }

  getReadyStatus() {
    return this.ready;
  }
  private faceMs = 0;
  /** Intervalo del FaceLandmarker en ms (0 = cada cuadro); viaja al worker solo si cambia. */
  setFaceInterval(ms: number) {
    if (ms === this.faceMs) return;
    this.faceMs = ms;
    this.local?.setFaceInterval(ms);
    this.worker?.postMessage({ kind: 'face', ms });
  }
  resetTracking() {
    this.local?.resetTracking();
    this.worker?.postMessage({ kind: 'reset' });
  }
}
