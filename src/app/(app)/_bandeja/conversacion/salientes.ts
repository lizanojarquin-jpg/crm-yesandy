"use client";

import { useSyncExternalStore } from "react";
import { reportarFalla } from "@/lib/diagnostico-cliente";

// Mensajes de texto que van saliendo. Viven fuera del chat: la caja queda libre al instante, se puede
// cambiar de conversación mientras salen y, si uno falla, no se pierde.

export type Saliente = {
  /** También es la llave contra envíos dobles: reintentar usa la misma. */
  id: string;
  conversationId: string;
  cliente: string;
  texto: string;
  privado: boolean;
  estado: "enviando" | "enviado" | "error";
  error?: string;
  messageId?: string | null;
};

const VACIO: Saliente[] = [];
let lista: Saliente[] = VACIO;
const oyentes = new Set<() => void>();
/** Último envío de cada chat: los mensajes salen en el orden en que se escribieron. */
const colas = new Map<string, Promise<void>>();

function avisarAntesDeCerrar(e: BeforeUnloadEvent) {
  e.preventDefault();
}

function cambiar(nueva: Saliente[]) {
  lista = nueva;
  // Al cerrar o recargar la página se perdería lo que no ha salido.
  if (lista.some((s) => s.estado !== "enviado")) window.addEventListener("beforeunload", avisarAntesDeCerrar);
  else window.removeEventListener("beforeunload", avisarAntesDeCerrar);
  oyentes.forEach((f) => f());
}
const actualizar = (id: string, c: Partial<Saliente>) => cambiar(lista.map((s) => (s.id === id ? { ...s, ...c } : s)));

export function quitarSaliente(id: string) {
  if (lista.some((s) => s.id === id)) cambiar(lista.filter((s) => s.id !== id));
}

function suscribir(f: () => void) {
  oyentes.add(f);
  return () => {
    oyentes.delete(f);
  };
}

export function useSalientes() {
  return useSyncExternalStore(
    suscribir,
    () => lista,
    () => VACIO,
  );
}

/** Espera a que salga el texto pendiente del chat (para que una foto no se le adelante). */
export const esperarSalientes = (conversationId: string) => colas.get(conversationId) ?? Promise.resolve();

export function mandarTexto(p: Pick<Saliente, "conversationId" | "cliente" | "texto" | "privado">) {
  const s: Saliente = { ...p, id: crypto.randomUUID(), estado: "enviando" };
  cambiar([...lista, s]);
  encolar(s);
}

export function reintentarSaliente(s: Saliente) {
  actualizar(s.id, { estado: "enviando", error: undefined });
  encolar(s);
}

function encolar(s: Saliente) {
  colas.set(
    s.conversationId,
    esperarSalientes(s.conversationId).then(() => despachar(s)),
  );
}

async function despachar(s: Saliente) {
  const fd = new FormData();
  fd.set("mensaje", s.texto);
  fd.set("idem", s.id);
  if (s.privado) fd.set("privado", "1");
  try {
    const res = await fetch(`/api/enviar/${s.conversationId}`, { method: "POST", body: fd, signal: AbortSignal.timeout(70_000) });
    if (res.redirected) {
      actualizar(s.id, { estado: "error", error: "Se cerró tu sesión. Copia el mensaje, vuelve a entrar y envíalo." });
      return;
    }
    const r = (await res.json()) as { ok: boolean; mensaje: string; messageId?: string | null; refrescar?: boolean };
    if (r.ok) {
      actualizar(s.id, { estado: "enviado", messageId: r.messageId });
      // Se quita al aparecer en el chat; esto es por si el chat ya no está abierto.
      setTimeout(() => quitarSaliente(s.id), 15_000);
    } else actualizar(s.id, { estado: "error", error: r.mensaje });
    if (r.ok || r.refrescar) window.dispatchEvent(new Event("crm:refrescar"));
  } catch (e) {
    reportarFalla("enviar mensaje", e);
    actualizar(s.id, { estado: "error", error: "Se cortó la conexión. Revisa si ya aparece en el chat antes de reintentar." });
  }
}
