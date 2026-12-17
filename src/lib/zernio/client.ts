import "server-only";

// Cliente mínimo de la API de Zernio (https://zernio.com/api/v1). Solo servidor.
const BASE = "https://zernio.com/api/v1";

export class ZernioError extends Error {
  constructor(
    message: string,
    public status: number,
    public body: unknown,
  ) {
    super(message);
  }
}

/**
 * La llave ya se usó con otro contenido. Zernio solo guarda la llave de lo que salió bien (o de lo que
 * WhatsApp dejó en duda), así que con una llave propia de cada archivo significa "esto ya salió".
 */
export const llaveYaUsada = (e: unknown) =>
  e instanceof ZernioError && e.status === 422 && (e.body as { code?: string } | null)?.code === "idempotency_key_reused";

/** WhatsApp no dijo si entregó el mensaje. Con la misma llave Zernio no lo vuelve a mandar. */
export const envioEnDuda = (e: unknown, platform: string) => platform === "whatsapp" && e instanceof ZernioError && e.status === 502;

function apiKey() {
  const key = process.env.ZERNIO_API_KEY;
  if (!key) throw new Error("Falta ZERNIO_API_KEY");
  return key;
}

export async function zernio<T>(
  path: string,
  init: RequestInit & { query?: Record<string, string | number | boolean | undefined> } = {},
): Promise<T> {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(init.query ?? {})) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      ...(typeof init.body === "string" ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });
  const text = await res.text();
  const body = text ? safeJson(text) : null;
  if (!res.ok) {
    const msg = (body as { error?: string } | null)?.error ?? res.statusText;
    throw new ZernioError(`Zernio ${res.status}: ${msg}`, res.status, body);
  }
  return body as T;
}

function safeJson(t: string) {
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

// ---------- Tipos (solo los campos que usamos) ----------
export type ZernioPlatform = "whatsapp" | "facebook" | "instagram" | "tiktok" | string;

export type ZernioAccount = {
  _id: string;
  platform: ZernioPlatform;
  username?: string | null;
  displayName?: string | null;
  isActive?: boolean;
  needsReconnection?: boolean;
  profileId?: { _id: string } | string;
};

export type ZernioAttachment = {
  type: string;
  mimeType?: string | null;
  url?: string | null;
  filename?: string | null;
};

export type ZernioConversation = {
  id: string;
  accountId: string;
  platform: ZernioPlatform;
  participantId?: string | null;
  participantName?: string | null;
  participantUsername?: string | null;
  updatedTime?: string;
};

export type ZernioListedMessage = {
  id: string;
  conversationId: string;
  accountId: string;
  platform: ZernioPlatform;
  message?: string | null;
  senderId?: string | null;
  senderName?: string | null;
  senderPhoneNumber?: string | null;
  direction: "incoming" | "outgoing";
  attachments?: ZernioAttachment[];
  sentAt?: string | null;
  createdAt?: string | null;
  deliveryStatus?: string | null;
  /** No viene en el webhook: solo en la lista de mensajes. */
  metadata?: {
    /** Mensaje que el cliente citó al responder (el "responder" de WhatsApp, Messenger e Instagram). */
    quotedMessageId?: string | null;
    /** Ubicación que mandó el cliente (WhatsApp). */
    location?: { latitude?: number; longitude?: number; name?: string | null; address?: string | null } | null;
  } | null;
};

// ---------- Llamadas ----------
export async function getDefaultProfileId(): Promise<string> {
  const { profiles } = await zernio<{ profiles: { _id: string; isDefault?: boolean }[] }>("/profiles");
  const p = profiles.find((x) => x.isDefault) ?? profiles[0];
  if (!p) throw new Error("La cuenta de Zernio no tiene perfiles");
  return p._id;
}

/**
 * Perfil de Zernio de este CRM. La misma cuenta de Zernio puede tener varios negocios
 * (Yesandy, TicoMall…), cada uno en su perfil: el CRM solo ve y conecta las cuentas del suyo.
 * ZERNIO_PROFILE_ID lo fija; si falta, se usa el perfil por defecto (el de Yesandy).
 */
export async function perfilDelCrm(): Promise<string> {
  return process.env.ZERNIO_PROFILE_ID?.trim() || getDefaultProfileId();
}

const idPerfil = (a: ZernioAccount) => (typeof a.profileId === "string" ? a.profileId : a.profileId?._id);

/** Cuentas conectadas del perfil de este CRM (nunca las de otro negocio). */
export async function listAccounts(): Promise<ZernioAccount[]> {
  const profileId = await perfilDelCrm();
  const { accounts } = await zernio<{ accounts: ZernioAccount[] }>("/accounts", { query: { profileId } });
  return accounts.filter((a) => idPerfil(a) === profileId);
}

export async function getConnectUrl(platform: string, redirectUrl: string): Promise<string> {
  const profileId = await perfilDelCrm();
  // WhatsApp sin "onboarding" = coexistencia (el número sigue en la app del celular).
  const { authUrl } = await zernio<{ authUrl: string }>(`/connect/${platform}`, {
    query: { profileId, redirect_url: redirectUrl },
  });
  return authUrl;
}

export async function listConversations(accountId: string, cursor?: string) {
  return zernio<{ data: ZernioConversation[]; pagination?: { hasMore: boolean; nextCursor?: string | null } }>(
    "/inbox/conversations",
    { query: { accountId, limit: 100, cursor } },
  );
}

export async function listMessages(conversationId: string, accountId: string, cursor?: string) {
  return zernio<{ messages: ZernioListedMessage[]; pagination?: { hasMore: boolean; nextCursor?: string | null } }>(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/messages`,
    { query: { accountId, limit: 100, cursor } },
  );
}

/** Los mensajes más recientes de la conversación (del más nuevo al más viejo). */
export async function listRecentMessages(conversationId: string, accountId: string, limit = 20) {
  const r = await zernio<{ messages: ZernioListedMessage[] }>(`/inbox/conversations/${encodeURIComponent(conversationId)}/messages`, {
    query: { accountId, limit, sortOrder: "desc" },
  });
  return r.messages ?? [];
}

// ---------- Envío ----------
function idem(key?: string): HeadersInit | undefined {
  return key ? { "Idempotency-Key": key } : undefined;
}

/** Envía un mensaje directo. Devuelve el id de la plataforma (el mismo que llega por webhook). */
export async function sendInboxMessage(
  conversationId: string,
  p: {
    accountId: string;
    message?: string;
    attachmentUrl?: string;
    attachmentType?: "image" | "video" | "audio" | "file";
    /** WhatsApp: el audio (OGG/Opus mono) llega como nota de voz. */
    voiceNote?: boolean;
    humanAgentTag?: boolean;
    idempotencyKey?: string;
  },
): Promise<{ messageId: string }> {
  const body: Record<string, unknown> = { accountId: p.accountId };
  if (p.message) body.message = p.message;
  if (p.attachmentUrl) {
    body.attachmentUrl = p.attachmentUrl;
    body.attachmentType = p.attachmentType ?? "image";
    if (p.voiceNote) body.voiceNote = true;
  }
  if (p.humanAgentTag) {
    // Facebook/Instagram fuera de las 24 h: respuesta de una persona (hasta 7 días).
    body.messagingType = "MESSAGE_TAG";
    body.messageTag = "HUMAN_AGENT";
  }
  const r = await zernio<{ data: { messageId: string } }>(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/messages`,
    { method: "POST", body: JSON.stringify(body), headers: idem(p.idempotencyKey) },
  );
  return { messageId: r.data.messageId };
}

// ---------- Plantillas de WhatsApp ----------
export type Plantilla = {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  components?: { type: string; text?: string; format?: string }[];
};

export async function listTemplates(accountId: string): Promise<Plantilla[]> {
  const r = await zernio<{ templates: Plantilla[] }>("/whatsapp/templates", { query: { accountId } });
  return r.templates ?? [];
}

/** Manda una plantilla a revisión de Meta (tarda hasta 24 h). */
export async function createTemplate(p: {
  accountId: string;
  name: string;
  category: "UTILITY" | "MARKETING";
  language: string;
  text: string;
  examples: string[];
}): Promise<{ status: string }> {
  const body: Record<string, unknown> = { type: "body", text: p.text };
  if (p.examples.length) body.example = { body_text: [p.examples] };
  const r = await zernio<{ template: { status: string } }>("/whatsapp/templates", {
    method: "POST",
    body: JSON.stringify({ accountId: p.accountId, name: p.name, category: p.category, language: p.language, components: [body] }),
  });
  return { status: r.template?.status ?? "PENDING" };
}

/** Envía una plantilla aprobada dentro de una conversación de WhatsApp (sirve fuera de las 24 h). */
export async function sendTemplate(
  conversationId: string,
  p: { accountId: string; name: string; language: string; params: string[]; idempotencyKey?: string },
): Promise<{ messageId: string | null }> {
  const element: Record<string, unknown> = { name: p.name, language: p.language };
  if (p.params.length) {
    element.components = [{ type: "body", parameters: p.params.map((text) => ({ type: "text", text })) }];
  }
  const r = await zernio<{ data?: { messageId?: string } }>(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ accountId: p.accountId, template: { elements: [element] } }),
      headers: idem(p.idempotencyKey),
    },
  );
  return { messageId: r.data?.messageId ?? null };
}

/** Responde en público a un comentario. */
export async function replyToComment(
  postId: string,
  p: { accountId: string; commentId: string; message: string; idempotencyKey?: string },
): Promise<{ commentId: string }> {
  const r = await zernio<{ data: { commentId: string } }>(`/inbox/comments/${encodeURIComponent(postId)}`, {
    method: "POST",
    body: JSON.stringify({ accountId: p.accountId, commentId: p.commentId, message: p.message }),
    headers: idem(p.idempotencyKey),
  });
  return { commentId: r.data.commentId };
}

export type ZernioPost = {
  id?: string;
  permalink?: string | null;
  text?: string | null;
  thumbnailUrl?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  createdAt?: string | null;
};

/** Datos de la publicación (texto, portada, enlace). Sirve también para anuncios (publicaciones ocultas). */
export async function getPost(postId: string, accountId: string): Promise<ZernioPost | null> {
  const r = await zernio<{ post?: ZernioPost | null }>(`/inbox/comments/${encodeURIComponent(postId)}`, {
    query: { accountId, limit: 1 },
  });
  return r.post ?? null;
}

export type ZernioPostListado = {
  id: string;
  content?: string | null;
  permalink?: string | null;
  picture?: string | null;
  createdTime?: string | null;
};

/** Publicaciones de la cuenta con comentarios, de la más nueva a la más vieja (no incluye anuncios ocultos). */
export async function listPosts(accountId: string, cursor?: string) {
  return zernio<{ data: ZernioPostListado[]; pagination?: { hasMore?: boolean; nextCursor?: string | null } }>("/inbox/comments", {
    query: { accountId, limit: 100, ...(cursor ? { cursor } : {}) },
  });
}

/** Respuesta privada (mensaje directo) a un comentario. Solo Facebook e Instagram, una vez por comentario, hasta 7 días. */
export async function privateReplyToComment(
  postId: string,
  commentId: string,
  p: { accountId: string; message: string },
): Promise<{ messageId: string | null }> {
  const r = await zernio<{ messageId?: string }>(
    `/inbox/comments/${encodeURIComponent(postId)}/${encodeURIComponent(commentId)}/private-reply`,
    { method: "POST", body: JSON.stringify({ accountId: p.accountId, message: p.message }) },
  );
  return { messageId: r.messageId ?? null };
}

/**
 * Marca la conversación como leída en la plataforma: en Messenger e Instagram envía el "visto".
 * En WhatsApp en coexistencia (el caso de Yesandy) Zernio no envía los checks azules: ahí sirve
 * `sendTyping`, que muestra "escribiendo…" y de paso marca el mensaje como leído.
 */
export async function markConversationRead(conversationId: string, accountId: string) {
  await zernio(`/inbox/conversations/${encodeURIComponent(conversationId)}/read`, {
    method: "POST",
    body: JSON.stringify({ accountId }),
  });
}

/** "Escribiendo…" (WhatsApp hasta 25 s, Messenger 20 s, Instagram). En WhatsApp también marca como leído. */
export async function sendTyping(conversationId: string, accountId: string) {
  await zernio(`/inbox/conversations/${encodeURIComponent(conversationId)}/typing`, {
    method: "POST",
    body: JSON.stringify({ accountId }),
  });
}

/** Antes de responder: visto y "escribiendo…". Nunca hace fallar el envío. */
export async function vistoYEscribiendo(conversationId: string, accountId: string) {
  await Promise.all([
    markConversationRead(conversationId, accountId).catch((e) => console.error("leído", e)),
    sendTyping(conversationId, accountId).catch((e) => console.error("escribiendo", e)),
  ]);
}

/** Descarga un adjunto. Las URLs de WhatsApp de Zernio piden la API key. */
export async function downloadAttachment(url: string): Promise<{ bytes: ArrayBuffer; contentType: string | null }> {
  const isZernio = url.startsWith("/") || new URL(url).hostname.endsWith("zernio.com");
  const full = url.startsWith("/") ? `https://zernio.com${url.startsWith("/api") ? "" : "/api"}${url}` : url;
  const res = await fetch(full, {
    headers: isZernio ? { Authorization: `Bearer ${apiKey()}` } : undefined,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`No se pudo descargar el adjunto (${res.status})`);
  return { bytes: await res.arrayBuffer(), contentType: res.headers.get("content-type") };
}

export type WebhookSetting = { _id: string; name: string; url: string; events: string[]; isActive: boolean; profileIds?: string[] };

export const WEBHOOK_EVENTS = [
  "message.received",
  "message.sent",
  "message.delivered",
  "message.read",
  "message.failed",
  "comment.received",
] as const;

export async function listWebhooks() {
  const { webhooks } = await zernio<{ webhooks: WebhookSetting[] }>("/webhooks/settings");
  return webhooks;
}

export const WEBHOOK_NAME = "CRM Yesandy";

/** Crea o actualiza el endpoint del CRM en Zernio, con el secreto para firmar. */
export async function registerWebhook(url: string): Promise<WebhookSetting> {
  const secret = process.env.ZERNIO_WEBHOOK_SECRET;
  if (!secret) throw new Error("Falta ZERNIO_WEBHOOK_SECRET");
  const existing = (await listWebhooks()).find((w) => w.name === WEBHOOK_NAME);
  // profileIds: Zernio solo manda los eventos del perfil de este CRM (no los de TicoMall u otros).
  const profileIds = [await perfilDelCrm()];
  const body = { name: WEBHOOK_NAME, url, events: [...WEBHOOK_EVENTS], secret, isActive: true, profileIds };
  if (existing) {
    const r = await zernio<{ webhook: WebhookSetting }>("/webhooks/settings", {
      method: "PUT",
      body: JSON.stringify({ webhookId: existing._id, ...body }),
    });
    return r.webhook ?? { ...existing, ...body };
  }
  const r = await zernio<{ webhook: WebhookSetting }>("/webhooks/settings", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return r.webhook;
}

export async function sendTestWebhook(webhookId: string) {
  return zernio("/webhooks/test", { method: "POST", body: JSON.stringify({ webhookId }) });
}
