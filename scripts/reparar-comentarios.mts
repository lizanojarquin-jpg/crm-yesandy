// Repara los hilos de comentarios que quedaron sin publicación (Facebook mandaba el id vacío):
// les pone la publicación del último comentario del cliente, su enlace y el id de hilo correcto.
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/reparar-comentarios.mts [--aplicar]
import { createAdminClient } from "../src/lib/supabase/admin";
import { zernio } from "../src/lib/zernio/client";

const db = createAdminClient();
const aplicar = process.argv.includes("--aplicar");

type Evento = {
  payload: {
    post?: { id?: string | null; platformPostId?: string | null; permalink?: string | null } | null;
    comment?: { id?: string; postId?: string | null; platformPostId?: string | null; author?: { id?: string } };
  };
};
const publicacion = new Map<string, { post: string; enlace: string | null; autor: string | null }>();
for (let desde = 0; ; desde += 250) {
  const { data, error } = await db
    .from("webhook_events")
    .select("payload")
    .eq("event_type", "comment.received")
    .order("received_at")
    .range(desde, desde + 249)
    .returns<Evento[]>();
  if (error) throw error;
  for (const { payload: p } of data ?? []) {
    const post = p.post?.id || p.comment?.postId || p.post?.platformPostId || p.comment?.platformPostId;
    if (p.comment?.id && post) publicacion.set(p.comment.id, { post, enlace: p.post?.permalink ?? null, autor: p.comment.author?.id ?? null });
  }
  if (!data || data.length < 250) break;
}

const { data: hilos, error } = await db
  .from("conversations")
  .select("id, channel_account_id, external_conversation_id, external_post_id, post_permalink")
  .eq("kind", "comment")
  .or("external_post_id.is.null,external_post_id.eq.,external_post_id.eq.sin-post");
if (error) throw error;

let reparados = 0;
let sinDatos = 0;
for (const h of hilos ?? []) {
  const { data: ms } = await db
    .from("messages")
    .select("external_message_id")
    .eq("conversation_id", h.id)
    .eq("direction", "inbound")
    .not("external_message_id", "is", null)
    .order("created_at", { ascending: false });
  const info = (ms ?? []).map((m) => publicacion.get(m.external_message_id!)).find(Boolean);
  if (!info) {
    sinDatos++;
    continue;
  }
  const autor = info.autor ?? h.external_conversation_id.split(":").pop();
  const nuevoId = `comment:${info.post}:${autor}`;
  const enlace = h.post_permalink ?? info.enlace;
  console.log(`${h.id}: ${h.external_conversation_id} → ${nuevoId}${enlace ? " · " + enlace : ""}`);
  if (aplicar) {
    const { error: e } = await db
      .from("conversations")
      .update({ external_post_id: info.post, post_permalink: enlace, external_conversation_id: nuevoId })
      .eq("id", h.id);
    if (e) {
      // Ya existe un hilo con ese id: solo se completa la publicación.
      await db.from("conversations").update({ external_post_id: info.post, post_permalink: enlace }).eq("id", h.id);
    }
  }
  reparados++;
}
console.log(`${aplicar ? "Reparados" : "Se repararían"}: ${reparados} · sin datos: ${sinDatos}`);

// Enlace de la publicación que falta: Zernio lo trae en cada comentario de la publicación (solo lectura).
const { data: sinEnlace } = await db
  .from("conversations")
  .select("id, external_post_id, canal:channel_accounts!inner(platform, zernio_account_id)")
  .eq("kind", "comment")
  .is("post_permalink", null)
  .not("external_post_id", "is", null)
  .neq("external_post_id", "sin-post")
  .returns<{ id: string; external_post_id: string; canal: { platform: string; zernio_account_id: string } }[]>();
const porPost = new Map<string, string | null>();
let enlaces = 0;
for (const h of sinEnlace ?? []) {
  const clave = `${h.canal.zernio_account_id}:${h.external_post_id}`;
  if (!porPost.has(clave)) {
    try {
      const r = await zernio<{ comments?: { url?: string | null }[] }>(`/inbox/comments/${encodeURIComponent(h.external_post_id)}`, {
        query: { accountId: h.canal.zernio_account_id, limit: 1 },
      });
      const url = r.comments?.find((c) => c.url)?.url;
      porPost.set(clave, url ? url.split("?")[0] : null);
    } catch (e) {
      console.log("sin enlace", h.external_post_id, e instanceof Error ? e.message : e);
      porPost.set(clave, null);
    }
  }
  const enlace = porPost.get(clave);
  if (enlace) {
    enlaces++;
    if (aplicar) await db.from("conversations").update({ post_permalink: enlace }).eq("id", h.id);
  }
}
console.log(`Enlaces de publicación ${aplicar ? "completados" : "que se completarían"}: ${enlaces} de ${sinEnlace?.length ?? 0}`);
