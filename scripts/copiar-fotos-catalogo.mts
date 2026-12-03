// Copia al bucket "catalogo" las fotos de los productos activos que todavía no están copiadas.
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/copiar-fotos-catalogo.mts
import { createAdminClient } from "../src/lib/supabase/admin";
import { copiarFotoCatalogo } from "../src/lib/ia/foto-catalogo";

const db = createAdminClient();
const { data, error } = await db.from("catalog_items").select("image_url").eq("active", true).not("image_url", "is", null);
if (error) throw error;
const urls = [...new Set((data ?? []).map((p) => p.image_url!))];
let ok = 0;
const fallas: string[] = [];
for (let i = 0; i < urls.length; i += 6) {
  const lote = urls.slice(i, i + 6);
  const r = await Promise.all(lote.map((u) => copiarFotoCatalogo(u)));
  r.forEach((x, j) => (x ? ok++ : fallas.push(lote[j])));
}
console.log(`Fotos: ${urls.length} · copiadas o ya estaban: ${ok} · no se pudieron: ${fallas.length}`);
for (const f of fallas.slice(0, 10)) console.log("  no:", f);
