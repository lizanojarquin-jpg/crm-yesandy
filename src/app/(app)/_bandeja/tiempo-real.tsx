"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/** Espera mínima entre dos refrescos: un mensaje del chat abierto y cualquier otro cambio. */
const ENTRE_CHAT = 1500;
const ENTRE_LISTA = 10_000;

/**
 * Escucha mensajes y conversaciones nuevas (Supabase Realtime, con RLS) y refresca la pantalla.
 *
 * Con la IA contestando cientos de mensajes por hora, refrescar con cada cambio tenía cada
 * celular recargando la bandeja cada 2 o 3 segundos (unas 4.600 recargas en media hora) y todo
 * se ponía lento. Ahora: un mensaje nuevo del chat abierto se ve enseguida; lo demás (la lista,
 * otros chats, asignaciones) se junta en un solo refresco cada 10 s. Los cambios de estado de
 * entrega (✓✓) ya no refrescan solos: se ven en el siguiente refresco.
 *
 * En el celular la señal se corta seguido: sin internet no se refresca (un refresco cortado a la
 * mitad tumbaba la pantalla del chat) y se pone al día apenas vuelve la conexión.
 */
export function TiempoReal({ abierta }: { abierta?: string }) {
  const router = useRouter();

  useEffect(() => {
    const sb = createClient();
    let t: ReturnType<typeof setTimeout> | undefined;
    let programado = Infinity; // cuándo sale el refresco ya programado
    let ultimo = 0;
    let pendiente = false;

    const refrescar = (espera: number, entre: number) => {
      if (!navigator.onLine) {
        pendiente = true;
        return;
      }
      const cuando = Math.max(Date.now() + espera, ultimo + entre);
      // Si ya hay uno programado antes (o casi a la vez), este cambio se junta con ese.
      if (cuando >= programado - 200) return;
      clearTimeout(t);
      programado = cuando;
      t = setTimeout(() => {
        programado = Infinity;
        if (navigator.onLine && document.visibilityState === "visible") {
          pendiente = false;
          ultimo = Date.now();
          router.refresh();
        } else pendiente = true;
      }, cuando - Date.now());
    };

    const canal = sb
      .channel("bandeja")
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => refrescar(600, ENTRE_LISTA))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (p) => {
        const delChat = abierta && (p.new as { conversation_id?: string }).conversation_id === abierta;
        if (delChat) refrescar(400, ENTRE_CHAT);
        else refrescar(600, ENTRE_LISTA);
      })
      .subscribe();
    // Al volver a la app (celular bloqueado, otra app) se pone al día, dando un momento a que
    // el celular recupere la internet (justo al volver suele fallar la primera conexión).
    const alVolver = () => document.visibilityState === "visible" && refrescar(1200, 0);
    const alConectar = () => pendiente && refrescar(800, 0);
    // Un mensaje propio acaba de salir: se muestra ya.
    const alEnviar = () => refrescar(0, 0);
    window.addEventListener("crm:refrescar", alEnviar);
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("online", alConectar);
    return () => {
      clearTimeout(t);
      window.removeEventListener("crm:refrescar", alEnviar);
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("online", alConectar);
      sb.removeChannel(canal);
    };
  }, [router, abierta]);

  return null;
}
