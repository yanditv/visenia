import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

let detector: PoseLandmarker | undefined;
self.onmessage = async ({ data }) => {
  try {
    if (!data.image) {
      const files = await FilesetResolver.forVisionTasks('/wasm', true);
      detector = await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/models/pose_landmarker.task', delegate: 'CPU' },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.3,
        minPosePresenceConfidence: 0.3,
        minTrackingConfidence: 0.3,
      });
      self.postMessage({ ready: true });
    } else {
      const t = performance.now();
      const r = detector!.detectForVideo(data.image, data.timestamp);
      self.postMessage({
        result: { landmarks: r.landmarks, worldLandmarks: r.worldLandmarks },
        poseMs: performance.now() - t,
      });
    }
  } catch (error) {
    self.postMessage({ error: String(error) });
  } finally {
    data.image?.close();
  }
};
