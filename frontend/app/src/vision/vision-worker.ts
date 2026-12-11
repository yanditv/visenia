import { VisionService } from './vision-service';

export type Manos = Parameters<VisionService['detect']>[2];
export type Detection = ReturnType<VisionService['detect']>;
export type Work =
  | { kind: 'init' }
  | { kind: 'reset' }
  | { kind: 'face'; ms: number }
  | {
      kind: 'frame';
      image: ImageBitmap | VideoFrame;
      timestamp: number;
      manos: Manos;
      rostroContinuo?: boolean;
    };
export type Reply = { id: number; detection?: Detection; error?: string };

let vision = new VisionService(true);
let pose: Worker | undefined;
type ResultadoPose = NonNullable<Parameters<VisionService['detect']>[3]>['pose'];
function consultarPose(
  image?: VideoFrame | ImageBitmap,
  timestamp?: number
): Promise<ResultadoPose> {
  const worker = pose!;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error('Tiempo de espera de pose agotado')),
      image ? 3000 : 15000
    );
    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (data.error) reject(Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = () => {
      clearTimeout(timer);
      reject(Error('Falló el detector de pose'));
    };
    try {
      worker.postMessage({ image, timestamp }, image ? [image] : []);
    } catch (error) {
      clearTimeout(timer);
      image?.close();
      reject(error);
    }
  });
}
self.onmessage = async ({ data }: MessageEvent<Work & { id: number }>) => {
  if (data.kind === 'reset') {
    vision.resetTracking();
    return;
  }
  if (data.kind === 'face') {
    vision.setFaceInterval(data.ms);
    return;
  }
  try {
    if (data.kind === 'init') {
      if (typeof Worker === 'function' && navigator.hardwareConcurrency >= 4 && !pose) {
        try {
          pose = new Worker(new URL('./pose-worker.ts', import.meta.url), { type: 'module' });
          await consultarPose();
          vision.dispose();
          vision = new VisionService(true, true);
        } catch {
          pose?.terminate();
          pose = undefined;
        }
      }
      await vision.init();
      // Compile on a blank image while the learner watches the guide, without opening the camera.
      const blank = new OffscreenCanvas(640, 480);
      blank.getContext('2d')!.fillRect(0, 0, blank.width, blank.height);
      const image = blank.transferToImageBitmap();
      try {
        vision.detect(image, 0);
      } finally {
        image.close();
        vision.resetTracking();
      }
      self.postMessage({ id: data.id });
    } else {
      let concurrente: Parameters<VisionService['detect']>[3];
      if (pose) {
        try {
          const clon =
            'clone' in data.image ? data.image.clone() : await createImageBitmap(data.image);
          const [p, manual] = await Promise.all([
            consultarPose(clon, data.timestamp),
            Promise.resolve().then(() =>
              vision.medirManosYRostro(data.image, data.timestamp, data.rostroContinuo)
            ),
          ]);
          concurrente = { pose: p, ...manual };
        } catch {
          pose.terminate();
          pose = undefined;
          await vision.usarPoseLocal();
          // Evita volver a enviar el mismo timestamp al detector de manos.
          self.postMessage({ id: data.id, detection: { landmarks: {}, encuadreValido: false } });
          return;
        }
      }
      const detection = vision.detect(
        data.image,
        data.timestamp,
        data.manos,
        concurrente,
        data.rostroContinuo
      );
      self.postMessage({ id: data.id, detection });
    }
  } catch (error) {
    self.postMessage({
      id: data.id,
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    if (data.kind === 'frame') data.image.close();
  }
};
