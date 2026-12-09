// Cambia el rol de una persona del equipo sin tocar su PIN.
// Roles: admin (todo), supervisor (supervisora de ventas: todo lo de ventas y el Resumen, sin entrenar la IA
// ni Configuración) y seller (vendedora).
// Uso: npx.cmd --yes tsx --conditions=react-server --env-file=.env.local scripts/cambiar-rol.mts "Ventas 4" supervisor
// La persona ve el cambio al volver a entrar (o en menos de 1 hora, cuando se renueva su sesión).
import { createAdminClient } from "../src/lib/supabase/admin";
import { correoInterno } from "../src/lib/usuarios";

const [nombre, rol] = process.argv.slice(2);
if (!nombre || !["admin", "supervisor", "seller"].includes(rol ?? "")) {
  console.error('Uso: scripts/cambiar-rol.mts "Ventas 4" supervisor|seller|admin');
  process.exit(1);
}

const db = createAdminClient();
const email = correoInterno(nombre);
const { data, error } = await db.auth.admin.listUsers({ perPage: 200 });
if (error) throw error;
const u = data.users.find((x) => x.email === email);
if (!u) throw new Error(`No existe el usuario ${nombre} (${email})`);

const { error: e } = await db.auth.admin.updateUserById(u.id, { app_metadata: { ...u.app_metadata, role: rol } });
if (e) throw e;
const { data: perfil } = await db.from("profiles").select("display_name, role").eq("id", u.id).single();
console.log(`✓ ${nombre}: ${u.app_metadata?.role ?? "sin rol"} → ${rol} (perfil: ${perfil?.role})`);
