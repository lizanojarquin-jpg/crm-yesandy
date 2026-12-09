import "server-only";
// Resumen de pendientes listo para copiar y enviar por WhatsApp. Solo lee: no cambia ni envía nada.
// No cuenta lo que no se puede responder (public.no_respondible).
// Lo usan la pantalla Resumen (administración y supervisión) y scripts/resumen-pendientes.mts.
import { createAdminClient } from "@/lib/supabase/admin";

type Fila = {
  id: string;
  kind: "dm" | "comment";
  assigned_to: string | null;
  ai_mode: string;
  ai_attending: boolean;
  last_inbound_at: string | null;
  last_message_at: string | null;
  no_respondible: string | null;
  canal: { platform: string };
};

export async function resumenPendientes(): Promise<string> {
  const db = createAdminClient();
  const filas: Fila[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db
      .from("conversations")
      .select("id, kind, assigned_to, ai_mode, ai_attending, last_inbound_at, last_message_at, no_respondible, canal:channel_accounts(platform)")
      .eq("status", "open")
      .order("id")
      .range(i, i + 999)
      .returns<Fila[]>();
    if (error) throw error;
    filas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const { data: ventas, error } = await db
    .from("profiles")
    .select("id, display_name, public_name")
    .in("role", ["seller", "supervisor"])
    .eq("active", true)
    .order("public_name");
  if (error) throw error;

  const horas = (c: Fila) => (Date.now() - new Date(c.last_inbound_at!).getTime()) / 3600e3;
  // El cliente escribió de último y nadie le respondió.
  const esperan = filas.filter(
    (c) => c.last_inbound_at && c.last_message_at && new Date(c.last_message_at).getTime() - new Date(c.last_inbound_at).getTime() <= 1000,
  );
  const pendientes = esperan.filter((c) => !c.no_respondible);
  const soloPlantilla = (c: Fila) => c.canal.platform === "whatsapp" && horas(c) >= 24;
  const de = (kind: Fila["kind"], id: string | null) => pendientes.filter((c) => c.kind === kind && c.assigned_to === id);

  const porVendedora = (ventas ?? [])
    .filter((v) => esperan.some((c) => c.assigned_to === v.id))
    .map((v) => {
      const chats = de("dm", v.id);
      return `• *${v.public_name ?? v.display_name}:* ${chats.length} chats (${chats.filter(soloPlantilla).length} solo con plantilla) y ${de("comment", v.id).length} comentarios`;
    });
  const listos = filas.filter((c) => c.kind === "dm" && c.ai_mode === "handoff" && !c.assigned_to && !c.no_respondible);
  // Antigüedad según el último mensaje del cliente.
  const entre = (desde: number, hasta: number) => listos.filter((c) => c.last_inbound_at && horas(c) >= desde * 24 && horas(c) < hasta * 24).length;
  const libres = de("dm", null);

  // Quién quedó debiendo respuesta en los listos para tomar.
  const clienteEspera = listos.filter((c) => esperan.includes(c));
  const escribimos = listos.filter((c) => c.last_inbound_at && !esperan.includes(c));
  let prometida = 0; // la IA le dijo que una asesora le escribía o confirmaba, y ventas no siguió
  for (let i = 0; i < escribimos.length; i += 20) {
    await Promise.all(
      escribimos.slice(i, i + 20).map(async (c) => {
        const { data, error } = await db
          .from("messages")
          .select("sender_type, body")
          .eq("conversation_id", c.id)
          .eq("direction", "outbound")
          .gte("created_at", c.last_inbound_at!)
          .order("created_at");
        if (error) throw error;
        if (data.at(-1)?.sender_type !== "ai") return;
        // "Soy asesora de ventas…" es el saludo de la IA, no una promesa.
        const texto = data.map((m) => m.body ?? "").join(" ").replace(/soy (tu |una )?asesora( de ventas)?/gi, "");
        if (/asesora|vendedora|compañera|(te|le) confirm/i.test(texto)) prometida++;
      }),
    );
  }

  // Clientes que la IA pasó a ventas en los últimos 5 días completos y cuántos se tomaron (una vez por cliente y día).
  const diaCR = (t: number) => new Date(t - 6 * 3600e3).toISOString().slice(0, 10);
  const hoy = diaCR(Date.now());
  const inicio = new Date(new Date(`${hoy}T00:00:00-06:00`).getTime() - 5 * 86400e3);
  const porDia = new Map<string, Map<string, boolean>>();
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db
      .from("ai_handoffs")
      .select("id, conversation_id, created_at, taken_by")
      .gte("created_at", inicio.toISOString())
      .order("created_at")
      .order("id")
      .range(i, i + 999);
    if (error) throw error;
    for (const t of data) {
      const dia = diaCR(new Date(t.created_at).getTime());
      if (dia === hoy) continue;
      const m = porDia.get(dia) ?? new Map<string, boolean>();
      m.set(t.conversation_id, Boolean(m.get(t.conversation_id) || t.taken_by));
      porDia.set(dia, m);
    }
    if (data.length < 1000) break;
  }
  const nombreDia = (d: string) =>
    new Intl.DateTimeFormat("es-CR", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Costa_Rica" }).format(new Date(`${d}T12:00:00-06:00`));
  const ritmo = [...porDia].map(([d, m]) => `• ${nombreDia(d)}: pasó ${m.size}, ventas tomó ${[...m.values()].filter(Boolean).length}`);
  const porLineas = (a: string[]) => a.join(String.fromCharCode(10));
  const masViejo = listos.map((c) => c.last_inbound_at).filter((x): x is string => Boolean(x)).sort()[0];

  return `*Resumen CRM Yesandy*
${new Intl.DateTimeFormat("es-CR", { dateStyle: "full", timeStyle: "short", timeZone: "America/Costa_Rica" }).format(new Date())}

*Por responder*
${porLineas(porVendedora) || "• Nada pendiente"}
• *Sin asignar:* ${libres.length} chats (${libres.filter((c) => c.ai_attending).length} los tiene la IA) y ${de("comment", null).length} comentarios

*Listos para tomar por ventas:* ${listos.length}${masViejo ? ` (el más viejo, del ${nombreDia(diaCR(new Date(masViejo).getTime()))})` : ""}

_Quién espera a quién_
• El cliente escribió de último y espera respuesta: ${clienteEspera.length} (${clienteEspera.filter((c) => horas(c) < 24).length} de menos de 24 horas)
• La IA le dijo que una asesora le confirmaba y ventas no ha seguido: ${prometida}
• Ya le escribimos y falta que el cliente conteste: ${escribimos.length - prometida}

_Desde cuándo_
• Menos de 24 horas: ${entre(0, 1)}
• De 1 a 3 días: ${entre(1, 3)}
• De 3 a 7 días: ${entre(3, 7)}
• Más de 7 días: ${entre(7, Infinity)}

*Clientes que la IA pasó a ventas*
${porLineas(ritmo) || "• Ninguno en los últimos 5 días"}

*No se pueden responder (no cuentan):* ${esperan.length - pendientes.length}`;
}
