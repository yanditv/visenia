/**
 * Saneamiento de materiales VRM exportados (RF-42): opacidad, recorte alfa, dientes y córneas.
 */
import * as THREE from 'three';

/**
 * Corrige materiales sólidos exportados con alphaMode=BLEND y recorta córneas sin transmisión,
 * preservando transparencia suave en cejas, pestañas y tarjetas de cabello.
 */
export function sanitizeVrmMaterials(scene: Pick<THREE.Object3D, 'traverse'>): void {
  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of materials) {
      if (!mat) continue;
      const name = mat.name ?? '';
      if (/(eyebrow|eyelash|afro|ponytail|pelo)/i.test(name)) continue;
      if (/teeth/i.test(name)) {
        mat.alphaTest = 0.5;
        mat.transparent = false;
        mat.depthWrite = true;
        mat.needsUpdate = true;
        continue;
      }
      if (/high-poly/i.test(name)) {
        mat.side = THREE.FrontSide;
        const physical = mat as THREE.MeshPhysicalMaterial;
        if (!(physical.transmission > 0)) {
          mat.alphaTest = 0.5;
          mat.transparent = false;
          mat.depthWrite = true;
        }
        mat.needsUpdate = true;
        continue;
      }
      if (mat.transparent) {
        mat.transparent = false;
        mat.depthWrite = true;
        mat.alphaTest = 0;
        mat.needsUpdate = true;
      }
    }
  });
}
