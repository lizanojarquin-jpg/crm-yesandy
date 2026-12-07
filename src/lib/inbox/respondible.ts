import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { zernio, ZernioError } from "@/lib/zernio/client";

// Chats y comentarios que no se pueden responder desde el CRM. El motivo se guarda en
// conversations.no_respondible_motivo y lo ve todo el equipo. Un mensaje nuevo lo borra (trigger).
// Los plazos de Meta vencidos no se guardan: los calcula public.no_respondible() en la base.

const SIN_ACCESO =
  "Facebook o Instagram no deja responder este comentario desde el CRM: el comentario o la publicación se borró, o es de un anuncio al que el CRM no tiene acceso. Si todavía lo ves en Meta Business Suite, respóndelo desde ahí.";

const HORAS_ENTRE_REVISIONES = 6;
const MAX_POR_REVISION = 150;

/** El comentario o la publicación ya no existe para la API (no es una falla pasajera). */
function sinAcceso(e: unknown) {
  if (!(e instanceof ZernioError)) return false;
  const t = JSON.stringify(e.body ?? "");
  return t.includes('"code":100') && (t.includes('"error_subcode":33') || t.includes("nonexisting field (comments)"));
}

/** Motivo en español si la falla al enviar es definitiva; null si conviene volver a intentar. */
export function motivoNoRespondible(e: unknown, kind: "dm" | "comment", privado = false): string | null {
  if (!(e instanceof ZernioError)) return null;
  const t = JSON.stringify(e.body ?? "");
  if (kind === "comment") {
    if (sinAcceso(e)) return SIN_ACCESO;
    // Si falló el mensaje privado, todavía se puede responder en público.
    if (privado || !t.includes("platform_api_error")) return null;
    if (e.status === 422) return "La red social rechazó la respuesta: el comentario se borró, los comentarios están cerrados o la publicación es muy vieja.";
    if (e.status === 403) return "La red social no deja que la cuenta del negocio comente en esta publicación. Respóndelo desde la app.";
    return null;
  }
  if (t.includes("2018300") || t.includes("another receiver") || t.includes("take_thread_control")) {
    return "Meta no deja responder este chat desde el CRM porque otra app tiene el control de la conversación. Respóndelo desde Meta Business Suite.";
  }
  if (t.includes('"code":551')) return "Meta no deja escribirle a este cliente: bloqueó a la página o cerró su cuenta.";
  return null;
}

export async function marcarNoRespondible(conversationId: string, motivo: string) {
  const { error } = await createAdminClient().from("conversations").update({ no_respondible_motivo: motivo }).eq("id", conversationId);
  if (error) console.error("no respondible", conversationId, error.message);
}

/**
 * Pregunta a la red social si el último comentario del cliente sigue disponible y guarda el resultado.
 * Una falla pasajera no cambia nada. Devuelve el motivo si no se puede responder.
 */
export async function revisarComentario(conversationId: string, opciones: { soloProbar?: boolean } = {}): Promise<string | null> {
  const db = createAdminClient();
  const { data: c } = await db
    .from("conversations")
    .select("kind, external_post_id, no_respondible_motivo, last_message_at, canal:channel_accounts!inner(zernio_account_id)")
    .eq("id", conversationId)
    .single<{
      kind: string;
      external_post_id: string | null;
      no_respondible_motivo: string | null;
      last_message_at: string;
      canal: { zernio_account_id: string };
    }>();
  if (!c || c.kind !== "comment") return null;
  const { data: ultimo } = await db
    .from("messages")
    .select("external_message_id")
    .eq("conversation_id", conversationId)
    .eq("direction", "inbound")
    .not("external_message_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!ultimo?.external_message_id || !c.external_post_id || c.external_post_id === "sin-post") return c.no_respondible_motivo;

  let motivo: string | null;
  try {
    await zernio(`/inbox/comments/${encodeURIComponent(c.external_post_id)}`, {
      query: { accountId: c.canal.zernio_account_id, commentId: ultimo.external_message_id, limit: 1 },
    });
    // Solo se quita lo que puso esta revisión: que se pueda leer no significa que acepte respuestas.
    motivo = c.no_respondible_motivo === SIN_ACCESO ? null : c.no_respondible_motivo;
  } catch (e) {
    if (!sinAcceso(e)) return c.no_respondible_motivo;
    motivo = SIN_ACCESO;
  }
  if (motivo !== c.no_respondible_motivo && !opciones.soloProbar) {
    // Si mientras tanto llegó otro mensaje, no se toca.
    await db.from("conversations").update({ no_respondible_motivo: motivo }).eq("id", conversationId).eq("last_message_at", c.last_message_at);
  }
  return motivo;
}

/** Cada 6 h: revisa los comentarios abiertos sin contestar (la publicación se pudo borrar después). */
export async function revisarComentariosPendientes() {
  const db = createAdminClient();
  const { data: marca } = await db.from("app_settings").select("value").eq("key", "comentarios_ultima_revision").maybeSingle();
  if (typeof marca?.value !== "string") return;
  if (Date.now() - new Date(marca.value).getTime() < HORAS_ENTRE_REVISIONES * 3600_000) return;
  // Solo sigue quien logra cambiar el valor que leyó (si dos revisan a la vez, una sola sigue).
  const { data: ganada } = await db
    .from("app_settings")
    .update({ value: new Date().toISOString() })
    .eq("key", "comentarios_ultima_revision")
    .eq("value", JSON.stringify(marca.value))
    .select("key");
  if (!ganada?.length) return;

  const { data } = await db
    .from("conversations")
    .select("id, last_inbound_at, last_message_at")
    .eq("kind", "comment")
    .eq("status", "open")
    .order("last_message_at", { ascending: false })
    .limit(1000);
  const ids = (data ?? [])
    .filter((c) => c.last_inbound_at && c.last_message_at && new Date(c.last_message_at).getTime() - new Date(c.last_inbound_at).getTime() <= 1000)
    .slice(0, MAX_POR_REVISION)
    .map((c) => c.id);
  for (let i = 0; i < ids.length; i += 5) {
    await Promise.all(ids.slice(i, i + 5).map((id) => revisarComentario(id).catch((e) => console.error("revisar comentario", id, e))));
  }
}
