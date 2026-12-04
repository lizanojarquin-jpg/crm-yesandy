import "server-only";

// Cliente mínimo de OpenRouter (formato OpenAI). Solo servidor.
const URL_API = "https://openrouter.ai/api/v1/chat/completions";

// cache_control marca hasta dónde el texto es siempre igual: Gemini lo guarda y lo cobra a una décima parte.
export type Parte =
  | { type: "text"; text: string; cache_control?: { type: "ephemeral" } }
  | { type: "image_url"; image_url: { url: string } };
export type MensajeIA = { role: "system" | "user" | "assistant"; content: string | Parte[] };

/**
 * Cada modelo lo sirven varios proveedores con precios distintos (DeepSeek: de $0,02 a $0,12 por
 * millón): se pide el más barato y que no guarde ni entrene con los datos de los clientes.
 * Los modelos gratis sí guardan datos: con uno en la lista no se puede exigir eso.
 */
function proveedor(modelos: string[]) {
  return modelos.some((m) => m.endsWith(":free")) ? { sort: "price" } : { sort: "price", data_collection: "deny" };
}

export type LlamadaHerramienta = { id: string; type: "function"; function: { name: string; arguments: string } };
export type MensajeChat =
  | MensajeIA
  | { role: "assistant"; content: string | null; tool_calls: LlamadaHerramienta[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type Herramienta = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

/**
 * Una vuelta de conversación con herramientas (function calling). El modelo está obligado
 * a llamar alguna herramienta; quien llama ejecuta y vuelve a llamar con el resultado.
 */
export async function chatConHerramientas(p: {
  model: string;
  respaldo?: string[];
  messages: MensajeChat[];
  tools: Herramienta[];
  temperature?: number;
  maxTokens?: number;
}): Promise<{ llamadas: LlamadaHerramienta[]; texto: string | null; costo: number | null; modelo: string | null }> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("Falta OPENROUTER_API_KEY");
  const models = [p.model, ...(p.respaldo ?? []).filter((m) => m !== p.model)];
  const llamar = () =>
    fetch(URL_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL ?? "https://crm-yesandy.vercel.app",
        "X-Title": "CRM Yesandy",
      },
      body: JSON.stringify({
        models,
        provider: proveedor(models),
        messages: p.messages,
        tools: p.tools,
        tool_choice: "required",
        temperature: p.temperature ?? 0.4,
        max_tokens: p.maxTokens ?? 900,
        usage: { include: true },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(40_000),
    });
  let res = await llamar();
  for (let intento = 1; intento <= 2 && (res.status === 429 || res.status >= 500); intento++) {
    await new Promise((r) => setTimeout(r, 1500 * intento));
    res = await llamar();
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${JSON.stringify(body?.error ?? body).slice(0, 300)}`);
  const msg = body?.choices?.[0]?.message;
  return {
    llamadas: (msg?.tool_calls ?? []) as LlamadaHerramienta[],
    texto: typeof msg?.content === "string" ? msg.content : null,
    costo: body?.usage?.cost ?? null,
    modelo: typeof body?.model === "string" ? body.model : null,
  };
}

/**
 * Rescata un JSON cortado o lleno de saltos de línea repetidos
 * (p. ej. {"etapa": "ninguna", "motivo": "La tienda envía\n\n\n\n…).
 */
export function repararJSON(texto: string): unknown | null {
  const limpiar = (s: string) =>
    s
      .replace(/(?:\\n|\\r|\\t|\s){3,}/g, " ") // rachas de saltos de línea o espacios
      .replace(/\\+$/, "") // escape a medias al final
      .trimEnd();
  // Primero hasta la última llave (texto alrededor); si no cierra, desde la primera llave hasta el final.
  const candidatos = [texto.match(/\{[\s\S]*\}/)?.[0], texto.match(/\{[\s\S]*/)?.[0]].filter((x): x is string => Boolean(x));
  for (const c of candidatos) {
    const s = limpiar(c);
    for (const cierre of ["", '"}', "}", '"]}', "]}"]) {
      try {
        const v = JSON.parse(s + cierre);
        if (v && typeof v === "object") return v;
      } catch {}
    }
  }
  return null;
}

export async function completarJSON<T>(p: {
  model: string;
  respaldo?: string[];
  esReintento?: boolean;
  messages: MensajeIA[];
  schema: Record<string, unknown>;
  nombre: string;
  maxTokens?: number;
}): Promise<{ datos: T; costo: number | null }> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("Falta OPENROUTER_API_KEY");
  const llamar = () =>
    fetch(URL_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL ?? "https://crm-yesandy.vercel.app",
        "X-Title": "CRM Yesandy",
      },
      body: JSON.stringify({
        // Si el modelo principal está saturado, OpenRouter prueba el de respaldo.
        models: [p.model, ...(p.respaldo ?? []).filter((m) => m !== p.model)],
        provider: proveedor([p.model]),
        messages: p.messages,
        temperature: 0,
        max_tokens: p.maxTokens ?? 300,
        response_format: { type: "json_schema", json_schema: { name: p.nombre, strict: true, schema: p.schema } },
        usage: { include: true },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });

  let res = await llamar();
  // Reintentos ante saturación del proveedor (429) o fallas temporales (5xx).
  for (let intento = 1; intento <= 2 && (res.status === 429 || res.status >= 500); intento++) {
    await new Promise((r) => setTimeout(r, 1500 * intento));
    res = await llamar();
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${JSON.stringify(body?.error ?? body).slice(0, 300)}`);
  const texto: string = body?.choices?.[0]?.message?.content ?? "";
  try {
    // Algunos modelos envuelven el JSON en ```json … ```.
    const json = texto.match(/\{[\s\S]*\}/)?.[0];
    if (!json) throw new Error("sin JSON");
    return { datos: JSON.parse(json) as T, costo: body?.usage?.cost ?? null };
  } catch {
    // A veces el modelo repite saltos de línea hasta cortarse: se intenta rescatar el JSON.
    const rescatado = repararJSON(texto);
    if (rescatado) return { datos: rescatado as T, costo: body?.usage?.cost ?? null };
    // Respuesta dañada: se repite una vez con el modelo de respaldo.
    if (p.respaldo?.length && !p.esReintento) {
      return completarJSON<T>({ ...p, model: p.respaldo[0], respaldo: [], esReintento: true });
    }
    throw new Error(`Respuesta sin JSON válido: ${texto.slice(0, 200)}`);
  }
}
