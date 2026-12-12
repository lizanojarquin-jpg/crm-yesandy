"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { COOKIE_VISTA, type Vista } from "@/lib/vista";
import type { Rol } from "@/lib/usuarios";
import { NavLinks } from "./nav-links";

type Contexto = { vista: Vista; cambiar: (cambios: Partial<Vista>) => void };

const VistaCtx = createContext<Contexto | null>(null);

export function VistaProvider({ inicial, children }: { inicial: Vista; children: ReactNode }) {
  const [vista, setVista] = useState(inicial);
  const primera = useRef(true);

  useEffect(() => {
    if (primera.current) {
      primera.current = false;
      return;
    }
    document.cookie = `${COOKIE_VISTA}=${encodeURIComponent(JSON.stringify(vista))}; path=/; max-age=31536000; samesite=lax`;
  }, [vista]);

  return (
    <VistaCtx.Provider value={{ vista, cambiar: (c) => setVista((v) => ({ ...v, ...c })) }}>{children}</VistaCtx.Provider>
  );
}

export function useVista() {
  const ctx = useContext(VistaCtx);
  if (!ctx) throw new Error("useVista va dentro de VistaProvider");
  return ctx;
}

/** Barra lateral de escritorio: completa o solo con iconos. */
export function BarraLateral({ rol, pie, pieCompacto }: { rol: Rol; pie: ReactNode; pieCompacto: ReactNode }) {
  const { vista, cambiar } = useVista();
  const abierta = vista.menu;
  return (
    <aside className={`hidden shrink-0 flex-col border-r border-border bg-surface md:flex ${abierta ? "w-60" : "w-16"}`}>
      <div className={`flex items-center py-5 ${abierta ? "justify-between pr-3 pl-5" : "justify-center"}`}>
        {abierta && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Yesandy</p>
            <p className="text-sm text-muted">CRM</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => cambiar({ menu: !abierta })}
          aria-label={abierta ? "Achicar el menú" : "Agrandar el menú"}
          title={abierta ? "Achicar el menú" : "Agrandar el menú"}
          className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-background hover:text-foreground"
        >
          <IconoPanel lado="izquierda" />
        </button>
      </div>
      <nav className={`flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto ${abierta ? "px-3" : "px-2"}`}>
        <NavLinks rol={rol} variante="lateral" compacto={!abierta} />
      </nav>
      {abierta ? pie : pieCompacto}
    </aside>
  );
}

/** Icono de un panel lateral (izquierda o derecha). */
export function IconoPanel({ lado }: { lado: "izquierda" | "derecha" }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d={lado === "izquierda" ? "M9 4v16" : "M15 4v16"} />
    </svg>
  );
}
