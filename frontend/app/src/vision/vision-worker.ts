import { VisionService } from './vision-service';

export type Manos = Parameters<VisionService['detect']>[2];
export type Detection = ReturnType<VisionService['detect']>;
export type Work =
  | { kind: 'init' }
  | { kind: 'reset' }
  | { kind: 'face'; ms: number }
  | { kind: 'frame'; image: ImageBitmap | VideoFrame; timestamp: number; manos: Manos };
export type Reply = { id: number; detection?: Detection; error?: string };

const vision = new VisionService(true);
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
      const detection = vision.detect(data.image, data.timestamp, data.manos);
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
