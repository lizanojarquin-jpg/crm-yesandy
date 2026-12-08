// Prueba sin gastar saldo ni escribir a nadie: modelos simulados que se enredan.
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/prueba-enredo.mts
import { pensar } from "../src/lib/ia/asesora";

const real = globalThis.fetch;
type Msg = Record<string, unknown>;
const llamada = (name: string, args: unknown): Msg => ({ content: null, tool_calls: [{ id: "x", type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const bien = llamada("responder", { texto: "Estamos en San Rafael de Heredia.", productos: [], pasar_a_vendedora: false, motivo: "", resumen: {} });
const suelto: Msg = { content: "Estamos en Heredia" };
const busca = llamada("buscar_catalogo", { categoria: "todas", palabras: ["sueter"] });

async function caso(nombre: string, contesta: (model: string, n: number, principal: string) => Msg, espera: "responde" | "falla") {
  let n = 0;
  let principal = "";
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    if (!String(url).includes("openrouter.ai")) return real(url, init);
    const model = JSON.parse(String(init?.body)).models[0] as string;
    principal ||= model;
    if (++n > 30) throw new Error("se quedó en un ciclo");
    return new Response(JSON.stringify({ model, choices: [{ message: contesta(model, n, principal) }], usage: { cost: 0 } }), { status: 200 });
  }) as typeof fetch;
  let detalle: string;
  let resultado: "responde" | "falla";
  try {
    const d = await pensar({
      turnos: [{ de: "cliente", texto: "Dónde están ubicados?" }],
      canal: "whatsapp",
      nombre: "Prueba",
      etapa: "new",
    });
    resultado = "responde";
    detalle = d.modelos.join(" → ");
  } catch (e) {
    resultado = "falla";
    detalle = e instanceof Error ? e.message : String(e);
  }
  const ok = resultado === espera && !detalle.includes("ciclo");
  console.log(`${ok ? "✅" : "❌"} ${nombre}: ${resultado} en ${n} llamadas · ${detalle.slice(0, 260)}`);
  if (!ok) process.exitCode = 1;
}

await caso("responde bien", () => bien, "responde");
await caso("busca y responde", (_, n) => (n === 1 ? busca : bien), "responde");
await caso("el principal contesta texto suelto", (m, _, p) => (m === p ? suelto : bien), "responde");
await caso("el principal no para de buscar", (m, _, p) => (m === p ? busca : bien), "responde");
await caso("todos se enredan", () => suelto, "falla");
