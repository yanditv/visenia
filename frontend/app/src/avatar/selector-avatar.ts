/**
 * Selector de avatar cultural (RF-10, RF-42): llena el `<select>` agrupado por cultura, recuerda la
 * elección en el almacenamiento local y carga el modelo elegido sin carreras entre descargas.
 */
import { avatarCulturalMensajes } from '../../i18n/es-EC/mensajes';
import {
  AVATARES_CULTURALES,
  buscarAvatar,
  culturasAvatar,
  guardarAvatar,
  leerAvatarGuardado,
  type AvatarCultural,
} from './avatar-catalogo';

/** Lo único que el selector necesita del visor 3D. */
export interface CargadorAvatar {
  loadModel(url: string): Promise<unknown>;
}

export interface DepsSelectorAvatar {
  documento: Pick<Document, 'createElement'>;
  select: HTMLSelectElement;
  almacen: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** El visor puede no existir aún: se crea al abrir la primera práctica. */
  visor: () => CargadorAvatar | null;
}

export interface SelectorAvatar {
  seleccionado(): AvatarCultural;
  /** Toma la opción actual del `<select>`, la guarda y la devuelve. */
  sincronizar(): AvatarCultural;
  /** Carga el modelo elegido; si cambia la elección mientras carga, repite hasta coincidir. */
  cargar(): Promise<void>;
}

/** `localStorage` si el navegador lo permite; `null` en Node o con almacenamiento bloqueado. */
export function almacenLocal(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function etiquetaAvatar(avatar: AvatarCultural): string {
  return avatarCulturalMensajes.opcion(
    avatarCulturalMensajes.culturas[avatar.cultura],
    avatarCulturalMensajes.generos[avatar.genero]
  );
}

export function crearSelectorAvatar(deps: DepsSelectorAvatar): SelectorAvatar {
  const { documento, select, almacen } = deps;
  let seleccionado = leerAvatarGuardado(almacen);
  let urlCargada: string | null = null;
  let carga: Promise<unknown> | null = null;

  for (const cultura of culturasAvatar()) {
    const group = documento.createElement('optgroup');
    group.label = avatarCulturalMensajes.culturas[cultura];
    for (const avatar of AVATARES_CULTURALES.filter((item) => item.cultura === cultura)) {
      const opt = documento.createElement('option');
      opt.value = avatar.id;
      opt.textContent = etiquetaAvatar(avatar);
      group.append(opt);
    }
    select.append(group);
  }
  select.value = seleccionado.id;

  return {
    seleccionado: () => seleccionado,
    sincronizar() {
      seleccionado = buscarAvatar(select.value);
      guardarAvatar(seleccionado.id, almacen);
      return seleccionado;
    },
    async cargar() {
      let visor = deps.visor();
      while (visor && urlCargada !== seleccionado.url) {
        const url = seleccionado.url;
        carga ??= visor
          .loadModel(url)
          .then(() => {
            urlCargada = url;
          })
          .finally(() => {
            carga = null;
          });
        await carga;
        visor = deps.visor();
      }
    },
  };
}
