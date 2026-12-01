// Guarda la vista previa de la publicación (texto, portada, enlace) en los hilos de comentarios
// que todavía no la tienen. Solo lee de Zernio. Uso:
// npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/completar-publicaciones.mts
import { createAdminClient } from "../src/lib/supabase/admin";
import { completarPublicacion } from "../src/lib/zernio/publicacion";

const db = createAdminClient();
const { data: hilos, error } = await db
  .from("conversations")
  .select("id, external_post_id, canal:channel_accounts!inner(platform)")
  .eq("kind", "comment")
  .is("post_preview", null)
  .not("external_post_id", "is", null)
  .neq("external_post_id", "sin-post")
  .order("last_message_at", { ascending: false })
  .returns<{ id: string; external_post_id: string; canal: { platform: string } }[]>();
if (error) throw error;

const cuenta = new Map<string, { ok: number; no: number }>();
for (const h of hilos ?? []) {
  const n = cuenta.get(h.canal.platform) ?? { ok: 0, no: 0 };
  try {
    if (await completarPublicacion(h.id)) n.ok++;
    else n.no++;
  } catch (e) {
    n.no++;
    console.log("error", h.canal.platform, h.external_post_id, e instanceof Error ? e.message.slice(0, 160) : e);
  }
  cuenta.set(h.canal.platform, n);
}
console.log(`Hilos revisados: ${hilos?.length ?? 0}`, Object.fromEntries(cuenta));
