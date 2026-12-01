import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPost, listPosts, type ZernioPost } from "./client";
import { copiarImagen } from "./extras";

// Vista previa de la publicación de un comentario: el webhook solo trae el id, así que el texto,
// la portada y el enlace se piden a Zernio una vez por publicación y se guardan en la conversación.

export type Publicacion = {
  texto: string | null;
  /** Ruta en el bucket "attachments" (la portada de la red social caduca en unos días). */
  imagen: string | null;
  tipo: "image" | "video" | "carousel" | "live" | "link" | null;
  enlace: string | null;
  fecha: string | null;
};

const texto = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const https = (v: unknown) => (typeof v === "string" && /^https:\/\//.test(v) ? v.slice(0, 2000) : null);

function tipoDe(t: string | null | undefined, enlace: string | null): Publicacion["tipo"] {
  const x = (t ?? "").toLowerCase();
  // Instagram: los en vivo vienen como "BROADCAST", sin portada ni texto.
  if (x.includes("broadcast") || x.includes("live")) return "live";
  if (x.includes("video") || x.includes("reel") || /\/(reel|reels|video|videos)\//.test(enlace ?? "")) return "video";
  if (x.includes("carousel") || x.includes("album")) return "carousel";
  if (x.includes("image") || x.includes("photo")) return "image";
  return x ? "link" : null;
}

/** Busca la publicación en la lista de la cuenta (TikTok no la da de otra forma). Revisa hasta 500. */
async function buscarEnLista(postId: string, cuenta: string): Promise<ZernioPost | null> {
  let cursor: string | undefined;
  for (let pagina = 0; pagina < 5; pagina++) {
    const r = await listPosts(cuenta, cursor);
    const p = r.data.find((x) => x.id === postId);
    if (p) {
      const enlace = https(p.permalink);
      return {
        text: p.content,
        permalink: p.permalink,
        thumbnailUrl: p.picture,
        mediaType: enlace && /\/(video|reel|reels)\//.test(enlace) ? "video" : null,
        createdAt: p.createdTime,
      };
    }
    cursor = r.pagination?.hasMore ? (r.pagination.nextCursor ?? undefined) : undefined;
    if (!cursor) break;
  }
  return null;
}

/** Pide la publicación a Zernio y copia su portada. null si Zernio no la encontró. */
async function traerPublicacion(postId: string, cuenta: string): Promise<Publicacion | null> {
  const directa = await getPost(postId, cuenta).catch(() => null);
  const p = directa?.text || directa?.thumbnailUrl || directa?.permalink ? directa : await buscarEnLista(postId, cuenta);
  if (!p) return null;
  const enlace = https(p.permalink)?.split("?")[0] ?? null;
  const portada = https(p.thumbnailUrl) ?? (p.mediaType?.toLowerCase().includes("image") ? https(p.mediaUrl) : null);
  const nombre = postId.replace(/[^\w-]/g, "").slice(-60) || "sin-id";
  return {
    texto: texto(p.text, 3000),
    imagen: portada ? await copiarImagen(portada, "publicaciones", nombre) : null,
    tipo: tipoDe(p.mediaType, enlace),
    enlace,
    fecha: texto(p.createdAt, 40),
  };
}

/**
 * Deja guardada la publicación del hilo de comentarios (si todavía no la tiene). Si otro hilo de la
 * misma publicación ya la tiene, la copia sin preguntar a Zernio. Devuelve si quedó guardada.
 */
export async function completarPublicacion(conversationId: string): Promise<boolean> {
  const db = createAdminClient();
  const { data: c } = await db
    .from("conversations")
    .select("id, kind, external_post_id, post_permalink, post_preview, channel_account_id, canal:channel_accounts!inner(zernio_account_id)")
    .eq("id", conversationId)
    .single<{
      id: string;
      kind: string;
      external_post_id: string | null;
      post_permalink: string | null;
      post_preview: Publicacion | null;
      channel_account_id: string;
      canal: { zernio_account_id: string };
    }>();
  if (!c || c.kind !== "comment" || c.post_preview || !c.external_post_id || c.external_post_id === "sin-post") return false;

  const { data: otro } = await db
    .from("conversations")
    .select("post_preview")
    .eq("channel_account_id", c.channel_account_id)
    .eq("external_post_id", c.external_post_id)
    .not("post_preview", "is", null)
    .limit(1)
    .maybeSingle<{ post_preview: Publicacion }>();
  const pub = otro?.post_preview ?? (await traerPublicacion(c.external_post_id, c.canal.zernio_account_id));
  if (!pub) return false;

  const { error } = await db
    .from("conversations")
    .update({ post_preview: pub, ...(c.post_permalink || !pub.enlace ? {} : { post_permalink: pub.enlace }) })
    .eq("id", c.id);
  if (error) throw error;
  return true;
}
