// Revisa los comentarios sin contestar (abiertos y cerrados) y marca los que la red social ya no deja responder.
// No escribe a ningún cliente. Sin --aplicar solo cuenta.
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/revisar-respondibles.mts [--aplicar]
import { createAdminClient } from "../src/lib/supabase/admin";
import { revisarComentario } from "../src/lib/inbox/respondible";

const db = createAdminClient();
const aplicar = process.argv.includes("--aplicar");
const { data, error } = await db
  .from("conversations")
  .select("id, status, last_inbound_at, last_message_at")
  .eq("kind", "comment")
  .order("last_message_at", { ascending: false })
  .limit(1000);
if (error) throw error;
const sinContestar = (data ?? []).filter(
  (c) => c.last_inbound_at && c.last_message_at && new Date(c.last_message_at).getTime() - new Date(c.last_inbound_at).getTime() <= 1000,
);
const cuenta: Record<string, number> = {};
for (let i = 0; i < sinContestar.length; i += 5) {
  await Promise.all(
    sinContestar.slice(i, i + 5).map(async (c) => {
      const motivo = await revisarComentario(c.id, { soloProbar: !aplicar });
      const k = `${c.status === "open" ? "abierto" : "cerrado"} · ${motivo ? "NO se puede responder" : "se puede responder"}`;
      cuenta[k] = (cuenta[k] ?? 0) + 1;
    }),
  );
}
console.log(aplicar ? "Guardado:" : "Solo revisión:", cuenta);
