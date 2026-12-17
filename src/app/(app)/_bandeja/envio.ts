import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { getUsuarioActual } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { envioEnDuda, llaveYaUsada, markConversationRead, privateReplyToComment, replyToComment, sendInboxMessage, ZernioError } from "@/lib/zernio/client";
import { clasificarMensaje } from "@/lib/ia/clasificador";
import { transcribirAudiosDeMensaje } from "@/lib/ia/transcribir";
import { ventanaMensajes } from "@/lib/inbox/ventana";
import { marcarNoRespondible, motivoNoRespondible } from "@/lib/inbox/respondible";

// Envío de respuestas. Lo usan la acción `enviar` (fotos y audios) y la ruta /api/enviar (texto):
// el texto no va como acción porque Next manda las acciones de una en una y se perdería el resultado
// si la vendedora cambia de chat antes de que termine.

/**
 * `enviadas`: fotos que alcanzaron a salir (en orden) cuando el envío se cortó a la mitad.
 * `dudosa`: archivo que WhatsApp no confirmó; para mandarlo otra vez hay que subirlo de nuevo (llave nueva).
 */
export type Estado = { ok: boolean; mensaje: string; n?: number; enviadas?: number; dudosa?: string } | null;

/** `messageId`: mensaje guardado. `refrescar`: cambió algo en la pantalla aunque el envío fallara. */
export type Resultado = NonNullable<Estado> & { messageId?: string | null; refrescar?: boolean };

/** Fotos por envío. El chat manda más en grupos de este tamaño (cada grupo tarda unos 12 s). */
export const MAX_FOTOS = 10;
export const MAX_IMAGEN = 5 * 1024 * 1024; // límite de WhatsApp
export const MAX_AUDIO = 16 * 1024 * 1024; // límite de WhatsApp
/** Videos: WhatsApp acepta hasta 16 MB; Messenger e Instagram, 25 MB. */
export const MAX_VIDEO: Record<string, number> = { whatsapp: 16 * 1024 * 1024, facebook: 25 * 1024 * 1024, instagram: 25 * 1024 * 1024 };
/** Canales que reciben audios y videos por mensaje directo (TikTok solo acepta texto o una foto). */
export const CANALES_AUDIO = ["whatsapp", "facebook", "instagram"];
export type TipoArchivo = "image" | "audio" | "video";
/** Tipo de archivo que se guarda, según la extensión (no se confía en lo que diga el navegador). */
export const FORMATOS: Record<string, { tipo: TipoArchivo; mime: string }> = {
  jpg: { tipo: "image", mime: "image/jpeg" },
  png: { tipo: "image", mime: "image/png" },
  m4a: { tipo: "audio", mime: "audio/mp4" },
  ogg: { tipo: "audio", mime: "audio/ogg" },
  mp3: { tipo: "audio", mime: "audio/mpeg" },
  mp4: { tipo: "video", mime: "video/mp4" },
};
export const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "video/mp4": "mp4",
};
export const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;
/**
 * Formato de audio que acepta cada canal: WhatsApp nota de voz OGG/Opus o, de respaldo en iPhones
 * que no pueden crearla, MP3 (rechaza el M4A del navegador); Instagram rechaza OGG y acepta M4A;
 * Messenger acepta M4A.
 */
export const AUDIO_DEL_CANAL: Record<string, string[]> = { whatsapp: ["ogg", "mp3"], facebook: ["m4a"], instagram: ["m4a"] };

/** Conversación con los datos que hacen falta para enviar. La lectura pasa por RLS. */
export async function cargar(conversationId: string) {
  const sb = await createClient();
  const { data } = await sb
    .from("conversations")
    .select(
      "id, kind, external_conversation_id, external_post_id, last_inbound_at, assigned_to, ai_attending, " +
        "canal:channel_accounts(platform, zernio_account_id)",
    )
    .eq("id", conversationId)
    .maybeSingle()
    .returns<{
      id: string;
      kind: "dm" | "comment";
      external_conversation_id: string;
      external_post_id: string | null;
      last_inbound_at: string | null;
      assigned_to: string | null;
      ai_attending: boolean;
      canal: { platform: "whatsapp" | "facebook" | "instagram" | "tiktok"; zernio_account_id: string };
    } | null>();
  return data;
}

/** Solo responde quien tomó la conversación, o un administrador. */
export function sinPermisoParaResponder(
  usuario: { id: string; rol: string },
  conv: { assigned_to: string | null; ai_attending: boolean },
): Estado {
  if (usuario.rol === "admin" || usuario.rol === "supervisor" || conv.assigned_to === usuario.id) return null;
  return {
    ok: false,
    mensaje: conv.assigned_to
      ? "Esta conversación la atiende otra persona. Solo ella, supervisión y administración pueden responder."
      : conv.ai_attending
        ? "La asesora IA está atendiendo a este cliente. Te avisamos cuando esté listo para tomarlo."
        : "Toma la conversación para poder responder.",
  };
}

/** Una persona entra a un chat que tenía la IA: la IA se retira y deja de bloquearlo. */
export async function retirarIA(conversationId: string) {
  await createAdminClient()
    .from("conversations")
    .update({ ai_mode: "off", ai_attending: false, ai_attending_since: null })
    .eq("id", conversationId)
    .eq("ai_attending", true);
}

export function explicar(e: unknown): string {
  if (e instanceof ZernioError) {
    const t = JSON.stringify(e.body ?? "");
    if (t.includes("idempotency_conflict")) return "El envío anterior todavía está en camino. Espera unos segundos y toca enviar otra vez.";
    if (t.includes("TEMPLATE_REQUIRED")) return "WhatsApp pide una plantilla aprobada: pasaron más de 24 horas desde el último mensaje del cliente.";
    if (t.includes("132001")) return "Meta no encontró esa plantilla (revisa el nombre y el idioma).";
    if (t.includes("131047")) return "Pasaron más de 24 horas: solo se puede enviar una plantilla aprobada.";
    if (t.includes("privateReplyConsumed")) return "Ese comentario ya recibió su mensaje privado (Meta permite uno por comentario).";
    if (t.includes("attachment_fetch_failed")) return "La plataforma no pudo descargar el archivo. Intenta de nuevo.";
    if (t.includes("131053") || t.includes("131052")) {
      return "WhatsApp no aceptó el archivo (formato no compatible). Si es un video, prueba grabándolo con el botón de video del CRM.";
    }
    // Meta: el chat lo controla otra app (Bandeja de Meta u otra) y la página no tiene app predeterminada.
    if (t.includes("2018300") || t.includes("another receiver") || t.includes("take_thread_control")) {
      return "Meta no deja responder este chat desde el CRM: otra app de Meta tiene el control de la conversación. Por ahora respóndelo desde Meta Business Suite. Para que no vuelva a pasar, el administrador debe poner a Zernio como app predeterminada en el enrutamiento de conversaciones de la página.";
    }
    // Facebook: la publicación se borró o el CRM no tiene acceso (otra página, anuncio de otra cuenta).
    if (t.includes('"code":100') && t.includes('"error_subcode":33')) {
      return "Facebook no deja responder este comentario desde el CRM: la publicación ya no existe o es de una página o anuncio al que el CRM no tiene acceso. Respóndelo desde Meta Business Suite.";
    }
    if (e.status === 429) return "Demasiados mensajes seguidos. Espera un momento y vuelve a intentar.";
    if (t.includes("message_allowance_exceeded")) return "Se agotaron los mensajes del plan de Zernio de este mes.";
    if (t.includes("PLATFORM_LIMITATION")) {
      return "La red social no deja responder esto desde el CRM con la conexión actual. El administrador debe volver a conectar la cuenta en Configuración.";
    }
    if (t.includes("platform_api_error") && e.status === 422) {
      return "La red social rechazó la respuesta: el comentario se borró, los comentarios están cerrados o la publicación es muy vieja.";
    }
    if (t.includes("platform_api_error") && e.status === 403) {
      return "La red social no deja que la cuenta del negocio comente en esta publicación. Respóndelo desde la app.";
    }
    // Lo que diga la plataforma, para poder averiguar qué pasó.
    const detalle = (e.body as { platformError?: { message?: string } } | null)?.platformError?.message;
    return `No se pudo enviar. ${detalle ?? e.message}`;
  }
  return e instanceof Error ? `No se pudo enviar. ${e.message}` : "No se pudo enviar.";
}

/** Rutas subidas con `prepararSubida`: solo se aceptan las de esta conversación. */
function leerAdjuntos(conversationId: string, fd: FormData) {
  const patron = new RegExp(`^${conversationId}/enviados/[0-9a-f-]{36}\\.(jpg|png|m4a|ogg|mp3|mp4)$`);
  const rutas = fd.getAll("adjunto").map(String);
  if (rutas.some((r) => !patron.test(r))) return null;
  return rutas.map((ruta) => ({ ruta, ...FORMATOS[ruta.split(".").pop()!] }));
}

/** Envía un mensaje directo (texto, varias fotos o un audio) o responde un comentario desde el CRM. */
export async function enviarMensaje(conversationId: string, fd: FormData): Promise<Resultado> {
  const inicio = Date.now();
  const usuario = await getUsuarioActual();
  const conv = await cargar(conversationId);
  if (!conv) return { ok: false, mensaje: "La conversación no existe." };
  const bloqueo = sinPermisoParaResponder(usuario, conv);
  if (bloqueo) return bloqueo;

  const texto = String(fd.get("mensaje") ?? "").trim();
  const adjuntos = leerAdjuntos(conv.id, fd);
  if (!adjuntos) return { ok: false, mensaje: "Hay un archivo que no corresponde a esta conversación." };
  // Fotos y videos salen igual: uno por mensaje, el texto como pie del primero en WhatsApp.
  const fotos = adjuntos.filter((a) => a.tipo !== "audio");
  const audio = adjuntos.find((a) => a.tipo === "audio");
  const privado = fd.get("privado") === "1";
  const idem = String(fd.get("idem") ?? "") || undefined;

  if (!texto && !adjuntos.length) return { ok: false, mensaje: "Escribe un mensaje o adjunta una foto." };
  if (texto.length > 4000) return { ok: false, mensaje: "El mensaje es demasiado largo." };
  if (fotos.length > MAX_FOTOS) return { ok: false, mensaje: `Se pueden enviar hasta ${MAX_FOTOS} fotos a la vez.` };
  if (audio && (adjuntos.length > 1 || texto)) return { ok: false, mensaje: "El audio se envía solo." };

  const admin = createAdminClient();
  const accountId = conv.canal.zernio_account_id;
  const platform = conv.canal.platform;
  let enviadas = 0;
  let enCurso: (typeof adjuntos)[number] | null = null;
  let messageId: string | null = null;

  try {
    if (conv.kind === "comment") {
      if (adjuntos.length) return { ok: false, mensaje: "A los comentarios solo se responde con texto." };
      // Se responde al último comentario del cliente en este hilo.
      const { data: ultimo } = await admin
        .from("messages")
        .select("external_message_id")
        .eq("conversation_id", conv.id)
        .eq("direction", "inbound")
        .not("external_message_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!ultimo?.external_message_id || !conv.external_post_id) {
        return { ok: false, mensaje: "No encontré el comentario al que responder." };
      }

      if (privado) {
        if (platform !== "facebook" && platform !== "instagram") {
          return { ok: false, mensaje: "El mensaje privado solo existe en Facebook e Instagram." };
        }
        await privateReplyToComment(conv.external_post_id, ultimo.external_message_id, { accountId, message: texto });
        // Queda anotado en el hilo del comentario. La copia en el chat privado llega por el webhook.
        const { data: anotado } = await admin.from("messages").insert({
          conversation_id: conv.id,
          direction: "outbound",
          sender_type: "agent",
          sender_profile_id: usuario.id,
          body: `🔒 Mensaje privado: ${texto}`,
          reply_to_external_id: ultimo.external_message_id,
          delivery_status: "sent",
        }).select("id").maybeSingle();
        messageId = anotado?.id ?? null;
      } else {
        const r = await replyToComment(conv.external_post_id, {
          accountId,
          commentId: ultimo.external_message_id,
          message: texto,
          idempotencyKey: idem,
        });
        messageId = await guardarSaliente(admin, conv.id, usuario.id, texto, r.commentId, ultimo.external_message_id);
      }
    } else {
      const v = ventanaMensajes(platform, conv.last_inbound_at);
      if (!v.puede) return { ok: false, mensaje: v.aviso ?? "No se puede escribir en esta conversación." };

      if (audio && !CANALES_AUDIO.includes(platform)) {
        return { ok: false, mensaje: "Los audios solo se pueden enviar por WhatsApp, Messenger e Instagram." };
      }
      if (fotos.some((a) => a.tipo === "video") && !CANALES_AUDIO.includes(platform)) {
        return { ok: false, mensaje: "Los videos solo se pueden enviar por WhatsApp, Messenger e Instagram." };
      }
      if (audio && !AUDIO_DEL_CANAL[platform]?.includes(audio.ruta.split(".").pop()!)) {
        return { ok: false, mensaje: "Este navegador no puede preparar audios para este canal. Actualiza Chrome o Safari." };
      }
      // Lo que escribió el cliente queda como visto. Va después de responder, para no hacer esperar.
      after(() => markConversationRead(conv.external_conversation_id, accountId).catch((e) => console.error("leído", e)));

      // Enlaces temporales para que la plataforma descargue cada archivo (falla si no se subió).
      const urls = new Map<string, string>();
      if (adjuntos.length) {
        const { data: firmadas } = await admin.storage.from("attachments").createSignedUrls(
          adjuntos.map((a) => a.ruta),
          60 * 60,
        );
        for (const f of firmadas ?? []) if (f.signedUrl && !f.error && f.path) urls.set(f.path, f.signedUrl);
        if (adjuntos.some((a) => !urls.has(a.ruta))) return { ok: false, mensaje: "No se pudo subir el archivo. Intenta de nuevo." };
      }

      const base = { accountId, humanAgentTag: v.etiquetaAgente };
      // Con la misma llave, un reintento no repite lo que ya salió.
      // Con fotos, el texto se puede corregir antes de reintentar: su llave cambia si cambia el texto.
      const llaveTexto = idem && adjuntos.length ? `${idem}-txt-${createHash("sha256").update(texto).digest("hex").slice(0, 16)}` : idem;
      const mandarTexto = async () => {
        const r = await sendInboxMessage(conv.external_conversation_id, { ...base, message: texto, idempotencyKey: llaveTexto });
        messageId = await guardarSaliente(admin, conv.id, usuario.id, texto, r.messageId);
      };
      const mandarArchivo = async (a: (typeof adjuntos)[number], conTexto: boolean) => {
        enCurso = a;
        const r = await sendInboxMessage(conv.external_conversation_id, {
          ...base,
          message: conTexto ? texto : undefined,
          attachmentUrl: urls.get(a.ruta),
          attachmentType: a.tipo,
          voiceNote: a.tipo === "audio" && platform === "whatsapp" && a.ruta.endsWith(".ogg"),
          // Cada archivo subido tiene su propia llave: aunque se reintente en otro grupo, nunca sale dos veces.
          idempotencyKey: `${a.tipo === "audio" ? "audio" : "foto"}-${a.ruta.split("/").pop()!.split(".")[0]}`,
        }).catch((e) => {
          // El enlace temporal cambia en cada intento, así que Zernio no repite su respuesta: avisa que la
          // llave ya se usó. Ese archivo ya salió (el celular no se enteró) y ya quedó guardado en el chat.
          if (llaveYaUsada(e)) return null;
          throw e;
        });
        enCurso = null;
        if (!r) {
          enviadas++;
          console.log("ya había salido", { conversacion: conv.id, canal: platform, tipo: a.tipo });
          // Si corrigió el texto antes de reintentar, la foto salió con el texto anterior: el nuevo va aparte.
          if (conTexto && !(await textoYaEnviado(admin, conv.id, texto))) await mandarTexto();
          return;
        }
        const id = await guardarSaliente(admin, conv.id, usuario.id, conTexto ? texto : null, r.messageId, undefined, a.tipo !== "audio");
        if (id) {
          await guardarAdjunto(admin, id, a.ruta, a.mime, a.tipo);
          // El audio se transcribe para que se pueda leer y el seguimiento lo entienda ("ya va en camino").
          if (a.tipo === "audio") {
            after(async () => {
              await transcribirAudiosDeMensaje(id).catch((e) => console.error("transcribir saliente", e));
              await clasificarMensaje(id).catch((e) => console.error("clasificador", e));
            });
          }
        }
        enviadas++;
      };

      if (audio) {
        await mandarArchivo(audio, false);
      } else if (platform === "whatsapp") {
        // WhatsApp: el texto va como pie de la primera foto.
        if (!fotos.length) await mandarTexto();
        for (const [i, f] of fotos.entries()) await mandarArchivo(f, i === 0 && !!texto);
      } else {
        // Facebook, Instagram y TikTok no juntan foto y texto: primero el texto y después las fotos.
        if (texto) await mandarTexto();
        for (const f of fotos) await mandarArchivo(f, false);
      }
    }
  } catch (e) {
    const falla = explicar(e);
    // Queda en los registros de Vercel para revisar después qué rechazó la plataforma.
    console.error("enviar falló", { conversacion: conv.id, tipo: conv.kind, canal: platform, status: (e as ZernioError).status, cuerpo: (e as ZernioError).body ?? String(e) });
    // Falla definitiva: queda la nota para el equipo y deja de contar como pendiente.
    const motivo = motivoNoRespondible(e, conv.kind, privado);
    if (motivo) await marcarNoRespondible(conv.id, motivo);
    const dudoso = enCurso as (typeof adjuntos)[number] | null;
    if (dudoso && envioEnDuda(e, platform)) {
      const que = dudoso.tipo === "audio" ? "el audio" : dudoso.tipo === "video" ? "el video" : fotos.length > 1 ? "la primera foto de las que quedan" : "la foto";
      return {
        ok: false,
        refrescar: true,
        enviadas,
        dudosa: dudoso.ruta,
        mensaje: `WhatsApp no confirmó si llegó ${que}. Revisa el chat: si ya aparece, no hace falta mandar eso otra vez (bórralo de aquí); si no aparece, toca enviar.`,
      };
    }
    if (fotos.length > 1 && enviadas > 0) {
      return {
        ok: false,
        refrescar: true,
        enviadas,
        mensaje: `Se enviaron ${enviadas} de ${fotos.length} fotos. ${falla} Toca enviar otra vez para mandar las que faltan.`,
      };
    }
    return { ok: false, mensaje: falla, enviadas, refrescar: Boolean(motivo) };
  }

  // Si la IA había pasado la conversación, quien responde la atiende. Si la IA la tenía
  // (solo administración puede escribir ahí), la IA se retira.
  await Promise.all([tomarTraspasos(conv.id, usuario.id), conv.ai_attending ? retirarIA(conv.id) : null]);
  console.log("enviado", { canal: platform, tipo: conv.kind, archivos: adjuntos.length, ms: Date.now() - inicio });
  return { ok: true, mensaje: "Enviado", n: Date.now(), messageId };
}

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Guarda lo enviado con la persona que lo envió. Si el webhook ya trajo el mismo mensaje
 * (mismo id externo), solo se completa quién lo envió.
 */
export async function guardarSaliente(
  admin: Admin,
  conversationId: string,
  perfilId: string,
  body: string | null,
  externalId: string,
  replyTo?: string,
  clasificar = true,
): Promise<string | null> {
  const { data, error } = await admin
    .from("messages")
    .upsert(
      {
        conversation_id: conversationId,
        direction: "outbound",
        sender_type: "agent",
        sender_profile_id: perfilId,
        body,
        external_message_id: externalId,
        reply_to_external_id: replyTo ?? null,
        delivery_status: "sent",
      },
      { onConflict: "external_message_id" },
    )
    .select("id")
    .single();
  if (error) throw error;
  // "Voy a preparar tu pedido", guías, etc.: se revisa después de responder, sin hacer esperar.
  if (data?.id && clasificar) after(() => clasificarMensaje(data.id).catch((e) => console.error("clasificador", e)));
  return data?.id ?? null;
}

/** ¿Ese texto ya salió en este chat en las últimas 24 horas (lo que dura la llave en Zernio)? */
async function textoYaEnviado(admin: Admin, conversationId: string, texto: string) {
  const { data } = await admin
    .from("messages")
    .select("id")
    .eq("conversation_id", conversationId)
    .eq("direction", "outbound")
    .eq("body", texto)
    .gte("created_at", new Date(Date.now() - 24 * 3600_000).toISOString())
    .limit(1);
  return Boolean(data?.length);
}

async function guardarAdjunto(admin: Admin, messageId: string, ruta: string, mime: string, tipo: TipoArchivo = "image") {
  const { count } = await admin.from("attachments").select("id", { count: "exact", head: true }).eq("message_id", messageId);
  if (count) return; // el webhook ya lo guardó
  await admin.from("attachments").insert({ message_id: messageId, type: tipo, mime_type: mime, storage_path: ruta });
}

/** Marca como atendidos los traspasos abiertos de la IA en esta conversación. */
export async function tomarTraspasos(conversationId: string, perfilId: string) {
  const sb = await createClient();
  await sb
    .from("ai_handoffs")
    .update({ taken_by: perfilId, taken_at: new Date().toISOString() })
    .eq("conversation_id", conversationId)
    .is("taken_by", null);
}

