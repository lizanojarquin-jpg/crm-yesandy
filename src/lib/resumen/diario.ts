import "server-only";
// Resumen diario guardado: cada mañana desde las 8:00 (hora de Costa Rica) se guarda el resumen de
// pendientes para leerlo en la pantalla Resumen. Lo dispara el webhook con el primer mensaje que llega
// después de esa hora, así que no depende de ninguna computadora encendida.
import { createAdminClient } from "@/lib/supabase/admin";
import { hoyCR } from "./dia";
import { resumenPendientes } from "./pendientes";

export type ResumenGuardado = { dia: string; guardado: string; texto: string };

const CLAVE = "resumenes_diarios";
// "listo:AAAA-MM-DD" cuando ya está guardado, o la hora del último intento.
const CLAVE_MARCA = "resumen_diario_marca";
const HORA = 8;
const DIAS_GUARDADOS = 30;
const MINUTOS_ENTRE_INTENTOS = 10;

/** Los guardados, del más nuevo al más viejo. */
export async function resumenesGuardados(): Promise<ResumenGuardado[]> {
  const { data, error } = await createAdminClient().from("app_settings").select("value").eq("key", CLAVE).maybeSingle();
  if (error) throw error;
  return Array.isArray(data?.value) ? (data.value as ResumenGuardado[]) : [];
}

/** Guarda el resumen de hoy si ya son las 8:00 y todavía no está. Devuelve si lo guardó. */
export async function guardarResumenDiario(): Promise<boolean> {
  const hoy = hoyCR();
  if (new Date(Date.now() - 6 * 3600e3).getUTCHours() < HORA) return false;
  const db = createAdminClient();
  const { data: marca, error: eMarca } = await db.from("app_settings").select("value").eq("key", CLAVE_MARCA).maybeSingle();
  if (eMarca) throw eMarca;
  if (!marca) {
    // Primera vez: se crea la marca y sigue el próximo mensaje.
    await db.from("app_settings").upsert({ key: CLAVE_MARCA, value: "2000-01-01T00:00:00Z" }, { onConflict: "key", ignoreDuplicates: true });
    return false;
  }
  const anterior = String(marca.value);
  if (anterior === `listo:${hoy}`) return false;
  if (Date.now() - new Date(anterior).getTime() < MINUTOS_ENTRE_INTENTOS * 60_000) return false;
  // Solo sigue quien logra cambiar el valor que leyó (si llegan dos mensajes a la vez, uno solo lo genera).
  const { data: ganada, error: eGanada } = await db
    .from("app_settings")
    .update({ value: new Date().toISOString() })
    .eq("key", CLAVE_MARCA)
    .eq("value", JSON.stringify(anterior))
    .select("key");
  if (eGanada) throw eGanada;
  if (!ganada?.length) return false;

  const texto = await resumenPendientes();
  const previos = (await resumenesGuardados()).filter((r) => r.dia !== hoy);
  const value = [{ dia: hoy, guardado: new Date().toISOString(), texto }, ...previos].slice(0, DIAS_GUARDADOS);
  const { error } = await db.from("app_settings").upsert({ key: CLAVE, value }, { onConflict: "key" });
  if (error) throw error; // se intenta de nuevo en 10 minutos
  await db.from("app_settings").update({ value: `listo:${hoy}` }).eq("key", CLAVE_MARCA);
  return true;
}
