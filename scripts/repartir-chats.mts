// Reparte por turnos (del más nuevo al más viejo) los chats abiertos sin asignar, que no atiende
// la IA y donde el último mensaje es del cliente. Sin "--aplicar" solo cuenta.
// Con "--ia" reparte en cambio los que tiene la IA esperando y les apaga la IA (como al tomarlos).
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/repartir-chats.mts [--ia] [--aplicar]
import { createAdminClient } from "../src/lib/supabase/admin";
const db = createAdminClient();
const aplicar = process.argv.includes("--aplicar");

const { data: equipo } = await db.from("profiles").select("*");
console.log((equipo ?? []).map((x) => `${x.display_name} · ${(x as Record<string, unknown>).public_name ?? ""} · ${x.role} · ${x.active}`));
const ventas = ["Yune", "Ani", "Hellen"].map((n) => {
  const p = (equipo ?? []).find((x) => x.active && new RegExp(`\\b${n}\\b`, "i").test(String((x as Record<string, unknown>).public_name ?? "")));
  if (!p) throw new Error(`No encontré a ${n}`);
  return p;
});

const convs: { id: string; assigned_to: string | null; ai_attending: boolean; last_message_at: string | null }[] = [];
for (let desde = 0; ; desde += 1000) {
  const { data, error } = await db
    .from("conversations")
    .select("id, assigned_to, ai_attending, last_message_at")
    .eq("status", "open")
    .is("no_respondible", null) // lo que no se puede responder no se reparte
    .order("last_message_at", { ascending: false })
    .range(desde, desde + 999);
  if (error) throw error;
  convs.push(...(data ?? []));
  if (!data || data.length < 1000) break;
}

const esperando: typeof convs = [];
for (let i = 0; i < convs.length; i += 50) {
  const lote = convs.slice(i, i + 50);
  await Promise.all(
    lote.map(async (c) => {
      const { data } = await db.from("messages").select("direction").eq("conversation_id", c.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (data?.direction === "inbound") esperando.push(c);
    }),
  );
}
esperando.sort((a, b) => (b.last_message_at ?? "").localeCompare(a.last_message_at ?? ""));

const nombre = new Map((equipo ?? []).map((p) => [p.id, p.display_name]));
const resumen: Record<string, number> = {};
for (const c of esperando) {
  const k = c.assigned_to ? nombre.get(c.assigned_to) ?? "otra" : c.ai_attending ? "IA" : "sin asignar";
  resumen[k] = (resumen[k] ?? 0) + 1;
}
console.log("chats abiertos esperando respuesta:", esperando.length, resumen);

const conIA = process.argv.includes("--ia");
const libres = esperando.filter((c) => !c.assigned_to && (conIA ? c.ai_attending : !c.ai_attending));
const reparto: Record<string, number> = {};
for (const [i, c] of libres.entries()) {
  const v = ventas[i % ventas.length];
  reparto[v.display_name] = (reparto[v.display_name] ?? 0) + 1;
  if (aplicar) {
    const { error } = await db.from("conversations").update(conIA ? { assigned_to: v.id, ai_mode: "off", ai_attending: false, ai_attending_since: null } : { assigned_to: v.id }).eq("id", c.id).is("assigned_to", null);
    if (conIA) await db.from("ai_handoffs").update({ taken_by: v.id, taken_at: new Date().toISOString() }).eq("conversation_id", c.id).is("taken_by", null);
    if (error) throw error;
  }
}
console.log(aplicar ? "asignados:" : "se asignarían:", libres.length, reparto);
