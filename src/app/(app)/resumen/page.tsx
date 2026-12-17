import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { requireSupervision } from "@/lib/auth";
import { listarEquipo } from "@/lib/inbox/queries";
import { hoyCR, resumenDia } from "@/lib/resumen/dia";
import { resumenesGuardados } from "@/lib/resumen/diario";
import { resumenPendientes } from "@/lib/resumen/pendientes";
import { textoRol } from "@/lib/usuarios";
import { Card } from "@/components/ui/card";
import { Copiar } from "./copiar";

export const metadata = { title: "Resumen · CRM Yesandy" };

// Para administración y supervisión de ventas: pendientes, cómo va el día y qué atiende cada persona.
export default async function ResumenPage({ searchParams }: { searchParams: Promise<{ dia?: string; diario?: string }> }) {
  const usuario = await requireSupervision();
  const { dia: diaPedido, diario } = await searchParams;
  const hoy = hoyCR();
  const dia = diaPedido && /^\d{4}-\d{2}-\d{2}$/.test(diaPedido) && diaPedido <= hoy ? diaPedido : hoy;
  const equipo = (await listarEquipo()).filter((p) => p.id !== usuario.id && p.role !== "admin");

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
      <div>
        <h1 className="text-xl font-semibold">Resumen</h1>
        <p className="text-sm text-muted">Lo que falta por responder, cómo va el día y qué atiende cada persona del equipo.</p>
      </div>

      <Suspense key={`diario-${diario}`} fallback={<Cargando titulo="Resumen diario" />}>
        <Diario pedido={diario} dia={diaPedido ? dia : undefined} />
      </Suspense>

      <Card className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Revisar a cada persona</h2>
        <ul className="flex flex-col divide-y divide-border/70">
          {equipo.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="text-sm font-medium">{p.display_name}</p>
                <p className="text-xs text-muted">{textoRol(p.role)}</p>
              </div>
              <div className="flex gap-2">
                <Link prefetch={false} href={`/?vendedora=${p.id}`} className="h-9 content-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-background">
                  Sus chats
                </Link>
                <Link prefetch={false} href={`/seguimiento?vendedora=${p.id}`} className="h-9 content-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-background">
                  Su seguimiento
                </Link>
              </div>
            </li>
          ))}
          <li className="flex flex-wrap items-center justify-between gap-2 py-2">
            <p className="text-sm font-medium">Sin tomar</p>
            <Link prefetch={false} href="/?vendedora=libres" className="h-9 content-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-background">
              Ver chats libres
            </Link>
          </li>
        </ul>
        <p className="text-xs text-muted">
          En cada chat puedes leer lo que respondió, tomarlo, responder, o asignarlo a otra persona desde la ficha («Atiende»).
        </p>
      </Card>

      <Suspense fallback={<Cargando titulo="Pendientes ahora" />}>
        <Pendientes />
      </Suspense>

      <Suspense key={dia} fallback={<Cargando titulo="Cómo va el día" />}>
        <Dia dia={dia} hoy={hoy} conCosto={usuario.rol === "admin"} />
      </Suspense>
    </div>
  );
}

const fechaLarga = (dia: string) =>
  new Intl.DateTimeFormat("es-CR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Costa_Rica" }).format(new Date(`${dia}T12:00:00-06:00`));

/** El resumen que se guarda solo cada mañana; se pueden leer los de los últimos 30 días. */
async function Diario({ pedido, dia }: { pedido?: string; dia?: string }) {
  const guardados = await resumenesGuardados();
  const r = guardados.find((x) => x.dia === pedido) ?? guardados[0];
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Resumen diario</h2>
        {r && (
          <div className="flex flex-wrap gap-2">
            <form method="get" className="flex gap-2">
              {dia && <input type="hidden" name="dia" value={dia} />}
              <select
                name="diario"
                defaultValue={r.dia}
                aria-label="Día del resumen diario"
                className="h-9 rounded-lg border border-border bg-surface px-2 text-sm"
              >
                {guardados.map((x) => (
                  <option key={x.dia} value={x.dia}>
                    {fechaLarga(x.dia)}
                  </option>
                ))}
              </select>
              <button className="h-9 rounded-lg border border-border px-3 text-sm font-medium hover:bg-background">Ver</button>
            </form>
            <Copiar texto={r.texto} />
          </div>
        )}
      </div>
      <p className="text-xs text-muted">Se guarda solo cada mañana desde las 8:00. Los números son los de esa hora.</p>
      {r ? <Texto texto={r.texto} /> : <p className="text-sm text-muted">Todavía no hay ninguno guardado. El primero sale mañana a las 8:00.</p>}
    </Card>
  );
}

async function Pendientes() {
  const texto = await resumenPendientes();
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Pendientes ahora</h2>
        <Copiar texto={texto} />
      </div>
      <Texto texto={texto} />
    </Card>
  );
}

async function Dia({ dia, hoy, conCosto }: { dia: string; hoy: string; conCosto: boolean }) {
  const texto = await resumenDia(dia, { conCosto });
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Cómo va el día</h2>
        <div className="flex flex-wrap gap-2">
          <form method="get" className="flex gap-2">
            <input
              type="date"
              name="dia"
              defaultValue={dia}
              max={hoy}
              aria-label="Día del resumen"
              className="h-9 rounded-lg border border-border bg-surface px-2 text-sm"
            />
            <button className="h-9 rounded-lg border border-border px-3 text-sm font-medium hover:bg-background">Ver</button>
          </form>
          <Copiar texto={texto} />
        </div>
      </div>
      <Texto texto={texto} />
    </Card>
  );
}

function Cargando({ titulo }: { titulo: string }) {
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{titulo}</h2>
      <p className="text-sm text-muted">Calculando…</p>
    </Card>
  );
}

/** Muestra el texto con el formato de WhatsApp: *negrita* y _cursiva_. */
function Texto({ texto }: { texto: string }) {
  return (
    <div className="text-sm leading-relaxed">
      {texto.split("\n").map((linea, i) => (
        <p key={i} className={linea.trim() ? "whitespace-pre-wrap" : "h-3"}>
          {conFormato(linea)}
        </p>
      ))}
    </div>
  );
}

function conFormato(linea: string): ReactNode[] {
  return linea.split(/(\*[^*]+\*|_[^_]+_)/).map((parte, i) => {
    if (/^\*[^*]+\*$/.test(parte)) return <strong key={i}>{parte.slice(1, -1)}</strong>;
    if (/^_[^_]+_$/.test(parte)) return <em key={i} className="text-muted">{parte.slice(1, -1)}</em>;
    return parte;
  });
}
