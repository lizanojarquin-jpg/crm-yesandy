import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendInboxMessage } from "@/lib/zernio/client";

// Las fotos de productos se envían desde el bucket público "catalogo" y no desde shop.yesandycr.com:
// desde el 2-dic WhatsApp no alcanzaba a bajarlas de la tienda (error 131053, "Media upload error:
// your server hosting media content did not respond back in time") y el cliente no recibía ni la
// foto ni el enlace del producto. Cada foto se copia una vez; si la copia falla, se usa la de la tienda.

const BUCKET = "catalogo";
const MAX_BYTES = 5 * 1024 * 1024; // límite de imágenes de WhatsApp
const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png" };
const yaCopiadas = new Map<string, string>(); // en memoria mientras viva la función

const ruta = (original: string, ext: string) => `${createHash("sha1").update(original).digest("hex")}.${ext}`;

function publica(path: string) {
  return createAdminClient().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Copia la foto al bucket si no estaba. Devuelve su dirección pública o null si no se pudo. */
export async function copiarFotoCatalogo(original: string): Promise<string | null> {
  const enMemoria = yaCopiadas.get(original);
  if (enMemoria) return enMemoria;
  const sb = createAdminClient().storage.from(BUCKET);
  for (const ext of ["jpg", "png"]) {
    const { data: existe } = await sb.exists(ruta(original, ext));
    if (existe) {
      const url = publica(ruta(original, ext));
      yaCopiadas.set(original, url);
      return url;
    }
  }
  try {
    const r = await fetch(original, { signal: AbortSignal.timeout(20_000) });
    const tipo = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const ext = TIPOS[tipo];
    if (!r.ok || !ext) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) return null;
    const path = ruta(original, ext);
    const { error } = await sb.upload(path, bytes, { contentType: tipo === "image/jpg" ? "image/jpeg" : tipo, upsert: true });
    if (error) return null;
    const url = publica(path);
    yaCopiadas.set(original, url);
    return url;
  } catch {
    return null;
  }
}

/** Dirección para enviar la foto por WhatsApp, Messenger o Instagram (la copia propia si se pudo). */
export async function fotoParaEnviar(original: string): Promise<string> {
  return (await copiarFotoCatalogo(original)) ?? original;
}

/**
 * WhatsApp avisó que no pudo entregar una foto de la IA (el aviso llega después de enviarla, así que
 * el respaldo de asesora.ts no se entera). Se manda el pie de la foto (nombre y enlace) como texto,
 * una sola vez por foto.
 */
export async function rescatarFotoFallida(messageId: string) {
  const db = createAdminClient();
  const { data: m } = await db
    .from("messages")
    .select(
      "id, body, sender_type, created_at, conversation_id, adjuntos:attachments(type), " +
        "conv:conversations!inner(external_conversation_id, canal:channel_accounts!inner(platform, zernio_account_id))",
    )
    .eq("id", messageId)
    .single<{
      id: string;
      body: string | null;
      sender_type: string;
      created_at: string;
      conversation_id: string;
      adjuntos: { type: string }[];
      conv: { external_conversation_id: string; canal: { platform: string; zernio_account_id: string } };
    }>();
  if (!m || m.sender_type !== "ai" || !m.body?.trim() || m.conv.canal.platform !== "whatsapp") return;
  if (!m.adjuntos.some((a) => a.type === "image")) return;
  // ¿Ya salió ese mismo texto después de la foto?
  const { count } = await db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", m.conversation_id)
    .eq("sender_type", "ai")
    .eq("body", m.body)
    .gt("created_at", m.created_at)
    .neq("delivery_status", "failed");
  if (count) return;

  const r = await sendInboxMessage(m.conv.external_conversation_id, {
    accountId: m.conv.canal.zernio_account_id,
    message: m.body,
    idempotencyKey: `rescate-foto-${m.id}`,
  });
  await db.from("messages").upsert(
    {
      conversation_id: m.conversation_id,
      direction: "outbound",
      sender_type: "ai",
      sender_profile_id: null,
      body: m.body,
      external_message_id: r.messageId,
      delivery_status: "sent",
    },
    { onConflict: "external_message_id" },
  );
}
