import { getUsuarioActual } from "@/lib/auth";
import { cerrarSesion } from "@/app/actions";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { nombreConfirmado } from "@/lib/nombre-cliente";
import { NavLinks } from "./nav-links";
import { BarraLateral, VistaProvider } from "./vista";
import { COOKIE_VISTA, leerVista } from "@/lib/vista";
import { textoRol } from "@/lib/usuarios";
import { FranjaAvisos } from "./avisos/gestor";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const usuario = await getUsuarioActual();
  // Ventas confirma al entrar con qué nombre se presenta a los clientes.
  if (usuario.rol !== "admin" && !(await nombreConfirmado(usuario.id))) redirect("/bienvenida");

  const vista = leerVista((await cookies()).get(COOKIE_VISTA)?.value);

  return (
    <VistaProvider inicial={vista}>
    {/* En computadora todo cabe en la pantalla: cada panel tiene su propia barra para bajar. */}
    <div className="flex min-h-dvh flex-col md:h-dvh md:flex-row">
      {/* Barra lateral en escritorio */}
      <BarraLateral
        rol={usuario.rol}
        pie={<UsuarioPie nombre={usuario.nombre} rol={usuario.rol} />}
        pieCompacto={<UsuarioPieCompacto nombre={usuario.nombre} />}
      />

      {/* Encabezado en celular */}
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-surface/95 px-4 py-3 backdrop-blur md:hidden">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Yesandy</p>
        <div className="flex items-center gap-3">
          <Link href="/avisos" prefetch={false} aria-label="Avisos" className="text-muted">
            <IconoCampana />
          </Link>
          <form action={cerrarSesion}>
            <button className="text-sm text-muted" aria-label="Cerrar sesión">
              {usuario.nombre} · Salir
            </button>
          </form>
        </div>
      </header>

      <main className="flex-1 pb-20 md:grid md:min-h-0 md:min-w-0 md:grid-rows-[auto_minmax(0,1fr)] md:pb-0">
        <div>
          <FranjaAvisos />
        </div>
        <div className="md:min-h-0 md:overflow-y-auto">{children}</div>
      </main>

      {/* Menú inferior en celular */}
      <nav className="fixed inset-x-0 bottom-0 z-10 flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
        <NavLinks rol={usuario.rol} variante="inferior" />
      </nav>
    </div>
    </VistaProvider>
  );
}

function UsuarioPie({ nombre, rol }: { nombre: string; rol: string }) {
  return (
    <div className="border-t border-border px-5 py-4">
      <p className="text-sm font-medium">{nombre}</p>
      <p className="text-xs text-muted">{textoRol(rol)}</p>
      <Link href="/bienvenida" prefetch={false} className="mt-3 block text-sm text-muted hover:text-foreground">
        Mi nombre para clientes
      </Link>
      <Link href="/avisos" prefetch={false} className="mt-2 flex items-center gap-2 text-sm text-muted hover:text-foreground">
        <IconoCampana /> Avisos
      </Link>
      <form action={cerrarSesion} className="mt-2">
        <button className="text-sm text-muted hover:text-foreground">Cerrar sesión</button>
      </form>
    </div>
  );
}

function UsuarioPieCompacto({ nombre }: { nombre: string }) {
  return (
    <div className="flex flex-col items-center gap-1 border-t border-border py-3">
      <span title={nombre} className="mb-1 flex size-9 items-center justify-center rounded-full bg-accent/15 text-sm font-semibold text-accent">
        {nombre.trim().charAt(0).toUpperCase() || "?"}
      </span>
      <Link href="/avisos" prefetch={false} aria-label="Avisos" title="Avisos" className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-background hover:text-foreground">
        <IconoCampana />
      </Link>
      <form action={cerrarSesion}>
        <button aria-label="Cerrar sesión" title="Cerrar sesión" className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-background hover:text-foreground">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <path d="m16 17 5-5-5-5" />
            <path d="M21 12H9" />
          </svg>
        </button>
      </form>
    </div>
  );
}

function IconoCampana() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
    </svg>
  );
}
