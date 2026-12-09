"use client";

import { useState } from "react";

/** Copia el resumen tal cual, listo para pegar en WhatsApp. */
export function Copiar({ texto }: { texto: string }) {
  const [listo, setListo] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(texto).catch(() => null);
        setListo(true);
        setTimeout(() => setListo(false), 2000);
      }}
      className="h-9 shrink-0 rounded-lg border border-border px-3 text-sm font-medium hover:bg-background"
    >
      {listo ? "Copiado ✓" : "Copiar para WhatsApp"}
    </button>
  );
}
