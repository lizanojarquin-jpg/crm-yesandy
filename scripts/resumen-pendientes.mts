// Resumen de pendientes listo para copiar y enviar por WhatsApp. Solo lee: no cambia ni envía nada.
// También se ve en el CRM, en la pantalla Resumen.
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/resumen-pendientes.mts
import { resumenPendientes } from "../src/lib/resumen/pendientes";

console.log(await resumenPendientes());
