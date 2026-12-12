// Cómo quiere ver cada persona el CRM en la computadora. Se guarda en una cookie por dispositivo
// para que la pantalla salga bien desde el servidor (sin saltos al cargar).
export const COOKIE_VISTA = "yesandy_vista";

export const ANCHO_LISTA = { min: 300, max: 640, normal: 380 };

export type Vista = {
  /** Menú lateral con nombres (true) o solo iconos (false). */
  menu: boolean;
  /** Lista de chats visible junto a la conversación abierta. */
  lista: boolean;
  /** Ficha del contacto fija a la derecha (pantallas grandes). */
  ficha: boolean;
  /** Ancho de la lista de chats, en píxeles. */
  ancho: number;
};

export const VISTA_NORMAL: Vista = { menu: true, lista: true, ficha: true, ancho: ANCHO_LISTA.normal };

export function limitarAncho(n: number) {
  return Math.round(Math.min(ANCHO_LISTA.max, Math.max(ANCHO_LISTA.min, n)));
}

export function leerVista(valor: string | undefined): Vista {
  if (!valor) return VISTA_NORMAL;
  try {
    const v = JSON.parse(decodeURIComponent(valor)) as Partial<Vista>;
    return {
      menu: typeof v.menu === "boolean" ? v.menu : VISTA_NORMAL.menu,
      lista: typeof v.lista === "boolean" ? v.lista : VISTA_NORMAL.lista,
      ficha: typeof v.ficha === "boolean" ? v.ficha : VISTA_NORMAL.ficha,
      ancho: typeof v.ancho === "number" && Number.isFinite(v.ancho) ? limitarAncho(v.ancho) : VISTA_NORMAL.ancho,
    };
  } catch {
    return VISTA_NORMAL;
  }
}
