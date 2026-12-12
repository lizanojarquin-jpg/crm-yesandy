"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ANCHO_LISTA, limitarAncho } from "@/lib/vista";
import { useVista } from "../vista";

/**
 * Celular: la lista ocupa la pantalla y la conversación se abre encima.
 * Computadora: lista a la izquierda (se puede esconder y cambiar de ancho arrastrando el borde) y conversación a la derecha.
 */
export function RejillaBandeja({ conChat, lista, children }: { conChat: boolean; lista: ReactNode; children: ReactNode }) {
  const { vista, cambiar } = useVista();
  // Mientras se arrastra el borde se usa este ancho; al soltar se guarda.
  const [arrastre, setArrastre] = useState<number | null>(null);
  const inicio = useRef({ x: 0, ancho: 0 });
  const ancho = arrastre ?? vista.ancho;
  const sinLista = conChat && !vista.lista;

  return (
    <div
      style={{ "--ancho-lista": `${ancho}px` } as CSSProperties}
      className={`md:flex md:h-full md:flex-col lg:grid lg:grid-rows-[minmax(0,1fr)] ${
        sinLista ? "lg:grid-cols-[minmax(0,1fr)]" : "lg:grid-cols-[var(--ancho-lista)_minmax(0,1fr)]"
      } ${arrastre !== null ? "cursor-col-resize select-none" : ""}`}
    >
      <section
        className={`${conChat ? "hidden" : "flex"} ${sinLista ? "" : "lg:flex"} min-h-0 flex-col md:flex-1 lg:relative lg:border-r lg:border-border lg:bg-surface`}
      >
        {lista}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Ancho de la lista de chats"
          aria-valuemin={ANCHO_LISTA.min}
          aria-valuemax={ANCHO_LISTA.max}
          aria-valuenow={ancho}
          tabIndex={0}
          title="Arrastra para cambiar el ancho · doble clic para dejarlo normal"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            inicio.current = { x: e.clientX, ancho };
            setArrastre(ancho);
          }}
          onPointerMove={(e) => {
            if (arrastre === null) return;
            setArrastre(limitarAncho(inicio.current.ancho + e.clientX - inicio.current.x));
          }}
          onPointerUp={() => {
            if (arrastre !== null) cambiar({ ancho: arrastre });
            setArrastre(null);
          }}
          onPointerCancel={() => setArrastre(null)}
          onDoubleClick={() => cambiar({ ancho: ANCHO_LISTA.normal })}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              cambiar({ ancho: limitarAncho(vista.ancho + (e.key === "ArrowRight" ? 20 : -20)) });
            }
          }}
          className={`absolute inset-y-0 -right-1 z-10 hidden w-2 cursor-col-resize outline-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:transition hover:after:bg-accent/60 focus-visible:after:bg-accent lg:block ${
            arrastre !== null ? "after:bg-accent" : ""
          }`}
        />
      </section>
      {children}
    </div>
  );
}
