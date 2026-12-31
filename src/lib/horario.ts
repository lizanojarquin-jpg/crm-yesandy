// Horario de la tienda, en un solo lugar (hora de Costa Rica: UTC-6 todo el año).
// Si cambia, actualizar también los textos en la base: business_knowledge ("horario") y
// quick_replies ("Ubicación y horario").
const ABRE = 8 * 60 + 30;
const CIERRA = 17 * 60;
const TEXTO_ABRE = "8:30 a. m.";
/** Días sueltos en que no se abre (AAAA-MM-DD). */
const CERRADO = new Set(["2027-01-01", "2027-01-02"]);

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const DIA_MS = 86400_000;
/** El momento corrido a hora de Costa Rica: se lee con los métodos UTC. */
const enCR = (t: Date) => new Date(t.getTime() - 6 * 3600_000);

/** Minutos del día en que abre y cierra; null = ese día no abre. */
export function horarioDelDia(momento: Date): [number, number] | null {
  const cr = enCR(momento);
  if (cr.getUTCDay() === 0 || CERRADO.has(cr.toISOString().slice(0, 10))) return null;
  return [ABRE, CIERRA];
}

export function estadoHorario(ahora: Date): { abierta: boolean; proxima: string } {
  const cr = enCR(ahora);
  const min = cr.getUTCHours() * 60 + cr.getUTCMinutes();
  const hoy = horarioDelDia(ahora);
  if (hoy && min >= hoy[0] && min < hoy[1]) return { abierta: true, proxima: "" };
  if (hoy && min < hoy[0]) return { abierta: false, proxima: `hoy a las ${TEXTO_ABRE}` };
  let n = 1;
  while (n < 30 && !horarioDelDia(new Date(ahora.getTime() + n * DIA_MS))) n++;
  const dia = DIAS[(cr.getUTCDay() + n) % 7];
  return { abierta: false, proxima: `${n === 1 ? `mañana ${dia}` : `el ${dia}`} a las ${TEXTO_ABRE}` };
}
