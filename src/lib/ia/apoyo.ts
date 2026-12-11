import "server-only";
import { chatConHerramientas, type Herramienta, type MensajeChat } from "./openrouter";
import type { Turno } from "./asesora";

// Apoyo a ventas (pedido de Allan, 10-dic): aunque el chat ya lo atienda una vendedora, si el cliente
// pregunta el horario o la ubicación, la IA contesta (con el pin) y cierra invitándolo a venir.
// No toma el chat: la conversación sigue siendo de la vendedora. Aquí solo se decide qué decir.

export type TemaApoyo = "horario" | "ubicacion" | "ambos";

const quitarTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Filtro barato antes de gastar en la IA: si no aparece ninguna de estas palabras, no se pregunta.
const PISTAS =
  /\b(horario|horarios|hora|horas|abren|abre|abierto|abiertos|abierta|cierran|cierra|cerrado|cerrada|atienden|domingo|domingos|feriado|ubicacion|ubicados|ubicadas|ubican|ubicarlos|direccion|donde|quedan|queda|llego|llegar|llegamos|local|tienda fisica|punto fisico|pin|waze|maps|mapa|visitarlos|visitar|ir a ver|pasar por|puedo ir|podemos ir|las senas)\b/;

/** Lo que escribió el cliente desde el último mensaje nuestro (lo que está sin contestar). */
export function pendienteDelCliente(turnos: Turno[]): string {
  const partes: string[] = [];
  for (let i = turnos.length - 1; i >= 0 && turnos[i].de === "cliente"; i--) if (turnos[i].texto) partes.unshift(turnos[i].texto!);
  return partes.join("\n");
}

export const puedePreguntarHorarioOUbicacion = (texto: string) => PISTAS.test(quitarTildes(texto));

const HERRAMIENTA: Herramienta[] = [
  {
    type: "function",
    function: {
      name: "responder_dato",
      description: "Decide si el cliente pregunta por el horario o la ubicación y, si sí, la respuesta.",
      parameters: {
        type: "object",
        properties: {
          tema: {
            type: "string",
            enum: ["horario", "ubicacion", "ambos", "ninguno"],
            description: "Qué pregunta el cliente en sus últimos mensajes. ninguno = no pregunta ni horario ni ubicación.",
          },
          texto: { type: "string", description: "Mensaje para el cliente (vacío si el tema es ninguno). Sin enlaces." },
        },
        required: ["tema", "texto"],
      },
    },
  },
];

function instrucciones(p: {
  conocimiento: string;
  tienda: { abierta: boolean; proxima: string; texto: string };
  canal: string;
  nombre: string | null;
}) {
  return `Eres la asistente virtual de Almacén Yesandy, una tienda en San Rafael de Heredia, Costa Rica. Esta conversación ya la atiende una asesora del equipo (sus mensajes aparecen como "[Escribió una asesora del equipo]"). Tú NO la atiendes: solo intervienes cuando el cliente pregunta por el HORARIO o la UBICACIÓN de la tienda, para que no se quede esperando.

CUÁNDO INTERVIENES
- Mira solo los últimos mensajes del cliente (los que nadie le ha contestado).
- tema "horario": pregunta a qué hora abren o cierran, qué días atienden, si están abiertos hoy o ahora, si puede ir a cierta hora.
- tema "ubicacion": pregunta dónde están, la dirección, cómo llegar, las señas, el pin o el mapa, si tienen tienda física.
- tema "ambos": pregunta las dos cosas.
- tema "ninguno": cualquier otra cosa (precios, tallas, envíos, a qué hora le llega un pedido, pagos, saludos, "gracias"…). En ese caso texto vacío. Si dudas, ninguno.

CÓMO CONTESTAS
- Español de Costa Rica, cálido y natural, tratando de "tú". De 2 a 3 oraciones cortas, como en WhatsApp. Como mucho un emoji.
- No saludes como si empezara la conversación ni te presentes: ya vienen conversando. Nunca digas que eres una persona.
- Contesta con los datos exactos de la información del negocio; no inventes nada.
- Ubicación: da la dirección en pocas palabras y di que le envías el pin (se envía solo después de tu mensaje, en otro mensaje). No escribas enlaces.
- Horario: da el horario y, si viene al caso, dile si ahora está abierto o cuándo abre (mira AHORA).
- Si además preguntó otras cosas (precio, talla, envío…), no las contestes: di que la asesora le confirma eso.
- Cierra siempre con una invitación a venir que lleve a la venta, con una sola pregunta, por ejemplo "¡Te esperamos! ¿Qué día te queda bien pasar?" o "¿Te esperamos hoy o mañana?". Si no puede venir, que sepa que también le hacemos llegar el pedido.
- Nunca des precios ni confirmes tallas, colores o existencias.

INFORMACIÓN DEL NEGOCIO
${p.conocimiento}

AHORA
${p.tienda.texto}. La tienda está ${p.tienda.abierta ? "abierta" : `cerrada; abre ${p.tienda.proxima}`}.
Canal: ${p.canal}. Cliente: ${p.nombre ?? "no sabemos su nombre"}.`;
}

/** Si el cliente preguntó horario o ubicación, el tema y el texto para contestarle; si no, tema null. */
export async function pensarApoyo(p: {
  historial: MensajeChat[];
  conocimiento: string;
  tienda: { abierta: boolean; proxima: string; texto: string };
  canal: string;
  nombre: string | null;
  modelos: string[];
}): Promise<{ tema: TemaApoyo | null; texto: string; costo: number; modelo: string | null }> {
  let costo = 0;
  if (!p.historial.length) return { tema: null, texto: "", costo, modelo: null };
  const messages: MensajeChat[] = [{ role: "system", content: instrucciones(p) }, ...p.historial];
  // Si un modelo contesta vacío o sin la herramienta, prueba el siguiente de la lista.
  for (let i = 0; i < p.modelos.length; i++) {
    const r = await chatConHerramientas({ model: p.modelos[i], respaldo: p.modelos.slice(i + 1, i + 3), messages, tools: HERRAMIENTA });
    costo += r.costo ?? 0;
    const l = r.llamadas.find((x) => x.function.name === "responder_dato");
    if (!l) continue;
    let a: { tema?: string; texto?: string } = {};
    try {
      a = JSON.parse(l.function.arguments || "{}");
    } catch {
      continue;
    }
    const texto = String(a.texto ?? "").trim();
    if (a.tema === "ninguno") return { tema: null, texto: "", costo, modelo: r.modelo };
    if ((a.tema === "horario" || a.tema === "ubicacion" || a.tema === "ambos") && texto) {
      return { tema: a.tema, texto: texto.slice(0, 800), costo, modelo: r.modelo };
    }
  }
  throw new Error("La IA no logró contestar el horario o la ubicación");
}
