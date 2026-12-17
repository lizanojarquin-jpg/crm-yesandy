import Link from "next/link";
import { Avatar, CanalPunto } from "@/components/ui/avatar";
import { Chip, ChipEnlace } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { contarListas, contarSinLeer, listarConversaciones, listarEquipo, POR_PAGINA } from "@/lib/inbox/queries";
import { conQs, qs, type Filtros } from "@/lib/inbox/filtros";
import { nombreContacto, PLATAFORMAS, SEGUIMIENTO, textoEtapa } from "@/lib/inbox/etiquetas";
import { horaCorta } from "@/lib/formato";
import { ventanaMensajes } from "@/lib/inbox/ventana";
import { getUsuarioActual } from "@/lib/auth";
import { SelectEtapa } from "./select-etapa";
import { SelectVendedora } from "./select-vendedora";
import { BotonSeleccionar, FilaSeleccionable, SeleccionProvider } from "./seleccion";

export async function ListaConversaciones({
  filtros,
  activeId,
  usuarioId,
  ruta,
  esAdmin,
}: {
  filtros: Filtros;
  activeId?: string;
  usuarioId: string;
  ruta: string;
  esAdmin: boolean;
}) {
  // esAdmin = administración o supervisión: ven todo y filtran por vendedora. Eliminar chats, solo administración.
  const puedeEliminar = (await getUsuarioActual()).rol === "admin";
  const f = esAdmin ? filtros : { ...filtros, vendedora: undefined };
  const [convs, equipo, sinLeer, cuentas] = await Promise.all([
    listarConversaciones(f, usuarioId, esAdmin),
    listarEquipo(),
    contarSinLeer(f, usuarioId),
    contarListas(f, usuarioId, esAdmin),
  ]);
  const nombres = new Map(equipo.map((p) => [p.id, p.display_name]));
  const vendedora = f.vendedora === "libres" ? "Sin tomar" : f.vendedora ? nombres.get(f.vendedora) : null;
  const q = qs(f);
  const enlace = (cambios: Partial<Filtros>) => conQs(ruta, qs(f, cambios));
  // Cambiar de lista quita los filtros que la dejarían vacía.
  const irALista = (lista: Filtros["lista"]) => enlace({ lista, buscar: undefined, sinLeer: undefined, cerradas: undefined, bloqueadas: undefined });
  const hayFiltros = Boolean(f.lista || f.canal || f.etapa || f.ver || f.sinLeer || f.cerradas || f.bloqueadas || f.buscar || f.vendedora);

  return (
    <SeleccionProvider
      ids={convs.map((c) => c.id)}
      esAdmin={esAdmin}
      puedeEliminar={puedeEliminar}
      usuarioId={usuarioId}
      equipo={equipo.map((p) => ({ id: p.id, display_name: p.display_name }))}
    >
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2 border-b border-border px-4 pt-4 pb-3">
        <div className="flex items-baseline justify-between">
          <h1 className="min-w-0 truncate text-lg font-semibold">
            {f.buscar ? "Búsqueda" : f.cerradas ? "Cerradas" : "Bandeja"}
            {vendedora && <span className="font-normal text-muted"> · {vendedora}</span>}
          </h1>
          <span className="flex shrink-0 items-baseline gap-3 text-xs text-muted">
            {f.pagina ? `Página ${f.pagina}` : `${convs.length === POR_PAGINA ? `${POR_PAGINA}+` : convs.length} conversaciones`}
            {convs.length > 0 && <BotonSeleccionar />}
          </span>
        </div>
        <nav aria-label="Listas" className="grid grid-cols-3 gap-1 rounded-xl bg-background p-1">
          {(
            [
              [undefined, "General", 0],
              ["pendientes", "Sin contestar", cuentas.pendientes],
              ["importante", "Seguimiento importante", cuentas.importante],
            ] as const
          ).map(([lista, texto, n]) => {
            const activa = f.lista === lista;
            return (
              <Link
                key={texto}
                href={irALista(lista)}
                prefetch={false}
                scroll={false}
                aria-current={activa ? "true" : undefined}
                className={`flex min-h-11 flex-col items-center justify-center rounded-lg px-1 py-1 text-center text-xs leading-tight font-medium ${
                  activa ? "bg-accent text-accent-foreground" : "text-foreground hover:bg-surface"
                }`}
              >
                {texto}
                {n > 0 && <span className={`font-semibold ${activa ? "" : "text-accent"}`}>{n}</span>}
              </Link>
            );
          })}
        </nav>
        {f.lista && (
          <p className="text-xs text-muted">
            {f.lista === "pendientes"
              ? "El cliente escribió de último y nadie le ha contestado, sin importar la fecha."
              : "Clientes a los que les quedamos debiendo algo o que casi compran. Los elige la IA."}
            {!esAdmin && " Ves los tuyos y los que nadie ha tomado."}
          </p>
        )}
        {/* Buscar por nombre o teléfono: conserva los demás filtros. */}
        <form action={ruta} method="get" role="search" className="relative">
          {f.canal && <input type="hidden" name="canal" value={f.canal} />}
          {f.etapa && <input type="hidden" name="etapa" value={f.etapa} />}
          {f.ver && <input type="hidden" name="ver" value={f.ver} />}
          {f.sinLeer && <input type="hidden" name="sin_leer" value="1" />}
          {f.bloqueadas && <input type="hidden" name="bloqueadas" value="1" />}
          {f.vendedora && <input type="hidden" name="vendedora" value={f.vendedora} />}
          <label htmlFor="buscar-chat" className="sr-only">
            Buscar chat por nombre o teléfono
          </label>
          <svg
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            id="buscar-chat"
            name="buscar"
            type="search"
            defaultValue={f.buscar ?? ""}
            key={f.buscar ?? ""}
            placeholder="Buscar por nombre o teléfono"
            enterKeyHint="search"
            className="h-10 w-full rounded-full border border-border bg-background pr-9 pl-9 text-base outline-none focus:border-accent"
          />
          {f.buscar && (
            <Link
              href={enlace({ buscar: undefined })}
              prefetch={false}
              aria-label="Quitar búsqueda"
              className="absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted hover:text-foreground"
            >
              ✕
            </Link>
          )}
        </form>
        {/* En el celular los filtros se deslizan de lado; en computadora bajan de línea para que se vean todos. */}
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] md:flex-wrap md:overflow-visible">
          {esAdmin && (
            <SelectVendedora
              actual={f.vendedora}
              base={qs(f, { vendedora: undefined })}
              equipo={equipo}
            />
          )}
          <ChipEnlace href={enlace({ ver: undefined, sinLeer: undefined, bloqueadas: undefined })} activo={!f.ver && !f.sinLeer && !f.bloqueadas}>
            Todas
          </ChipEnlace>
          <ChipEnlace href={enlace({ ver: f.ver === "mias" ? undefined : "mias" })} activo={f.ver === "mias"}>
            Mías
          </ChipEnlace>
          {/* Se combina con "Mías": cada vendedora ve sus chats sin leer. */}
          <ChipEnlace href={enlace({ sinLeer: !f.sinLeer || undefined, bloqueadas: undefined })} activo={Boolean(f.sinLeer)}>
            Sin leer
            {sinLeer > 0 && (
              <span
                className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${
                  f.sinLeer ? "bg-accent-foreground text-accent" : "bg-accent text-accent-foreground"
                }`}
              >
                {sinLeer > 99 ? "99+" : sinLeer}
              </span>
            )}
          </ChipEnlace>
          <ChipEnlace href={enlace({ ver: f.ver === "comentarios" ? undefined : "comentarios" })} activo={f.ver === "comentarios"}>
            Comentarios
          </ChipEnlace>
          <ChipEnlace href={enlace({ cerradas: !f.cerradas || undefined, lista: undefined })} activo={Boolean(f.cerradas)}>
            Cerradas
          </ChipEnlace>
          <ChipEnlace href={enlace({ bloqueadas: !f.bloqueadas || undefined, sinLeer: undefined, lista: undefined })} activo={Boolean(f.bloqueadas)}>
            No se pueden responder
          </ChipEnlace>
        </div>
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] md:flex-wrap md:overflow-visible">
          {PLATAFORMAS.map((p) => (
            <ChipEnlace
              key={p.valor}
              href={enlace({ canal: f.canal === p.valor ? undefined : p.valor })}
              activo={f.canal === p.valor}
            >
              <CanalPunto canal={p.valor} />
              {p.texto}
            </ChipEnlace>
          ))}
          <SelectEtapa actual={f.etapa} base={qs(f, { etapa: undefined })} />
        </div>
      </div>

      {convs.length === 0 ? (
        <EmptyState
          titulo={f.lista && !f.buscar ? "Nada pendiente en esta lista" : f.buscar ? `Ningún chat con «${f.buscar}»` : hayFiltros ? "Nada con estos filtros" : "Todavía no hay conversaciones"}
          descripcion={
            hayFiltros
              ? f.buscar
                ? "Prueba con otra parte del nombre o con el teléfono."
                : "Prueba quitando algún filtro."
              : "Los mensajes y comentarios de WhatsApp, Facebook, Instagram y TikTok aparecen aquí al llegar."
          }
        />
      ) : (
        <ul className="md:min-h-0 md:flex-1 md:overflow-y-auto">
          {convs.map((c) => {
            const nombre = nombreContacto(c.contacto, c.contacto.contact_identities[0]?.handle);
            const activa = c.id === activeId;
            const sinLeer = c.unread_count > 0 && !c.no_respondible;
            const atiende = c.assigned_to ? nombres.get(c.assigned_to) : null;
            return (
              <li key={c.id}>
                <FilaSeleccionable id={c.id}>
                <Link
                  href={conQs(`/c/${c.id}`, q)}
                  // Sin precarga: cada refresco volvía a pedir unos 30 chats de una vez y ponía lento el celular.
                  prefetch={false}
                  aria-current={activa ? "page" : undefined}
                  className={`flex gap-3 border-b border-border/70 px-4 py-3 transition ${
                    activa ? "bg-accent/8" : "hover:bg-background lg:hover:bg-background"
                  }`}
                >
                  <Avatar nombre={nombre} canal={c.canal.platform} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <p className={`truncate ${sinLeer ? "font-semibold" : "font-medium"}`}>{nombre}</p>
                      <span className={`ml-auto shrink-0 text-xs ${sinLeer ? "font-semibold text-accent" : "text-muted"}`}>
                        {horaCorta(c.last_message_at)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <p className={`flex-1 truncate text-sm ${sinLeer ? "text-foreground" : "text-muted"}`}>
                        {c.last_message_preview ?? "Sin mensajes"}
                      </p>
                      {sinLeer && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-accent-foreground">
                          {c.unread_count}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {c.kind === "comment" && <Chip>Comentario</Chip>}
                      <Chip tono={c.contacto.stage === "new" ? "neutro" : "acento"}>{textoEtapa(c.contacto.stage)}</Chip>
                      {c.contacto.stage_pending_review && <Chip tono="aviso">Por confirmar</Chip>}
                      {c.ai_attending && <Chip>IA atendiendo</Chip>}
                      {c.kind === "dm" && c.canal.platform === "whatsapp" && !ventanaMensajes("whatsapp", c.last_inbound_at).puede && (
                        <Chip>Pasaron 24 h · solo plantilla</Chip>
                      )}
                      {c.no_respondible && <Chip>🚫 No se puede responder</Chip>}
                      {c.ai_mode === "handoff" && !c.assigned_to && !c.no_respondible && <Chip tono="aviso">Lista para tomar</Chip>}
                      {atiende && <span className="text-[11px] text-muted">Atiende {atiende}</span>}
                    </div>
                    {c.seguimiento_tipo && !c.no_respondible && !c.ai_attending && (
                      <p className="mt-1 line-clamp-3 text-xs text-foreground">
                        <b>{SEGUIMIENTO[c.seguimiento_tipo]}:</b> {c.seguimiento_motivo}
                      </p>
                    )}
                    {c.no_respondible && <p className="mt-1 line-clamp-2 text-xs text-muted">{c.no_respondible}</p>}
                  </div>
                </Link>
                </FilaSeleccionable>
              </li>
            );
          })}
          {(f.pagina || convs.length === POR_PAGINA) && (
            <li className="flex justify-between px-4 py-4 text-sm font-medium text-accent">
              {f.pagina ? (
                <Link href={enlace({ pagina: f.pagina > 2 ? f.pagina - 1 : undefined })} prefetch={false}>
                  ← Anteriores
                </Link>
              ) : (
                <span />
              )}
              {convs.length === POR_PAGINA && (
                <Link href={enlace({ pagina: (f.pagina ?? 1) + 1 })} prefetch={false}>
                  Ver más →
                </Link>
              )}
            </li>
          )}
        </ul>
      )}
    </div>
    </SeleccionProvider>
  );
}
