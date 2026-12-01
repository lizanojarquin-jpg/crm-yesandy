import type { ConversacionDetalle } from "@/lib/inbox/queries";

type Publicacion = NonNullable<ConversacionDetalle["publicacion"]>;

/** Nombre, "este/esta" y "el/la" de cada tipo de publicación. */
const TIPO: Record<NonNullable<Publicacion["tipo"]>, [string, string, string]> = {
  image: ["foto", "esta", "la"],
  video: ["video", "este", "el"],
  carousel: ["álbum", "este", "el"],
  live: ["en vivo", "este", "el"],
  link: ["publicación", "esta", "la"],
};

function fecha(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("es-CR", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Costa_Rica" });
}

/**
 * La publicación donde comentó el cliente, arriba del chat: la portada y el inicio del texto.
 * Tocándola se abre completa, con el enlace al comentario en la red social.
 */
export function PublicacionDelComentario({ p, enlace, canal }: { p: Publicacion; enlace: string | null; canal: string }) {
  const cuando = fecha(p.fecha);
  const [tipo, este, el] = TIPO[p.tipo ?? "link"];
  return (
    <details className="group shrink-0 border-b border-border bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
        <span className="relative size-12 shrink-0 overflow-hidden rounded-md bg-background">
          {p.imagen ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL firmada y temporal de Supabase
            <img src={p.imagen} alt="" className="size-full object-cover" />
          ) : (
            <span className="flex size-full items-center justify-center text-lg" aria-hidden>
              {p.tipo === "live" ? "🔴" : p.tipo === "video" ? "🎬" : "📝"}
            </span>
          )}
          {p.tipo === "video" && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-sm text-white" aria-hidden>
              ▶
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-muted">
            Comentó en {este} {tipo}
            {cuando ? ` · ${cuando}` : ""}
          </span>
          <span className="block truncate text-sm group-open:hidden">{p.texto ?? (p.tipo === "live" ? "Transmisión en vivo (Instagram no guarda su imagen ni texto)" : `${tipo[0].toUpperCase()}${tipo.slice(1)} sin texto`)}</span>
          <span className="hidden text-sm text-accent group-open:block">Ocultar publicación</span>
        </span>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0 text-muted transition-transform group-open:rotate-180"
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <div className="flex max-h-[55vh] flex-col gap-2 overflow-y-auto px-4 pb-3">
        {p.imagen && (
          <a href={enlace ?? p.imagen} target="_blank" rel="noreferrer" className="relative self-start">
            {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada y temporal de Supabase */}
            <img src={p.imagen} alt={`Portada de ${el} ${tipo}`} loading="lazy" className="max-h-72 w-auto max-w-full rounded-lg" />
            {p.tipo === "video" && (
              <span className="absolute inset-0 flex items-center justify-center text-4xl text-white drop-shadow" aria-hidden>
                ▶
              </span>
            )}
          </a>
        )}
        {p.texto && <p className="text-sm break-words whitespace-pre-wrap">{p.texto}</p>}
        {enlace && (
          <a href={enlace} target="_blank" rel="noreferrer" className="text-sm font-medium text-accent underline-offset-2 hover:underline">
            {enlace.includes("comment_id=") ? `Ver el comentario en ${canal} ↗` : `Ver ${el} ${tipo} en ${canal} ↗`}
          </a>
        )}
      </div>
    </details>
  );
}
