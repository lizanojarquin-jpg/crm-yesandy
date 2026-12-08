// «Seguimiento importante»: revisa de una vez los chats que la IA no ha revisado.
//   npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/revisar-seguimientos.mts
//     → prueba con 25 chats, no guarda nada
//   … scripts/revisar-seguimientos.mts --guardar --max=1000 --tope=0.80
//     → guarda; se detiene al llegar al tope en USD
//   … scripts/revisar-seguimientos.mts --ids=uuid,uuid   → solo esos chats
import { porRevisar, revisarSeguimiento } from "../src/lib/ia/seguimiento";

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1];
const guardar = process.argv.includes("--guardar");
const ids = arg("ids")?.split(",") ?? (await porRevisar(Number(arg("max") ?? 25)));
const tope = Number(arg("tope") ?? 0.1);
const cuenta: Record<string, number> = {};
let costo = 0;
console.log(`${ids.length} chats por revisar${guardar ? "" : " (solo prueba)"}`);
for (let i = 0; i < ids.length && costo < tope; i += 8) {
  const r = await Promise.allSettled(ids.slice(i, i + 8).map((id) => revisarSeguimiento(id, { soloProbar: !guardar })));
  r.forEach((x, j) => {
    const tipo = x.status === "fulfilled" ? x.value.tipo : "error";
    cuenta[tipo] = (cuenta[tipo] ?? 0) + 1;
    if (x.status === "fulfilled") costo += x.value.costo;
    if (x.status === "rejected") console.log("error", ids[i + j], String(x.reason?.message ?? x.reason).slice(0, 200));
    else if (!guardar) console.log(ids[i + j].slice(0, 8), tipo, x.value.motivo);
  });
  if (r.every((x) => x.status === "rejected")) break;
}
console.log(cuenta, `costo ${costo.toFixed(4)} USD`);
