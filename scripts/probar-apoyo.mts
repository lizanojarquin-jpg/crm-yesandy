// Prueba la IA que contesta horario y ubicación en chats de ventas. Usa la IA de verdad (centavos),
// no escribe a nadie ni cambia nada.
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/probar-apoyo.mts
import { armarHistorial, estadoTienda, leerConocimiento, leerPin, type Turno } from "../src/lib/ia/asesora";
import { pendienteDelCliente, pensarApoyo, puedePreguntarHorarioOUbicacion } from "../src/lib/ia/apoyo";

const vendedora = (t: string): Turno => ({ de: "equipo", texto: t });
const cliente = (t: string): Turno => ({ de: "cliente", texto: t });
const base = [cliente("Hola, tienen jeans de dama talla 8?"), vendedora("Hola! Sí tenemos, te envío unos modelos 😊")];

const casos: [string, Turno[], "contesta" | "no"][] = [
  ["ubicación", [...base, cliente("Dónde están ubicados?")], "contesta"],
  ["horario", [...base, cliente("a qué hora cierran hoy?")], "contesta"],
  ["las dos", [...base, cliente("Me pasa la dirección y el horario porfa")], "contesta"],
  ["pin", [...base, cliente("Me manda el pin para llegar")], "contesta"],
  ["ubicación + precio", [...base, cliente("cuánto cuesta el azul? y dónde quedan?")], "contesta"],
  ["precio", [...base, cliente("Cuánto cuesta el azul?")], "no"],
  ["hora de entrega", [...base, cliente("A qué hora me llega el pedido mañana?")], "no"],
  ["dónde retiro", [...base, cliente("Hacen envíos a Limón? o dónde lo retiro?")], "contesta"],
  ["gracias", [...base, cliente("Muchas gracias")], "no"],
];

const [conocimiento, pin] = await Promise.all([leerConocimiento(), leerPin()]);
console.log("Pin:", pin ?? "(falta: aplicar la migración)");
let malos = 0;
for (const [nombre, turnos, espera] of casos) {
  const texto = pendienteDelCliente(turnos);
  if (!puedePreguntarHorarioOUbicacion(texto)) {
    console.log(`${espera === "no" ? "✅" : "❌"} ${nombre}: el filtro no lo deja pasar`);
    if (espera !== "no") malos++;
    continue;
  }
  const a = await pensarApoyo({
    historial: armarHistorial(turnos),
    conocimiento,
    tienda: estadoTienda(),
    canal: "WhatsApp",
    nombre: "María",
    modelos: [process.env.OPENROUTER_MODEL_ASESORA || "deepseek/deepseek-v4.1-flash-1017", "google/gemini-3-flash-preview"],
  });
  const ok = (a.tema !== null) === (espera === "contesta");
  if (!ok) malos++;
  console.log(`${ok ? "✅" : "❌"} ${nombre}: ${a.tema ?? "ninguno"}${a.texto ? ` → ${a.texto}` : ""}`);
}
console.log(malos ? `\n${malos} casos mal` : "\nTodos bien");
