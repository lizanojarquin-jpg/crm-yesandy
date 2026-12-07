// Reactiva y reparte chats donde el cliente espera respuesta y siguen dentro de las 24 h de Meta.
// - Los que llevan --horas o más esperando (4 por defecto): la IA les escribe un mensaje corto para
//   retomar (disculpa, lo que pidió y que una asesora le confirma), del más viejo al más nuevo.
// - Los demás que estén sin asignar o pegados a la IA: solo se reparten.
// Todos quedan asignados (los sin asignar, a la vendedora con menos chats esperando) y con la IA apagada.
// Sin --aplicar no envía ni cambia nada; con --muestra N muestra el texto de N mensajes.
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/reactivar-chats.mts [--horas 4] [--muestra 8] [--aplicar]
import { createAdminClient } from "../src/lib/supabase/admin";
import { cargarConvIA, enviarRespuesta, estadoTienda, historialParaIA, modelosUsados, pensar } from "../src/lib/ia/asesora";
import { instruccion } from "../src/lib/ia/retomar";

const db = createAdminClient();
const arg = (n: string, d: number) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? Number(process.argv[i + 1]) : d;
};
const aplicar = process.argv.includes("--aplicar");
const HORAS = arg("--horas", 4);
const MUESTRA = arg("--muestra", 0);
const VENTANA_MS = 23.75 * 3600e3; // margen antes de que Meta cierre las 24 h
const RECIENTE_MS = 20 * 60e3; // lo más nuevo lo puede estar atendiendo la IA

if (aplicar && !estadoTienda().abierta) throw new Error("La tienda está cerrada: mejor reactivar con la tienda abierta.");

const { data: equipo } = await db.from("profiles").select("*");
const ventas = ["Yune", "Ani", "Hellen"].map((n) => {
  const p = (equipo ?? []).find((x) => x.active && new RegExp(`\\b${n}\\b`, "i").test(String((x as Record<string, unknown>).public_name ?? "")));
  if (!p) throw new Error(`No encontré a ${n}`);
  return p;
});

type C = { id: string; assigned_to: string | null; ai_attending: boolean; last_inbound_at: string; last_message_at: string };
const todas: C[] = [];
for (let i = 0; ; i += 1000) {
  const { data, error } = await db
    .from("conversations")
    .select("id, assigned_to, ai_attending, last_inbound_at, last_message_at")
    .eq("status", "open")
    .eq("kind", "dm")
    .is("no_respondible", null)
    .gte("last_inbound_at", new Date(Date.now() - VENTANA_MS).toISOString())
    .lte("last_inbound_at", new Date(Date.now() - RECIENTE_MS).toISOString())
    .range(i, i + 999)
    .returns<C[]>();
  if (error) throw error;
  todas.push(...(data ?? []));
  if (!data || data.length < 1000) break;
}
// El cliente escribió de último y nadie le respondió.
const esperando = todas
  .filter((c) => new Date(c.last_message_at).getTime() - new Date(c.last_inbound_at).getTime() <= 1000)
  .sort((a, b) => a.last_inbound_at.localeCompare(b.last_inbound_at)); // los más viejos primero: se les cierra antes
const horas = (c: C) => (Date.now() - new Date(c.last_inbound_at).getTime()) / 3600e3;
const aReactivar = esperando.filter((c) => horas(c) >= HORAS);
const soloRepartir = esperando.filter((c) => horas(c) < HORAS && (!c.assigned_to || c.ai_attending));

// Carga actual de cada vendedora (chats donde el cliente espera, dentro de la ventana) para repartir parejo.
const carga = new Map(ventas.map((v) => [v.id, esperando.filter((c) => c.assigned_to === v.id).length]));
const elegir = () => {
  const v = [...ventas].sort((a, b) => carga.get(a.id)! - carga.get(b.id)!)[0];
  carga.set(v.id, carga.get(v.id)! + 1);
  return v;
};
const nombre = new Map(ventas.map((v) => [v.id, v.display_name]));

async function asignar(c: C) {
  const v = c.assigned_to && nombre.has(c.assigned_to) ? { id: c.assigned_to } : elegir();
  if (!aplicar) return v.id;
  await db
    .from("conversations")
    .update({ assigned_to: v.id, ai_mode: "off", ai_attending: false, ai_attending_since: null })
    .eq("id", c.id);
  await db.from("ai_handoffs").update({ taken_by: v.id, taken_at: new Date().toISOString() }).eq("conversation_id", c.id).is("taken_by", null);
  return v.id;
}

console.log(`Esperando dentro de 24 h: ${esperando.length} · a reactivar (≥ ${HORAS} h): ${aReactivar.length} · solo repartir: ${soloRepartir.length}`);
const resumen = { enviados: 0, omitidos: 0, errores: 0, costo: 0, repartidos: 0 };
const modelos: Record<string, number> = {};

async function reactivar(c: C, mostrar: boolean) {
  const { hist, turnos } = await historialParaIA(c.id);
  const ultimoCliente = [...hist].reverse().find((m) => m.direction === "inbound");
  const ultimo = hist[hist.length - 1];
  if (!ultimoCliente || ultimo?.id !== ultimoCliente.id) return void resumen.omitidos++; // alguien ya contestó
  const conv = await cargarConvIA(c.id);
  if (!conv) return void resumen.omitidos++;
  const espera = Math.round(horas(c));
  const d = await pensar({ turnos, canal: conv.canal.platform, nombre: conv.contacto.name, etapa: conv.contacto.stage, extra: instruccion(espera) });
  resumen.costo += d.costo;
  const m = modelosUsados(d);
  modelos[m] = (modelos[m] ?? 0) + 1;
  if (mostrar) console.log(`\n· ${conv.canal.platform} · ${espera} h · cliente: «${(ultimoCliente.body ?? "[adjunto]").slice(0, 120)}»\n  → ${d.texto}`);
  if (!aplicar) return;
  // Se reserva antes de escribir (si "retomar" o una vendedora llega al mismo tiempo, no se escribe dos veces).
  const { data: reservada } = await db
    .from("conversations")
    .update({ ai_revived_message_id: ultimoCliente.id })
    .eq("id", c.id)
    .eq("last_message_at", c.last_message_at)
    .or(`ai_revived_message_id.is.null,ai_revived_message_id.neq.${ultimoCliente.id}`)
    .select("id");
  if (!reservada?.length) return void resumen.omitidos++;
  const runId = crypto.randomUUID();
  await enviarRespuesta(conv, runId, { ...d, productos: [] });
  const { data: enviado } = await db
    .from("messages")
    .select("id")
    .eq("conversation_id", c.id)
    .eq("sender_type", "ai")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (enviado)
    await db.from("ai_runs").insert({
      conversation_id: c.id,
      trigger_message_id: enviado.id,
      status: "traspaso",
      detail: `Reactivó tras ${espera} h de espera · ${d.texto.slice(0, 850)} · ${m}`,
      cost_usd: d.costo,
      finished_at: new Date().toISOString(),
    });
  resumen.enviados++;
}

// Reactivar: de 3 en 3, los más viejos primero.
const lista = aReactivar.slice(0, aplicar ? aReactivar.length : MUESTRA || 0);
for (let i = 0; i < lista.length; i += 3) {
  await Promise.all(
    lista.slice(i, i + 3).map(async (c) => {
      try {
        await reactivar(c, !aplicar || i < 6);
        if (aplicar) {
          await asignar(c);
          resumen.repartidos++;
        }
      } catch (e) {
        resumen.errores++;
        console.log(`error ${c.id}: ${e instanceof Error ? e.message : e}`);
      }
    }),
  );
  if (aplicar && i % 30 === 0) console.log(`… ${i + 3}/${lista.length}`);
}

// Repartir los demás sin mensaje.
const plan: Record<string, number> = {};
for (const c of soloRepartir) {
  const id = await asignar(c);
  plan[nombre.get(id) ?? "?"] = (plan[nombre.get(id) ?? "?"] ?? 0) + 1;
  if (aplicar) resumen.repartidos++;
}
console.log(`\n${aplicar ? "Hecho" : "En seco"}:`, resumen, "modelos:", modelos, "solo repartir →", plan);
console.log("Carga final por vendedora (dentro de 24 h):", Object.fromEntries([...carga].map(([id, n]) => [nombre.get(id), n])));
