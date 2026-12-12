import type { ReactNode } from "react";
import { headers } from "next/headers";
import type { Filtros } from "@/lib/inbox/filtros";
import { ListaConversaciones } from "./lista";
import { TiempoReal } from "./tiempo-real";
import { AvisoNoEnviados } from "./conversacion/lista-salientes";
import { RejillaBandeja } from "./rejilla";

/** Bandeja: lista de chats y conversación abierta (el acomodo en pantalla lo hace RejillaBandeja). */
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
    <>
      <TiempoReal abierta={activeId} />
      <AvisoNoEnviados abierta={activeId} />
      <RejillaBandeja
        conChat={Boolean(activeId)}
        lista={!sinLista && <ListaConversaciones filtros={filtros} activeId={activeId} usuarioId={usuarioId} ruta={ruta} esAdmin={esAdmin} />}
      >
        {children}
      </RejillaBandeja>
    </>
  );
}
