"use client";

import { useEffect } from "react";
import Link from "next/link";
import { quitarSaliente, reintentarSaliente, useSalientes } from "./salientes";

/** Lo que va saliendo en este chat, debajo del último mensaje. `guardados`: mensajes que ya se ven en el chat. */
export function ListaSalientes({
  conversationId,
  guardados,
  onEditar,
}: {
  conversationId: string;
  guardados: string[];
  onEditar?: (texto: string) => void;
}) {
  const todos = useSalientes();
  const yaSeVe = (messageId?: string | null) => Boolean(messageId && guardados.includes(messageId));
  const visibles = todos.filter((s) => s.conversationId === conversationId && !yaSeVe(s.messageId));
  const listos = todos
    .filter((s) => yaSeVe(s.messageId))
    .map((s) => s.id)
    .join();
  useEffect(() => {
    if (listos) listos.split(",").forEach(quitarSaliente);
  }, [listos]);
  if (!visibles.length) return null;
  return (
    <ul className="mb-2 flex max-h-48 flex-col items-end gap-1.5 overflow-y-auto" aria-live="polite">
      {visibles.map((s) => (
        <li key={s.id} className="max-w-[85%]">
          <p
            className={`rounded-2xl rounded-br-md bg-accent px-3 py-2 text-sm break-words whitespace-pre-wrap text-accent-foreground ${
              s.estado === "enviado" ? "" : "opacity-75"
            }`}
          >
            {s.texto}
          </p>
          {s.estado === "error" ? (
            <div role="alert" className="mt-0.5 text-right text-xs text-danger">
              <p>No se envió. {s.error}</p>
              <p className="flex justify-end gap-4 font-semibold">
                <button type="button" className="py-1.5" onClick={() => reintentarSaliente(s)}>
                  Reintentar
                </button>
                {onEditar && (
                  <button
                    type="button"
                    className="py-1.5"
                    onClick={() => {
                      onEditar(s.texto);
                      quitarSaliente(s.id);
                    }}
                  >
                    Editar
                  </button>
                )}
                <button type="button" className="py-1.5 text-muted" onClick={() => quitarSaliente(s.id)}>
                  Descartar
                </button>
              </p>
            </div>
          ) : (
            <p className="mt-0.5 text-right text-[11px] text-muted">{s.estado === "enviado" ? "✓ Enviado" : "Enviando…"}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Aviso en toda la bandeja cuando falló un mensaje de otro chat. */
export function AvisoNoEnviados({ abierta }: { abierta?: string }) {
  const fallidos = useSalientes().filter((s) => s.estado === "error" && s.conversationId !== abierta);
  if (!fallidos.length) return null;
  return (
    <ul className="fixed inset-x-3 top-16 z-20 flex flex-col gap-1.5 md:left-auto md:w-96" role="alert">
      {fallidos.map((s) => (
        <li key={s.id} className="flex items-center gap-3 rounded-xl border border-danger bg-surface px-3 py-2 text-sm shadow-lg">
          <span className="min-w-0 flex-1 truncate">
            No se envió tu mensaje a <b>{s.cliente}</b>
          </span>
          <Link href={`/c/${s.conversationId}`} prefetch={false} className="py-1 font-semibold text-accent">
            Ver
          </Link>
          <button type="button" aria-label="Descartar" className="p-1 text-muted" onClick={() => quitarSaliente(s.id)}>
            ✕
          </button>
        </li>
      ))}
    </ul>
  );
}
