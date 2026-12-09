"use client";

import { createContext, useContext, useRef, useState, useTransition, type ReactNode } from "react";
import { asignarVarias, eliminarVarias, marcarLeidasVarias, type ResultadoVarias } from "./acciones";

type Ctx = {
  activo: boolean;
  elegidas: Set<string>;
  alternar: (id: string) => void;
  empezar: (id?: string) => void;
};
const Seleccion = createContext<Ctx | null>(null);

/**
 * Elegir varias conversaciones de la bandeja (botón "Seleccionar" o mantener presionado un chat,
 * como en WhatsApp) para marcarlas leídas, asignarlas o eliminarlas.
 */
export function SeleccionProvider({
  ids,
  esAdmin,
  puedeEliminar,
  usuarioId,
  equipo,
  children,
}: {
  ids: string[];
  esAdmin: boolean;
  puedeEliminar: boolean;
  usuarioId: string;
  equipo: { id: string; display_name: string }[];
  children: ReactNode;
}) {
  const [activo, setActivo] = useState(false);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [aviso, setAviso] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();

  const alternar = (id: string) =>
    setElegidas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const empezar = (id?: string) => {
    setAviso(null);
    setActivo(true);
    setElegidas(new Set(id ? [id] : []));
  };
  const salir = () => {
    setActivo(false);
    setElegidas(new Set());
  };

  // Solo cuentan las que siguen en la lista (la lista se actualiza sola con mensajes nuevos).
  const visibles = ids.filter((id) => elegidas.has(id));
  const n = visibles.length;
  const todas = n === ids.length && n > 0;

  function correr(accion: () => Promise<ResultadoVarias>) {
    startTransition(async () => {
      try {
        const r = await accion();
        setAviso(r.mensaje);
        if (r.ok) salir();
      } catch {
        setAviso("Se cortó la conexión. Revisa la lista e intenta de nuevo.");
      }
    });
  }

  function eliminar() {
    const texto =
      `¿Eliminar ${n === 1 ? "esta conversación" : `estas ${n} conversaciones`} del CRM?\n\n` +
      "Se borran sus mensajes, fotos y audios del CRM y no se puede deshacer. En WhatsApp, Facebook e Instagram no se borra nada: " +
      "si el cliente vuelve a escribir, aparece como chat nuevo.";
    if (window.confirm(texto)) correr(() => eliminarVarias(visibles));
  }

  const boton = "h-9 shrink-0 rounded-lg border border-border px-3 text-[13px] font-medium disabled:opacity-40";

  return (
    <Seleccion.Provider value={{ activo, elegidas, alternar, empezar }}>
      {children}
      {/* Espacio para que la barra no tape los últimos chats en el celular. */}
      {activo && <div aria-hidden className="h-14 md:hidden" />}
      {aviso && !activo && (
        <p role="status" className="mx-4 my-2 rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent">
          {aviso}{" "}
          <button type="button" onClick={() => setAviso(null)} className="ml-1 text-xs underline">
            Cerrar
          </button>
        </p>
      )}
      {activo && (
        // En el celular tapa el menú de abajo mientras se elige (como en WhatsApp).
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.06)] md:sticky md:inset-x-auto">
          <div className="flex items-center gap-2">
            <button type="button" onClick={salir} aria-label="Dejar de seleccionar" className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-background">
              ✕
            </button>
            <p className="flex-1 text-sm font-semibold">{n === 0 ? "Toca los chats" : n === 1 ? "1 elegida" : `${n} elegidas`}</p>
            <button
              type="button"
              onClick={() => setElegidas(todas ? new Set() : new Set(ids))}
              className="h-9 shrink-0 rounded-lg px-2 text-[13px] font-medium text-accent"
            >
              {todas ? "Ninguna" : "Todas"}
            </button>
          </div>
          {aviso && <p role="alert" className="mt-1 text-xs text-danger">{aviso}</p>}
          <div className="mt-2 flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
            <button type="button" disabled={!n || pendiente} onClick={() => correr(() => marcarLeidasVarias(visibles))} className={boton}>
              Marcar leídas
            </button>
            {esAdmin ? (
              <select
                aria-label="Asignar las elegidas a"
                disabled={!n || pendiente}
                value=""
                onChange={(e) => {
                  const v = e.target.value;
                  if (v) correr(() => asignarVarias(visibles, v === "nadie" ? null : v));
                }}
                className={`${boton} bg-surface`}
              >
                <option value="">Asignar a…</option>
                {equipo.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name}
                  </option>
                ))}
                <option value="nadie">Sin asignar (libres)</option>
              </select>
            ) : (
              <button type="button" disabled={!n || pendiente} onClick={() => correr(() => asignarVarias(visibles, usuarioId))} className={boton}>
                Tomarlas yo
              </button>
            )}
            {puedeEliminar && (
              <button type="button" disabled={!n || pendiente} onClick={eliminar} className={`${boton} border-danger/40 text-danger`}>
                Eliminar
              </button>
            )}
            {pendiente && <span className="size-4 shrink-0 self-center animate-spin rounded-full border-2 border-accent border-t-transparent" />}
          </div>
        </div>
      )}
    </Seleccion.Provider>
  );
}

/** Botón de la cabecera para empezar a elegir. */
export function BotonSeleccionar() {
  const c = useContext(Seleccion);
  if (!c || c.activo) return null;
  return (
    <button type="button" onClick={() => c.empezar()} className="shrink-0 text-xs font-medium text-accent">
      Seleccionar
    </button>
  );
}

/** Un chat de la lista: con la selección activa, tocarlo lo elige en vez de abrirlo. */
export function FilaSeleccionable({ id, children }: { id: string; children: ReactNode }) {
  const c = useContext(Seleccion);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inicio = useRef<{ x: number; y: number } | null>(null);
  const largo = useRef(false);
  if (!c) return <>{children}</>;
  const elegida = c.activo && c.elegidas.has(id);

  const cancelar = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  return (
    <div
      className={`relative select-none [-webkit-touch-callout:none] ${elegida ? "bg-accent/10" : ""}`}
      onPointerDown={(e) => {
        if (c.activo || e.pointerType === "mouse") return;
        largo.current = false;
        inicio.current = { x: e.clientX, y: e.clientY };
        timer.current = setTimeout(() => {
          largo.current = true;
          navigator.vibrate?.(20);
          c.empezar(id);
        }, 450);
      }}
      onPointerMove={(e) => {
        // Al desplazar la lista no se elige nada.
        if (inicio.current && Math.hypot(e.clientX - inicio.current.x, e.clientY - inicio.current.y) > 10) cancelar();
      }}
      onPointerUp={cancelar}
      onPointerCancel={cancelar}
      onContextMenu={(e) => {
        if (largo.current || c.activo) e.preventDefault();
      }}
      onClickCapture={(e) => {
        if (largo.current) {
          // El toque largo ya eligió este chat: no se abre.
          largo.current = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (!c.activo) return;
        e.preventDefault();
        e.stopPropagation();
        c.alternar(id);
      }}
    >
      {c.activo && (
        <span
          aria-hidden
          className={`pointer-events-none absolute top-1/2 left-1.5 z-10 flex size-5 -translate-y-1/2 items-center justify-center rounded-full border-2 text-[11px] font-bold ${
            elegida ? "border-accent bg-accent text-accent-foreground" : "border-border bg-surface"
          }`}
        >
          {elegida ? "✓" : ""}
        </span>
      )}
      {c.activo ? (
        <div role="checkbox" aria-checked={elegida} aria-label="Elegir conversación" className="pl-5">
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
