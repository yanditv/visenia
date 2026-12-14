/**
 * Anatomía del rig VRM normalizado (RF-42, ADR-002): límites de la muñeca, reparto del giro del
 * antebrazo, colisiones con cabeza y torso y pose de brazo en reposo.
 * Funciones puras, sin DOM ni WebGL.
 */
import * as THREE from 'three';

/** Ángulo del brazo en reposo respecto de la pose en T del rig normalizado. */
export const ARM_REST_ANGLE = 1.32;

/**
 * Límites anatómicos de la muñeca (rad) en el rig normalizado, cuya palma en reposo mira a -Y:
 * flexión y extensión giran en Z; desviación radial y cubital, en Y. Se aplican como elipse.
 */
export const MUNECA_FLEXION = 1.05;
export const MUNECA_DESVIACION = 0.6;
/**
 * Giro (pronación y supinación) total admitido entre antebrazo y mano desde la palma abajo del
 * reposo en T: algo más de media vuelta, porque LSEC usa la palma arriba. Y lo que queda en la mano.
 */
export const GIRO_TOTAL = Math.PI + 0.35;
export const GIRO_MANO = 0.5;
/** Parte del giro medido que hace el antebrazo, como en un brazo real; el resto queda en la muñeca. */
export const GIRO_ANTEBRAZO = 0.75;
/** Colisiones de la muñeca: radios (en anchos de hombro) de la cabeza y del torso, y holgura (m). */
export const CABEZA_RADIO = 0.33;
export const TORSO_RADIO = 0.4;
export const MUNECA_HOLGURA = 0.03;

export const EJE_X = new THREE.Vector3(1, 0, 0);

/** Separa `q` en swing·twist con el twist alrededor de `eje` (unitario; por defecto X). */
export function swingTwistX(
  q: THREE.Quaternion,
  eje: THREE.Vector3 = EJE_X
): { swing: THREE.Quaternion; giro: number } {
  const proyeccion = q.x * eje.x + q.y * eje.y + q.z * eje.z;
  const giro =
    Math.abs(proyeccion) < 1e-9 && Math.abs(q.w) < 1e-9 ? 0 : 2 * Math.atan2(proyeccion, q.w);
  const twist = new THREE.Quaternion().setFromAxisAngle(eje, giro);
  return { swing: q.clone().multiply(twist.invert()), giro: normalizarAngulo(giro) };
}

export function normalizarAngulo(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Limita un swing (sin componente X) a la elipse de flexión (Z) y desviación (Y). */
export function limitarSwing(
  swing: THREE.Quaternion,
  flexion = MUNECA_FLEXION,
  desviacion = MUNECA_DESVIACION
): THREE.Quaternion {
  const q = swing.clone().normalize();
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const seno = Math.hypot(q.y, q.z);
  if (seno < 1e-9) return new THREE.Quaternion();
  const angulo = 2 * Math.atan2(seno, q.w);
  const ry = (q.y / seno) * angulo,
    rz = (q.z / seno) * angulo;
  const k = (ry / desviacion) ** 2 + (rz / flexion) ** 2;
  if (k <= 1) return q;
  const f = 1 / Math.sqrt(k);
  const eje = new THREE.Vector3(0, ry * f, rz * f);
  const nuevo = eje.length();
  return new THREE.Quaternion().setFromAxisAngle(eje.normalize(), nuevo);
}

/**
 * Mueve `p` solo en Z hasta salir de la esfera (c, r). La posición en la imagen (X, Y) es lo
 * que la cámara mide bien; la profundidad es lo dudoso, así que es lo único que se corrige.
 */
export function fueraDeEsfera(p: THREE.Vector3, c: THREE.Vector3, r: number): boolean {
  const plano = (p.x - c.x) ** 2 + (p.y - c.y) ** 2;
  if (plano >= r * r) return false;
  // Se sale por el lado en que ya está: una mano tras la cabeza sigue detrás.
  const borde = Math.sqrt(r * r - plano);
  if (Math.abs(p.z - c.z) >= borde) return false;
  p.z = p.z >= c.z ? c.z + borde : c.z - borde;
  return true;
}

/** Igual que `fueraDeEsfera`, para la cápsula del segmento a–b (el punto más cercano en X, Y). */
export function fueraDeCapsula(
  p: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  r: number
): boolean {
  const ab = new THREE.Vector2(b.x - a.x, b.y - a.y);
  const t = THREE.MathUtils.clamp(
    new THREE.Vector2(p.x - a.x, p.y - a.y).dot(ab) / Math.max(ab.lengthSq(), 1e-10),
    0,
    1
  );
  return fueraDeEsfera(p, new THREE.Vector3().lerpVectors(a, b, t), r);
}

export function armRestQuat(side: 'left' | 'right', sway = 0): THREE.Quaternion {
  const angle = ARM_REST_ANGLE + sway;
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(0, 0, side === 'right' ? angle : -angle)
  );
}
