import type { ReactNode } from "react";
import { headers } from "next/headers";
import type { Filtros } from "@/lib/inbox/filtros";
import { ListaConversaciones } from "./lista";
import { TiempoReal } from "./tiempo-real";
import { AvisoNoEnviados } from "./conversacion/lista-salientes";

/**
 * Celular: la lista ocupa la pantalla y la conversación se abre encima.
 * Escritorio: lista a la izquierda y conversación a la derecha.
 */
export async function BandejaShell({
  filtros,
  activeId,
  usuarioId,
  ruta,
  esAdmin,
  children,
}: {
  filtros: Filtros;
  activeId?: string;
  usuarioId: string;
  ruta: string;
  esAdmin: boolean;
  children: ReactNode;
}) {
  // En el celular, con un chat abierto la lista no se ve: no se carga ni se manda (son 150 filas en cada refresco).
  const sinLista = activeId && /Mobi/i.test((await headers()).get("user-agent") ?? "");
  return (
    <div className="lg:grid lg:h-dvh lg:grid-cols-[340px_minmax(0,1fr)]">
      <TiempoReal abierta={activeId} />
      <AvisoNoEnviados abierta={activeId} />
      <section className={`${activeId ? "hidden lg:flex" : "flex"} min-h-0 flex-col lg:border-r lg:border-border lg:bg-surface`}>
        {!sinLista && <ListaConversaciones filtros={filtros} activeId={activeId} usuarioId={usuarioId} ruta={ruta} esAdmin={esAdmin} />}
      </section>
      {children}
    </div>
  );
}
