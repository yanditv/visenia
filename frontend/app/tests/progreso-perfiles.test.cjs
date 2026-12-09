const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { ProgresoService } = load('src/progreso/progreso-service.ts');

function createStorage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
  };
}

test('crea perfiles sin contraseña, evita duplicados y cambia de perfil activo', () => {
  const storage = createStorage();
  const service = new ProgresoService({ storage, useIndexedDb: false });
  assert.equal(service.getPerfilActivo().nombre, 'Aprendiz');

  assert.throws(() => service.crearPerfil('   '), /nombre/i);
  const ana = service.crearPerfil('Ana');
  assert.equal(service.getPerfilActivo().id, ana.id);
  assert.throws(() => service.crearPerfil('ana'), /Ya existe/);

  service.crearPerfil('Carlos');
  assert.equal(service.getPerfiles().length, 3);
  service.cambiarPerfil(ana.id);
  assert.equal(service.getPerfilActivo().nombre, 'Ana');
});

test('estrellas por seña nunca disminuyen al repetir un intento y acumula XP', () => {
  const storage = createStorage();
  const service = new ProgresoService({ storage, useIndexedDb: false });

  const primero = service.registrarIntento({
    idReferencia: 'ref-hola',
    estrellas: 3,
    puntajeGlobal: 92,
    aprobado: true,
  });
  assert.equal(primero.estrellasActuales, 3);
  assert.equal(primero.nuevoRecord, true);
  assert.ok(primero.xpGanado > 0);
  const xpTrasPrimero = service.getPerfilActivo().xp;

  const segundo = service.registrarIntento({
    idReferencia: 'ref-hola',
    estrellas: 1,
    puntajeGlobal: 60,
    aprobado: false,
  });
  assert.equal(segundo.estrellasActuales, 3);
  assert.equal(segundo.nuevoRecord, false);
  assert.equal(service.getProgresoSena('ref-hola').mejorPuntaje, 92);
  assert.equal(service.getProgresoSena('ref-hola').intentos, 2);
  assert.ok(service.getPerfilActivo().xp >= xpTrasPrimero);
});

test('desbloquea unidad siguiente al obtener >= 2 estrellas en 8 de 10 señas', () => {
  const storage = createStorage();
  const service = new ProgresoService({ storage, useIndexedDb: false });
  const idsUnidad1 = Array.from({ length: 10 }, (_, i) => `ref-u1-${i + 1}`);
  const getIds = (u) => (u === 1 ? idsUnidad1 : u === 2 ? ['ref-u2-1'] : []);

  let estado = service.evaluarDesbloqueoUnidad(2, getIds);
  assert.equal(estado.desbloqueada, false);
  assert.equal(estado.requeridas, 8);

  for (let i = 0; i < 7; i++) {
    service.registrarIntento({
      idReferencia: idsUnidad1[i],
      estrellas: 2,
      puntajeGlobal: 78,
      aprobado: true,
    });
  }
  service.registrarIntento({
    idReferencia: idsUnidad1[7],
    estrellas: 1,
    puntajeGlobal: 55,
    aprobado: false,
  });
  estado = service.evaluarDesbloqueoUnidad(2, getIds);
  assert.equal(estado.completadas, 7);
  assert.equal(estado.desbloqueada, false);

  service.registrarIntento({
    idReferencia: idsUnidad1[7],
    estrellas: 2,
    puntajeGlobal: 80,
    aprobado: true,
  });
  estado = service.evaluarDesbloqueoUnidad(2, getIds);
  assert.equal(estado.completadas, 8);
  assert.equal(estado.desbloqueada, true);
});

test('persiste estado entre sesiones, aísla preferencias y rechaza JSON corrupto', () => {
  const storage = createStorage();
  const s1 = new ProgresoService({ storage, useIndexedDb: false });
  const p2 = s1.crearPerfil('Lucía');
  s1.actualizarPreferencias({ size: '24', contrast: true, hand: 'izquierda' });
  s1.registrarIntento({
    idReferencia: 'ref-hola',
    estrellas: 2,
    puntajeGlobal: 82,
    aprobado: true,
  });
  const backup = s1.exportarJson();

  const s2 = new ProgresoService({ storage, useIndexedDb: false });
  assert.equal(s2.getPerfilActivo().id, p2.id);
  assert.deepEqual(s2.getPerfilActivo().preferencias, {
    size: '24',
    contrast: true,
    hand: 'izquierda',
  });
  assert.equal(s2.getProgresoSena('ref-hola').estrellas, 2);

  s2.cambiarPerfil('perfil-local-1');
  assert.deepEqual(s2.getPerfilActivo().preferencias, {
    size: '18',
    contrast: false,
    hand: 'derecha',
  });

  assert.throws(() => s2.importarJson('{corrupto'), /JSON válido/);
  assert.throws(() => s2.importarJson(JSON.stringify({ schema_version: '0.0.1' })), /versión/i);
  assert.equal(s2.getPerfiles().length, 2);

  const s3 = new ProgresoService({ storage: createStorage(), useIndexedDb: false });
  s3.importarJson(backup);
  assert.equal(s3.getPerfilActivo().nombre, 'Lucía');
  assert.equal(s3.getProgresoSena('ref-hola').estrellas, 2);
});
