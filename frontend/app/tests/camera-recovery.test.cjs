const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CameraService } = require('./load-ts.cjs')('src/camera/camera-service.ts');

test('una cámara perdida se libera y el evento de una cámara anterior se ignora', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let track;
  let stops = 0;
  let recuperaciones = 0;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => {
          track = new EventTarget();
          track.stop = () => stops++;
          return { getTracks: () => [track], getVideoTracks: () => [track], active: true };
        },
      },
    },
  });
  try {
    const video = { srcObject: null, play: async () => {} };
    const camera = new CameraService(video, () => recuperaciones++);
    await camera.start();
    track.dispatchEvent(new Event('ended'));
    assert.equal(video.srcObject, null);
    assert.equal(recuperaciones, 1);
    await camera.start();
    const anterior = track;
    const actual = await camera.start();
    anterior.dispatchEvent(new Event('ended'));
    assert.equal(video.srcObject, actual);
    assert.equal(recuperaciones, 1);
    camera.stop();
    assert.equal(stops, 3);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else delete globalThis.navigator;
  }
});
