/// <reference types="vite/client" />

/**
 * Perfiles locales persistentes (RF-23, RF-24, RF-30, RF-31). La compilación pública del quiosco
 * conserva el avance anónimo en memoria; solo una compilación personal
 * (`VITE_VISENA_PERFILES=1`) guarda estrellas, XP y preferencias en IndexedDB y localStorage.
 */
export const PERFILES = import.meta.env.VITE_VISENA_PERFILES === '1';
