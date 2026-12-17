/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck: usa funciones de Node que los tipos del proyecto todavía no conocen.
// Prueba del reintento de fotos y audios sin escribir a nadie: Zernio y la base son simulados.
// Uso: node --experimental-transform-types scripts/prueba-reintento.mts
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import path from "node:path";

const g = globalThis as Record<string, unknown>;
const falso = (codigo: string) => ({ url: `data:text/javascript,${encodeURIComponent(codigo)}`, shortCircuit: true });
const FALSOS: Record<string, string> = {
  "server-only": "",
  "next/server": "export const after = () => {};",
  "@/lib/auth": "export const getUsuarioActual = async () => ({ id: 'u1', rol: 'admin' });",
  "@/lib/supabase/server": "export const createClient = async () => globalThis.db;",
  "@/lib/supabase/admin": "export const createAdminClient = () => globalThis.db;",
  "@/lib/ia/clasificador": "export const clasificarMensaje = async () => {};",
  "@/lib/ia/transcribir": "export const transcribirAudiosDeMensaje = async () => {};",
};
registerHooks({
  resolve(id, ctx, sigue) {
    if (id in FALSOS) return falso(FALSOS[id]);
    if (id.startsWith("@/")) {
      const base = path.resolve("src", id.slice(2));
      return { url: pathToFileURL(existsSync(`${base}.ts`) ? `${base}.ts` : `${base}/index.ts`).href, shortCircuit: true };
    }
    return sigue(id, ctx);
  },
});

const CHAT = "11111111-1111-4111-8111-111111111111";
const FOTO = (n: number, ext = "jpg") => `${CHAT}/enviados/${String(n).repeat(8)}-1111-4111-8111-111111111111.${ext}`;
let canal = "whatsapp";
let textos: string[] = []; // lo que quedó guardado en el chat
let firma = 0;

// Base simulada: solo lo que usa el envío.
const consulta = (tabla: string) => {
  let guardado: Record<string, unknown> | null = null;
  const filtros: Record<string, unknown> = {};
  const fin = () => {
    if (tabla === "conversations")
      return { data: { id: CHAT, kind: "dm", external_conversation_id: "ext", last_inbound_at: new Date().toISOString(), assigned_to: "u1", ai_attending: false, canal: { platform: canal, zernio_account_id: "c" } } };
    if (guardado) {
      if (tabla === "messages" && guardado.body) textos.push(String(guardado.body));
      return { data: { id: "m" }, error: null };
    }
    return { data: textos.filter((t) => t === filtros.body).map(() => ({ id: "m" })), count: 0, error: null };
  };
  const q: unknown = new Proxy({}, {
    get: (_, k) => {
      if (k === "then") return (ok: (v: unknown) => void) => ok(fin());
      return (...a: unknown[]) => {
        if (k === "upsert" || k === "insert") guardado = a[0] as Record<string, unknown>;
        if (k === "eq") filtros[String(a[0])] = a[1];
        return q;
      };
    },
  });
  return q;
};
g.db = {
  from: consulta,
  storage: { from: () => ({ createSignedUrls: async (r: string[]) => ({ data: r.map((p) => ({ path: p, signedUrl: `https://x/${p}?token=${++firma}` })) }) }) },
};

// Zernio simulado con su regla: guarda la llave si salió bien (o si WhatsApp dejó la duda); si falló, la suelta.
const llaves = new Map<string, { cuerpo: string; status: number; r: unknown }>();
let entregado: string[] = []; // lo que le llega al cliente
let falla: ((c: Record<string, string>) => { status: number; r: unknown } | null) | null = null;
process.env.ZERNIO_API_KEY = "prueba";
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  if (!String(url).startsWith("https://zernio.com/")) throw new Error(`La prueba no debe salir a ${url}`);
  const llave = (init?.headers as Record<string, string>)["Idempotency-Key"];
  const cuerpo = String(init?.body);
  const dar = (status: number, r: unknown) => new Response(JSON.stringify(r), { status });
  const previa = llaves.get(llave);
  if (previa) return previa.cuerpo === cuerpo ? dar(previa.status, previa.r) : dar(422, { error: "reused", code: "idempotency_key_reused" });
  const c = JSON.parse(cuerpo);
  const f = falla?.(c);
  if (f) {
    if (f.status === 502 && canal === "whatsapp") llaves.set(llave, { cuerpo, ...f });
    return dar(f.status, f.r);
  }
  const foto = c.attachmentUrl ? `[${c.attachmentUrl.split("/").pop()[0]}]` : "";
  entregado.push(foto + (c.message ?? ""));
  const r = { data: { messageId: `z${entregado.length}` } };
  llaves.set(llave, { cuerpo, status: 200, r });
  return dar(200, r);
}) as typeof fetch;
console.error = () => {};
const log = console.log;
console.log = () => {};

const { enviarMensaje } = await import("../src/app/(app)/_bandeja/envio.ts");
const mandar = (texto: string, ...rutas: string[]) => {
  const fd = new FormData();
  fd.set("mensaje", texto);
  fd.set("idem", "intento-1");
  rutas.forEach((r) => fd.append("adjunto", r));
  return enviarMensaje(CHAT, fd);
};
async function caso(nombre: string, en: string, prueba: () => Promise<unknown>, espera: unknown) {
  canal = en;
  textos = [];
  entregado = [];
  llaves.clear();
  falla = null;
  const salio = JSON.stringify(await prueba());
  const ok = salio === JSON.stringify(espera);
  if (!ok) process.exitCode = 1;
  log(`${ok ? "✅" : "❌"} ${nombre}${ok ? "" : `\n   salió:  ${salio}\n   espera: ${JSON.stringify(espera)}`}`);
}
const servidor = { status: 500, r: { error: "caído" } };
const duda = { status: 502, r: { error: "may have reached the recipient", code: "platform_api_error" } };

for (const en of ["whatsapp", "facebook"]) {
  const todo = en === "whatsapp" ? ["[1]hola", "[2]"] : ["hola", "[1]", "[2]"];
  await caso(`${en}: se perdió la respuesta y se reintenta igual → OK y nada repetido`, en, async () => {
    await mandar("hola", FOTO(1), FOTO(2));
    return [(await mandar("hola", FOTO(1), FOTO(2))).ok, entregado];
  }, [true, todo]);
  await caso(`${en}: se cortó en la segunda foto → el reintento manda solo la que falta`, en, async () => {
    falla = (c) => (c.attachmentUrl?.includes("/2222") ? servidor : null);
    const a = await mandar("hola", FOTO(1), FOTO(2));
    falla = null;
    const b = await mandar("hola", FOTO(1), FOTO(2));
    return [a.ok, a.enviadas, b.ok, entregado];
  }, [false, 1, true, todo]);
  await caso(`${en}: corrigió el texto antes de reintentar → el texto nuevo también llega`, en, async () => {
    await mandar("hola", FOTO(1));
    return [(await mandar("precio 5000", FOTO(1))).ok, entregado];
  }, [true, en === "whatsapp" ? ["[1]hola", "precio 5000"] : ["hola", "[1]", "precio 5000"]]);
  const ext = en === "whatsapp" ? "ogg" : "m4a";
  await caso(`${en}: audio reintentado no se repite y un audio nuevo sí sale`, en, async () => {
    await mandar("", FOTO(3, ext));
    const b = await mandar("", FOTO(3, ext));
    const c = await mandar("", FOTO(4, ext));
    return [b.ok, c.ok, entregado];
  }, [true, true, ["[3]", "[4]"]]);
}
await caso("whatsapp: Meta no confirma → avisa cuál, y subida de nuevo sí sale", "whatsapp", async () => {
  falla = (c) => (c.attachmentUrl?.includes("/2222") ? duda : null);
  const a = await mandar("hola", FOTO(1), FOTO(2));
  falla = null;
  const b = await mandar("", FOTO(5));
  return [a.ok, a.enviadas, a.dudosa === FOTO(2), b.ok, entregado];
}, [false, 1, true, true, ["[1]hola", "[5]"]]);
await caso("otro error de Zernio sigue saliendo como falla", "whatsapp", async () => {
  falla = () => ({ status: 422, r: { error: "x", code: "attachment_fetch_failed" } });
  return [(await mandar("hola", FOTO(1))).ok, entregado];
}, [false, []]);
