// Resumen de pendientes listo para copiar y enviar por WhatsApp. Solo lee: no cambia ni envía nada.
// No cuenta lo que no se puede responder (public.no_respondible).
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/resumen-pendientes.mts
import { createAdminClient } from "../src/lib/supabase/admin";

type Fila = {
  kind: "dm" | "comment";
  assigned_to: string | null;
  ai_mode: string;
  ai_attending: boolean;
  last_inbound_at: string | null;
  last_message_at: string | null;
  no_respondible: string | null;
  canal: { platform: string };
};

const db = createAdminClient();
const filas: Fila[] = [];
for (let i = 0; ; i += 1000) {
  const { data, error } = await db
    .from("conversations")
    .select("kind, assigned_to, ai_mode, ai_attending, last_inbound_at, last_message_at, no_respondible, canal:channel_accounts(platform)")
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
  .eq("role", "seller")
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

console.log(`*Resumen CRM Yesandy*
${new Intl.DateTimeFormat("es-CR", { dateStyle: "full", timeStyle: "short", timeZone: "America/Costa_Rica" }).format(new Date())}

*Por responder*
${porVendedora.join("\n") || "• Nada pendiente"}
• *Sin asignar:* ${libres.length} chats (${libres.filter((c) => c.ai_attending).length} los tiene la IA) y ${de("comment", null).length} comentarios

*Listos para tomar por ventas:* ${listos.length}
• Menos de 24 horas: ${entre(0, 1)}
• De 1 a 3 días: ${entre(1, 3)}
• De 3 a 7 días: ${entre(3, 7)}
• Más de 7 días: ${entre(7, Infinity)}

*No se pueden responder (no cuentan):* ${esperan.length - pendientes.length}`);
