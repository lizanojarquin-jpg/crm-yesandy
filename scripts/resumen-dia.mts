// Resumen del día del CRM (asesora IA, ventas, seguimiento). Solo lee, no cambia nada.
// También se ve en el CRM, en la pantalla Resumen.
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/resumen-dia.mts [AAAA-MM-DD]
// Sin fecha: hoy en hora de Costa Rica.
import { hoyCR, resumenDia } from "../src/lib/resumen/dia";

console.log(await resumenDia(process.argv[2] ?? hoyCR(), { conCosto: true }));
