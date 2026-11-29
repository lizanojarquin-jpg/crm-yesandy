"use client";

import { useEffect, useState } from "react";

type App = "google" | "waze" | "apple" | "otra";
const CLAVE = "yesandy-app-mapas";
const NOMBRE: Record<App, string> = { google: "Google Maps", waze: "Waze", apple: "Mapas de Apple", otra: "otra app" };

function enlace(app: App, lat: number, lng: number, nombre: string) {
  const ll = `${lat},${lng}`;
  const q = encodeURIComponent(nombre);
  switch (app) {
    case "google":
      return `https://www.google.com/maps/search/?api=1&query=${ll}`;
    case "waze":
      return `https://waze.com/ul?ll=${ll}&navigate=yes`;
    case "apple":
      return `https://maps.apple.com/?ll=${ll}&q=${q}`;
    case "otra":
      // Android abre la lista de apps de mapas instaladas (Maps, Waze, Uber, Didi, etc.).
      return `geo:${ll}?q=${ll}(${q})`;
  }
}

function leerGuardada(): App | null {
  try {
    const v = localStorage.getItem(CLAVE);
    return v && v in NOMBRE ? (v as App) : null;
  } catch {
    return null;
  }
}

/** Elegir con qué app de mapas abrir la ubicación (y, si se quiere, recordarla en este celular). */
export function AbrirUbicacion({ lat, lng, nombre }: { lat: number; lng: number; nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  const [guardada, setGuardada] = useState<App | null>(null);
  const [recordar, setRecordar] = useState(false);
  const [sistema, setSistema] = useState<"ios" | "android" | "otro">("otro");
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    // El estado del navegador solo existe aquí (no en el servidor).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSistema(/iPhone|iPad|iPod/.test(ua) || (ua.includes("Mac") && navigator.maxTouchPoints > 1) ? "ios" : /Android/.test(ua) ? "android" : "otro");
    setGuardada(leerGuardada());
  }, []);

  const apps: App[] = sistema === "ios" ? ["google", "waze", "apple"] : sistema === "android" ? ["otra", "google", "waze"] : ["google", "waze", "apple"];

  function elegir(app: App) {
    if (recordar) {
      try {
        localStorage.setItem(CLAVE, app);
      } catch {
        // sin almacenamiento: se elige cada vez
      }
      setGuardada(app);
    }
    setAbierto(false);
    setRecordar(false);
  }

  function olvidar() {
    try {
      localStorage.removeItem(CLAVE);
    } catch {
      // nada que borrar
    }
    setGuardada(null);
    setAbierto(true);
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(`${lat},${lng}`);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // el navegador no dejó copiar
    }
  }

  const boton = "inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-accent px-2 text-[13px] font-medium text-accent-foreground";
  // "Otra app" (geo:) solo funciona en Android.
  const usable = guardada && (guardada !== "otra" || sistema === "android") ? guardada : null;

  return (
    <div className="mt-2">
      {usable && !abierto ? (
        <div className="flex items-center gap-2">
          <a href={enlace(usable, lat, lng, nombre)} target={usable === "otra" ? undefined : "_blank"} rel="noreferrer" className={boton}>
            Abrir en {NOMBRE[usable]}
          </a>
          <button type="button" onClick={olvidar} className="h-8 shrink-0 rounded-lg border border-border px-2 text-[12px] font-medium text-muted">
            Cambiar
          </button>
        </div>
      ) : !abierto ? (
        <button type="button" onClick={() => setAbierto(true)} aria-expanded={false} className={`${boton} w-full`}>
          Abrir con…
        </button>
      ) : (
        <div className="flex flex-col gap-1.5" role="group" aria-label="Abrir la ubicación con">
          {apps.map((app) => (
            <a
              key={app}
              href={enlace(app, lat, lng, nombre)}
              target={app === "otra" ? undefined : "_blank"}
              rel="noreferrer"
              onClick={() => elegir(app)}
              className="flex h-9 items-center rounded-lg border border-border px-3 text-[13px] font-medium hover:bg-surface"
            >
              {app === "otra" ? "Elegir entre mis apps instaladas" : NOMBRE[app]}
            </a>
          ))}
          <button
            type="button"
            onClick={copiar}
            className="flex h-9 items-center rounded-lg border border-border px-3 text-left text-[13px] font-medium hover:bg-surface"
          >
            {copiado ? "Coordenadas copiadas ✓" : "Copiar coordenadas (para pegarlas en otra app)"}
          </button>
          <label className="flex items-center gap-2 px-1 text-[12px] text-muted">
            <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} className="size-4 accent-current" />
            Recordar mi elección en este celular
          </label>
          <button type="button" onClick={() => setAbierto(false)} className="self-end text-[12px] text-muted underline">
            Cerrar
          </button>
        </div>
      )}
    </div>
  );
}
