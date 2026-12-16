const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const load = require('./load-ts.cjs');
const { boot, flush } = require('./main-harness.cjs');

const {
  AVATARES_CULTURALES,
  AVATAR_PREDETERMINADO,
  AVATAR_STORAGE_KEY,
  buscarAvatar,
  culturasAvatar,
  leerAvatarGuardado,
  guardarAvatar,
} = load('src/avatar/avatar-catalogo.ts');
const { VRM_MODEL_URL } = load('src/avatar/vrm-avatar-viewer.ts');

const HUESOS_RETARGETING = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'jaw',
  ...['left', 'right'].flatMap((side) => [
    `${side}Shoulder`,
    `${side}UpperArm`,
    `${side}LowerArm`,
    `${side}Hand`,
    `${side}ThumbMetacarpal`,
    `${side}ThumbProximal`,
    `${side}ThumbDistal`,
    `${side}IndexProximal`,
    `${side}IndexIntermediate`,
    `${side}IndexDistal`,
    `${side}MiddleProximal`,
    `${side}MiddleIntermediate`,
    `${side}MiddleDistal`,
    `${side}RingProximal`,
    `${side}RingIntermediate`,
    `${side}RingDistal`,
    `${side}LittleProximal`,
    `${side}LittleIntermediate`,
    `${side}LittleDistal`,
  ]),
];

test('catálogo cultural tiene 10 avatares en 5 culturas y fallback seguro de almacenamiento', () => {
  assert.equal(AVATARES_CULTURALES.length, 10);
  const culturas = culturasAvatar();
  assert.deepEqual(culturas, ['afroecuatoriana', 'kichwa', 'montubia', 'mestiza', 'shuar']);
  const ids = new Set(AVATARES_CULTURALES.map((a) => a.id));
  assert.equal(ids.size, 10);

  for (const cultura of culturas) {
    const generos = AVATARES_CULTURALES.filter((a) => a.cultura === cultura).map((a) => a.genero);
    assert.deepEqual(generos.sort(), ['hombre', 'mujer']);
  }

  assert.equal(buscarAvatar('xxx').id, AVATAR_PREDETERMINADO);
  assert.equal(buscarAvatar(undefined).id, AVATAR_PREDETERMINADO);

  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  guardarAvatar('kichwa-mujer', storage);
  assert.equal(store.get(AVATAR_STORAGE_KEY), 'kichwa-mujer');
  assert.equal(leerAvatarGuardado(storage).id, 'kichwa-mujer');

  const brokenStorage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  };
  assert.doesNotThrow(() => guardarAvatar('afro-mujer', brokenStorage));
  assert.equal(leerAvatarGuardado(brokenStorage).id, AVATAR_PREDETERMINADO);
});

test('cada modelo VRM cultural existe y cumple estructura VRM 1.0, huesos y expresión aa', () => {
  for (const avatar of AVATARES_CULTURALES) {
    const filePath = path.join(__dirname, '../public', avatar.url);
    assert.equal(fs.existsSync(filePath), true, `falta archivo ${avatar.url}`);
    const bytes = fs.readFileSync(filePath);
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
    const vrm = gltf.extensions?.VRMC_vrm;
    assert.equal(vrm?.specVersion, '1.0', `${avatar.id}: versión VRM`);
    const bones = vrm?.humanoid?.humanBones ?? {};
    for (const bone of HUESOS_RETARGETING) {
      assert.ok(bones[bone], `${avatar.id}: falta hueso ${bone}`);
    }
    const aaBinds = vrm?.expressions?.preset?.aa?.morphTargetBinds ?? [];
    assert.ok(aaBinds.length > 0, `${avatar.id}: expresión aa sin morphTargetBinds`);
  }
});

test('el avatar predeterminado mestizo-hombre coincide con VRM_MODEL_URL', () => {
  assert.equal(buscarAvatar(AVATAR_PREDETERMINADO).url, VRM_MODEL_URL);
});

test('cambiar el selector de avatar cultural durante la práctica carga el nuevo modelo', async () => {
  const app = boot();
  await flush();
  await app.card(1).click();
  assert.deepEqual(app.avatarUrls, [VRM_MODEL_URL]);

  const select = app.element('select-avatar-cultural');
  select.value = 'kichwa-mujer';
  await select.listeners.change();
  await flush();

  assert.equal(app.avatarUrls.at(-1), '/models/kichwa-mujer.vrm');
  assert.equal(app.counts.avatar, 2);
});
