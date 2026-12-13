export type CulturaAvatar = 'afroecuatoriana' | 'kichwa' | 'montubia';
export type GeneroAvatar = 'hombre' | 'mujer';

export interface AvatarCultural {
  id: string;
  cultura: CulturaAvatar;
  genero: GeneroAvatar;
  url: string;
}

export const AVATARES_CULTURALES: readonly AvatarCultural[] = [
  {
    id: 'afro-hombre',
    cultura: 'afroecuatoriana',
    genero: 'hombre',
    url: '/models/afro-hombre.vrm',
  },
  {
    id: 'afro-mujer',
    cultura: 'afroecuatoriana',
    genero: 'mujer',
    url: '/models/afro-mujer.vrm',
  },
  {
    id: 'kichwa-hombre',
    cultura: 'kichwa',
    genero: 'hombre',
    url: '/models/kichwa-hombre.vrm',
  },
  {
    id: 'kichwa-mujer',
    cultura: 'kichwa',
    genero: 'mujer',
    url: '/models/kichwa-mujer.vrm',
  },
  {
    id: 'montubio-hombre',
    cultura: 'montubia',
    genero: 'hombre',
    url: '/models/montubio-hombre.vrm',
  },
  {
    id: 'montubio-mujer',
    cultura: 'montubia',
    genero: 'mujer',
    url: '/models/montubio-mujer.vrm',
  },
];

export const AVATAR_PREDETERMINADO = 'afro-hombre';
export const AVATAR_STORAGE_KEY = 'visenia:avatar-cultural';

export function buscarAvatar(id: string | null | undefined): AvatarCultural {
  return (
    AVATARES_CULTURALES.find((avatar) => avatar.id === id) ??
    AVATARES_CULTURALES.find((avatar) => avatar.id === AVATAR_PREDETERMINADO) ??
    AVATARES_CULTURALES[0]
  );
}

export function culturasAvatar(): CulturaAvatar[] {
  const culturas: CulturaAvatar[] = [];
  for (const avatar of AVATARES_CULTURALES) {
    if (!culturas.includes(avatar.cultura)) {
      culturas.push(avatar.cultura);
    }
  }
  return culturas;
}

export function leerAvatarGuardado(storage?: Pick<Storage, 'getItem'> | null): AvatarCultural {
  try {
    return buscarAvatar(storage?.getItem(AVATAR_STORAGE_KEY));
  } catch {
    return buscarAvatar(AVATAR_PREDETERMINADO);
  }
}

export function guardarAvatar(id: string, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    storage?.setItem(AVATAR_STORAGE_KEY, buscarAvatar(id).id);
  } catch {
    // El almacenamiento local puede estar bloqueado; la selección sigue activa en sesión.
  }
}
