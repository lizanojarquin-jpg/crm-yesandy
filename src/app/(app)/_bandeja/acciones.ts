"use server";

import { after } from "next/server";
import { refresh } from "next/cache";
import { getUsuarioActual, requireAdmin, requireSupervision } from "@/lib/auth";
import { supervisaVentas } from "@/lib/usuarios";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { markConversationRead, sendTemplate, vistoYEscribiendo } from "@/lib/zernio/client";
import { contarVariables, cuerpo, plantillasDe, rellenar } from "@/lib/inbox/plantillas";
import { avisarLiberado } from "@/lib/push";
import { ventanaMensajes } from "@/lib/inbox/ventana";
import { ETAPAS, type Etapa } from "@/lib/inbox/etiquetas";
import {
  AUDIO_DEL_CANAL,
  CANALES_AUDIO,
  cargar,
  enviarMensaje,
  explicar,
  EXTENSION,
  FORMATOS,
  guardarSaliente,
  MAX_AUDIO,
  MAX_FOTOS,
  MAX_IMAGEN,
  MAX_VIDEO,
  MB,
  retirarIA,
  sinPermisoParaResponder,
  tomarTraspasos,
  type Estado as EstadoEnvio,
  type TipoArchivo,
} from "./envio";

export type Estado = EstadoEnvio;

export type Subida = { ok: true; subidas: { ruta: string; token: string }[] } | { ok: false; mensaje: string };

/**
 * Prepara la subida de fotos o de un audio: el navegador los sube directo al almacenamiento
 * (sin pasar por el servidor, que tiene límite de tamaño) y después llama a `enviar` con las rutas.
 */
export async function prepararSubida(
  conversationId: string,
  archivos: { tipo: TipoArchivo; mime: string; tamano: number }[],
): Promise<Subida> {
  const usuario = await getUsuarioActual();
  const conv = await cargar(conversationId);
  if (!conv) return { ok: false, mensaje: "La conversación no existe." };
  const bloqueo = sinPermisoParaResponder(usuario, conv);
  if (bloqueo) return { ok: false, mensaje: bloqueo.mensaje };
  if (conv.kind !== "dm") return { ok: false, mensaje: "A los comentarios solo se responde con texto." };
  const v = ventanaMensajes(conv.canal.platform, conv.last_inbound_at);
  if (!v.puede) return { ok: false, mensaje: v.aviso ?? "No se puede escribir en esta conversación." };

  const audios = archivos.filter((a) => a.tipo === "audio");
  if (!archivos.length) return { ok: false, mensaje: "No hay archivos para enviar." };
  if (archivos.length - audios.length > MAX_FOTOS) return { ok: false, mensaje: `Se pueden enviar hasta ${MAX_FOTOS} fotos o videos a la vez.` };
  if (audios.length && (audios.length > 1 || archivos.length > 1)) return { ok: false, mensaje: "El audio se envía solo." };
  if (audios.length && !CANALES_AUDIO.includes(conv.canal.platform)) {
    return { ok: false, mensaje: "Los audios solo se pueden enviar por WhatsApp, Messenger e Instagram." };
  }
  if (archivos.some((a) => a.tipo === "video") && !CANALES_AUDIO.includes(conv.canal.platform)) {
    return { ok: false, mensaje: "Los videos solo se pueden enviar por WhatsApp, Messenger e Instagram." };
  }

  const admin = createAdminClient();
  const subidas: { ruta: string; token: string }[] = [];
  for (const a of archivos) {
    const ext = EXTENSION[a.mime.split(";")[0]];
    if (!ext || FORMATOS[ext].tipo !== a.tipo || (a.tipo === "audio" && !AUDIO_DEL_CANAL[conv.canal.platform]?.includes(ext))) {
      return {
        ok: false,
        mensaje:
          a.tipo === "audio"
            ? "Este navegador no puede preparar audios para este canal. Actualiza Chrome o Safari e intenta de nuevo."
            : a.tipo === "video"
              ? "Este video no se pudo preparar en formato MP4. Prueba con otro video o grábalo desde el CRM."
              : "Solo se pueden enviar fotos JPG o PNG.",
      };
    }
    const maximo = a.tipo === "audio" ? MAX_AUDIO : a.tipo === "video" ? (MAX_VIDEO[conv.canal.platform] ?? 0) : MAX_IMAGEN;
    if (a.tamano <= 0 || a.tamano > maximo) {
      return {
        ok: false,
        mensaje:
          a.tipo === "audio"
            ? "El audio pesa demasiado (máximo 16 MB)."
            : a.tipo === "video"
              ? `El video pesa demasiado: este canal acepta hasta ${MB(maximo)}. Envía uno más corto.`
              : "Cada foto puede pesar hasta 5 MB.",
      };
    }
    const ruta = `${conv.id}/enviados/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await admin.storage.from("attachments").createSignedUploadUrl(ruta);
    if (error || !data) return { ok: false, mensaje: "No se pudo preparar la subida. Intenta de nuevo." };
    subidas.push({ ruta, token: data.token });
  }
  return { ok: true, subidas };
}

/** Fotos y audios desde el chat. El texto solo va por /api/enviar (ver envio.ts). */
export async function enviar(conversationId: string, _prev: Estado, fd: FormData): Promise<Estado> {
  const { messageId, refrescar, ...estado } = await enviarMensaje(conversationId, fd);
  void messageId;
  if (estado.ok || refrescar) refresh();
  return estado;
}

/** «Ya lo atendí»: sale de «Seguimiento importante» hasta que haya mensajes nuevos. */
export async function quitarSeguimiento(conversationId: string) {
  const usuario = await getUsuarioActual();
  const admin = createAdminClient();
  const { data: c } = await admin.from("conversations").select("assigned_to, last_message_at").eq("id", conversationId).maybeSingle();
  if (!c || (!supervisaVentas(usuario.rol) && c.assigned_to && c.assigned_to !== usuario.id)) return;
  await admin
    .from("conversations")
    .update({ seguimiento_tipo: null, seguimiento_motivo: null, seguimiento_revisado: c.last_message_at })
    .eq("id", conversationId);
  refresh();
}

/** Envía una plantilla aprobada de WhatsApp (para escribir fuera de las 24 h). */
export async function enviarPlantilla(conversationId: string, _prev: Estado, fd: FormData): Promise<Estado> {
  const usuario = await getUsuarioActual();
  const conv = await cargar(conversationId);
  if (!conv || conv.kind !== "dm" || conv.canal.platform !== "whatsapp") {
    return { ok: false, mensaje: "Las plantillas solo se usan en WhatsApp." };
  }
  const bloqueo = sinPermisoParaResponder(usuario, conv);
  if (bloqueo) return bloqueo;
  const nombre = String(fd.get("plantilla") ?? "");
  const idioma = String(fd.get("idioma") ?? "");
  const valores = fd.getAll("variable").map((v) => String(v).trim().slice(0, 500));
  const idem = String(fd.get("idem") ?? "") || undefined;

  // Se vuelve a comprobar en el servidor: que exista, esté aprobada y lleve todos los datos.
  const p = (await plantillasDe(conv.canal.zernio_account_id)).find(
    (x) => x.name === nombre && x.language === idioma && x.status === "APPROVED",
  );
  if (!p) return { ok: false, mensaje: "Esa plantilla no está aprobada." };
  const texto = cuerpo(p);
  const n = contarVariables(texto);
  if (valores.length < n || valores.slice(0, n).some((v) => !v)) {
    return { ok: false, mensaje: "Completa todos los datos de la plantilla." };
  }

  try {
    const r = await sendTemplate(conv.external_conversation_id, {
      accountId: conv.canal.zernio_account_id,
      name: p.name,
      language: p.language,
      params: valores.slice(0, n),
      idempotencyKey: idem,
    });
    const admin = createAdminClient();
    const body = `📋 ${rellenar(texto, valores)}`;
    if (r.messageId) {
      await guardarSaliente(admin, conv.id, usuario.id, body, r.messageId);
    } else {
      await admin.from("messages").insert({
        conversation_id: conv.id,
        direction: "outbound",
        sender_type: "agent",
        sender_profile_id: usuario.id,
        body,
        delivery_status: "sent",
      });
    }
  } catch (e) {
    return { ok: false, mensaje: explicar(e) };
  }
  refresh();
  return { ok: true, mensaje: "Plantilla enviada", n: Date.now() };
}

// ---------------------------------------------------------------------
// Acciones sobre la conversación (con la sesión del usuario: aplican las reglas RLS)
// ---------------------------------------------------------------------
export async function marcarLeida(conversationId: string) {
  const usuario = await getUsuarioActual();
  const sb = await createClient();
  const { data: c } = await sb
    .from("conversations")
    .select("kind, unread_count, assigned_to, external_conversation_id, canal:channel_accounts(zernio_account_id)")
    .eq("id", conversationId)
    .maybeSingle()
    .returns<{
      kind: string;
      unread_count: number;
      assigned_to: string | null;
      external_conversation_id: string;
      canal: { zernio_account_id: string };
    } | null>();
  if (!c) return;
  // Si la atiende otra persona, solo se mira: sigue sin leer para quien la atiende (y el cliente no ve "visto").
  if (c.assigned_to && c.assigned_to !== usuario.id) return;
  if (c.unread_count > 0) await sb.from("conversations").update({ unread_count: 0 }).eq("id", conversationId);
  if (c.kind === "dm") {
    // Igual que abrir el chat en la app: en Messenger e Instagram el cliente ve su mensaje como visto
    // y en Meta deja de aparecer sin leer. Se hace siempre al abrir (aunque la IA ya lo haya atendido).
    after(() => markConversationRead(c.external_conversation_id, c.canal.zernio_account_id).catch((e) => console.error("leído", e)));
  }
}

// ---------------------------------------------------------------------
// Varias conversaciones a la vez (selección en la bandeja)
// ---------------------------------------------------------------------
const MAX_SELECCION = 150;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idsValidos = (ids: string[]) => [...new Set(ids)].filter((id) => UUID.test(id)).slice(0, MAX_SELECCION);

export type ResultadoVarias = { ok: boolean; mensaje: string };

/**
 * Marca como leídas. Ventas: las suyas y las libres (las de otra persona siguen sin leer para ella).
 * Administración: todas las elegidas.
 */
export async function marcarLeidasVarias(ids: string[]): Promise<ResultadoVarias> {
  const usuario = await getUsuarioActual();
  const lista = idsValidos(ids);
  if (!lista.length) return { ok: false, mensaje: "No elegiste conversaciones." };
  const sb = await createClient();
  let q = sb.from("conversations").update({ unread_count: 0 }).in("id", lista).gt("unread_count", 0);
  if (!supervisaVentas(usuario.rol)) q = q.or(`assigned_to.is.null,assigned_to.eq.${usuario.id}`);
  const { data, error } = await q.select("id, kind, external_conversation_id, canal:channel_accounts(zernio_account_id)").returns<
    { id: string; kind: string; external_conversation_id: string; canal: { zernio_account_id: string } }[]
  >();
  if (error) return { ok: false, mensaje: "No se pudieron marcar. Intenta de nuevo." };
  // Como al abrirlas: en Messenger e Instagram el cliente ve su mensaje como visto.
  const dms = (data ?? []).filter((c) => c.kind === "dm");
  if (dms.length) {
    after(async () => {
      for (const c of dms) await markConversationRead(c.external_conversation_id, c.canal.zernio_account_id).catch(() => null);
    });
  }
  refresh();
  const n = data?.length ?? 0;
  const saltadas = !supervisaVentas(usuario.rol) && n < lista.length ? " Las que atiende otra persona siguen sin leer para ella." : "";
  return { ok: true, mensaje: n === 1 ? "1 conversación marcada como leída." + saltadas : `${n} conversaciones marcadas como leídas.${saltadas}` };
}

/**
 * Asigna varias. Administración: a cualquier persona del equipo (o las deja sin asignar).
 * Ventas: solo se las toma ella, y solo las libres que no atiende la IA (igual que "Tomar").
 */
export async function asignarVarias(ids: string[], perfilId: string | null): Promise<ResultadoVarias> {
  const usuario = await getUsuarioActual();
  const lista = idsValidos(ids);
  if (!lista.length) return { ok: false, mensaje: "No elegiste conversaciones." };
  if (perfilId !== null && !UUID.test(perfilId)) return { ok: false, mensaje: "Persona no válida." };
  const esAdmin = supervisaVentas(usuario.rol);
  if (!esAdmin && perfilId !== usuario.id) return { ok: false, mensaje: "Solo administración o supervisión asigna a otra persona." };

  const sb = await createClient();
  if (perfilId) {
    const { data: perfil } = await sb.from("profiles").select("id").eq("id", perfilId).eq("active", true).maybeSingle();
    if (!perfil) return { ok: false, mensaje: "Esa persona no está activa en el equipo." };
  }
  // Ventas no toma lo que no se puede responder.
  let tomables = lista;
  if (!esAdmin) {
    const { data: libres } = await sb.from("conversations").select("id").in("id", lista).is("no_respondible", null);
    tomables = (libres ?? []).map((c) => c.id);
  }
  let q = sb.from("conversations").update({ assigned_to: perfilId }).in("id", tomables);
  if (!esAdmin) q = q.is("assigned_to", null).eq("ai_attending", false);
  const { data, error } = await q.select("id");
  if (error) return { ok: false, mensaje: "No se pudieron asignar. Intenta de nuevo." };
  const hechas = (data ?? []).map((c) => c.id);
  if (perfilId && hechas.length) {
    await sb
      .from("ai_handoffs")
      .update({ taken_by: perfilId, taken_at: new Date().toISOString() })
      .in("conversation_id", hechas)
      .is("taken_by", null);
  }
  refresh();
  const n = hechas.length;
  const faltan = lista.length - n;
  const base = perfilId === null ? `${n} sin asignar.` : n === 1 ? "1 conversación asignada." : `${n} conversaciones asignadas.`;
  return {
    ok: n > 0,
    mensaje: faltan && !esAdmin ? `${base} ${faltan} no se pudieron tomar: ya las atiende alguien o la IA, o no se pueden responder.` : base,
  };
}

/**
 * (Administración) Borra conversaciones del CRM con sus mensajes y archivos. No borra nada en
 * WhatsApp, Facebook ni Instagram: si el cliente vuelve a escribir, aparece como chat nuevo.
 */
export async function eliminarVarias(ids: string[]): Promise<ResultadoVarias> {
  await requireAdmin();
  const lista = idsValidos(ids);
  if (!lista.length) return { ok: false, mensaje: "No elegiste conversaciones." };
  const admin = createAdminClient();
  // Archivos guardados de esos chats (se borran después de las filas).
  const { data: archivos } = await admin
    .from("attachments")
    .select("storage_path, mensaje:messages!inner(conversation_id)")
    .in("mensaje.conversation_id", lista)
    .not("storage_path", "is", null)
    .returns<{ storage_path: string }[]>();
  const { data, error } = await admin.from("conversations").delete().in("id", lista).select("id");
  if (error) return { ok: false, mensaje: "No se pudieron eliminar. Intenta de nuevo." };
  const rutas = (archivos ?? []).map((a) => a.storage_path);
  if (rutas.length) {
    after(async () => {
      for (let i = 0; i < rutas.length; i += 100) await admin.storage.from("attachments").remove(rutas.slice(i, i + 100));
    });
  }
  refresh();
  const n = data?.length ?? 0;
  return { ok: true, mensaje: n === 1 ? "1 conversación eliminada." : `${n} conversaciones eliminadas.` };
}

/** Mientras alguien escribe o graba: "escribiendo…" para el cliente (en WhatsApp además marca leído). */
export async function escribiendo(conversationId: string) {
  const usuario = await getUsuarioActual();
  const conv = await cargar(conversationId);
  if (!conv || conv.kind !== "dm" || sinPermisoParaResponder(usuario, conv)) return;
  if (!ventanaMensajes(conv.canal.platform, conv.last_inbound_at).puede) return;
  // Sin hacer esperar: mientras una acción no termina, las demás del mismo celular hacen fila.
  after(() => vistoYEscribiendo(conv.external_conversation_id, conv.canal.zernio_account_id));
}

/** Solo administración o supervisión asigna a otra persona. (Además lo impide la regla de la base de datos.) */
export async function asignar(conversationId: string, perfilId: string | null) {
  const usuario = await getUsuarioActual();
  if (!supervisaVentas(usuario.rol) && perfilId !== null && perfilId !== usuario.id) return;
  const sb = await createClient();
  await sb.from("conversations").update({ assigned_to: perfilId }).eq("id", conversationId);
  refresh();
}

/**
 * Tomar: ventas solo toma conversaciones libres que no esté atendiendo la IA
 * (la IA las habilita al pasarlas a vendedora). Administración puede tomar cualquiera.
 */
export async function tomar(conversationId: string) {
  const usuario = await getUsuarioActual();
  const sb = await createClient();
  const supervisa = supervisaVentas(usuario.rol);
  if (!supervisa) {
    // Ventas no toma lo que no se puede responder (la nota en el chat dice por qué).
    const { data: libre } = await sb.from("conversations").select("id").eq("id", conversationId).is("no_respondible", null).maybeSingle();
    if (!libre) return refresh();
  }
  let q = sb.from("conversations").update({ assigned_to: usuario.id }).eq("id", conversationId);
  if (!supervisa) q = q.is("assigned_to", null).eq("ai_attending", false);
  const { data } = await q.select("id");
  if (data?.length) {
    await tomarTraspasos(conversationId, usuario.id);
    if (supervisa) await retirarIA(conversationId);
  }
  refresh();
}

/** (Administración o supervisión) Quita el chat a la IA y lo deja disponible para que lo tome ventas. */
export async function liberarParaVentas(conversationId: string) {
  const usuario = await requireSupervision();
  const admin = createAdminClient();
  const { data } = await admin
    .from("conversations")
    .update({ ai_mode: "handoff", ai_attending: false, ai_attending_since: null })
    .eq("id", conversationId)
    .select("id");
  if (data?.length) {
    await admin.from("ai_handoffs").insert({ conversation_id: conversationId, reason: usuario.rol === "admin" ? "Administración lo liberó para ventas." : "Supervisión lo liberó para ventas.", summary: {} });
    after(() => avisarLiberado(conversationId).catch(() => null));
  }
  refresh();
}

/** Enciende o apaga la asesora IA en una conversación. */
export async function cambiarIAConversacion(conversationId: string, modo: "on" | "off") {
  await getUsuarioActual();
  const sb = await createClient();
  // La regla de la base de datos decide si esta persona puede (dueña del chat o administración).
  const { data } = await sb.from("conversations").update({ ai_mode: modo }).eq("id", conversationId).select("id");
  if (data?.length && modo === "off") await retirarIA(conversationId);
  refresh();
}

/** (Admin) Marca o desmarca un contacto para probar la IA en modo "Solo pruebas". */
export async function alternarContactoPrueba(contactId: string) {
  const usuario = await requireAdmin();
  const admin = createAdminClient();
  const { data } = await admin.from("app_settings").select("value").eq("key", "ai_contactos_prueba").maybeSingle();
  const lista = Array.isArray(data?.value) ? data.value.map(String) : [];
  const nueva = lista.includes(contactId) ? lista.filter((x) => x !== contactId) : [...lista, contactId];
  await admin
    .from("app_settings")
    .upsert({ key: "ai_contactos_prueba", value: nueva, updated_by: usuario.id }, { onConflict: "key" });
  refresh();
}

export async function cambiarEstado(conversationId: string, estado: "open" | "closed") {
  await getUsuarioActual();
  const sb = await createClient();
  await sb.from("conversations").update({ status: estado }).eq("id", conversationId);
  refresh();
}

// ---------------------------------------------------------------------
// Ficha del contacto
// ---------------------------------------------------------------------
export async function guardarContacto(contactId: string, _prev: Estado, fd: FormData): Promise<Estado> {
  await getUsuarioActual();
  const txt = (k: string, max: number) => {
    const v = String(fd.get(k) ?? "").trim().slice(0, max);
    return v || null;
  };
  const fecha = String(fd.get("seguimiento") ?? "");
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { ok: false, mensaje: "Fecha no válida." };

  const sb = await createClient();
  const { error } = await sb
    .from("contacts")
    .update({
      name: txt("nombre", 120),
      phone: txt("telefono", 40),
      notes: txt("notas", 4000),
      loss_reason: txt("motivo", 300),
      // A las 8 a. m. de Costa Rica del día elegido.
      follow_up_at: fecha ? `${fecha}T08:00:00-06:00` : null,
    })
    .eq("id", contactId);
  if (error) return { ok: false, mensaje: "No se pudo guardar." };
  refresh();
  return { ok: true, mensaje: "Guardado", n: Date.now() };
}

export async function cambiarEtapa(contactId: string, etapa: Etapa) {
  await getUsuarioActual();
  if (!ETAPAS.some((e) => e.valor === etapa)) return;
  const sb = await createClient();
  // El trigger actualiza la etapa del contacto y guarda de dónde venía.
  await sb.from("stage_events").insert({ contact_id: contactId, to_stage: etapa, source: "manual" });
  refresh();
}

/** Confirma la etapa que detectó la IA (la marca de "por revisar" se quita sola). */
export async function confirmarEtapa(contactId: string) {
  const usuario = await getUsuarioActual();
  const sb = await createClient();
  const { data: ev } = await sb
    .from("stage_events")
    .select("id")
    .eq("contact_id", contactId)
    .eq("source", "ai")
    .is("confirmed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (ev) {
    await sb.from("stage_events").update({ confirmed_by: usuario.id, confirmed_at: new Date().toISOString() }).eq("id", ev.id);
  }
  refresh();
}
