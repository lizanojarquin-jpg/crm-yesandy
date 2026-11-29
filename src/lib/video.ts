// Videos para enviar desde el chat: se mandan en MP4 y por debajo del límite del canal
// (WhatsApp 16 MB; Messenger e Instagram 25 MB). Si pesan más, se achican en el mismo celular.

const EXT_VIDEO = /\.(mp4|m4v|mov|3gp|webm|mkv)$/i;

export function esVideo(f: File) {
  return f.type.startsWith("video/") || EXT_VIDEO.test(f.name);
}

/** MP4 o MOV del iPhone: es el mismo tipo de archivo por dentro y WhatsApp lo acepta como MP4. */
function esMp4(f: File) {
  return /^video\/(mp4|quicktime|x-m4v)$/.test(f.type) || /\.(mp4|m4v|mov)$/i.test(f.name);
}

function comoMp4(f: Blob, nombre: string) {
  return new File([f], nombre.replace(/\.[^.]+$/, "") + ".mp4", { type: "video/mp4" });
}

/** Formato que el celular sabe grabar en MP4 (H.264), o null si no puede. */
function formatoMp4(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a", "video/mp4"]) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch {
      // sigue con el siguiente
    }
  }
  return null;
}

function cargar(url: string): Promise<HTMLVideoElement> {
  return new Promise((ok, mal) => {
    const v = document.createElement("video");
    v.preload = "auto";
    v.playsInline = true;
    v.src = url;
    const t = setTimeout(() => mal(new Error("El video tardó mucho en abrir")), 20_000);
    v.onloadeddata = () => {
      clearTimeout(t);
      if (v.duration !== Infinity) return ok(v);
      // Algunos videos no traen la duración: se va al final para que el navegador la calcule.
      const listo = () => {
        if (v.duration === Infinity) return;
        v.ondurationchange = null;
        v.onseeked = null;
        v.currentTime = 0;
        ok(v);
      };
      v.ondurationchange = listo;
      v.onseeked = listo;
      v.currentTime = 1e101;
      setTimeout(() => ok(v), 5000);
    };
    v.onerror = () => {
      clearTimeout(t);
      mal(new Error("El celular no pudo abrir el video"));
    };
  });
}

/** Miniatura (primer cuadro) y duración. Si no se puede, sin miniatura. */
export async function miniaturaVideo(f: File): Promise<{ mini: Blob | null; segundos: number }> {
  const url = URL.createObjectURL(f);
  try {
    const v = await cargar(url);
    const segundos = Number.isFinite(v.duration) ? v.duration : 0;
    await new Promise<void>((ok) => {
      v.onseeked = () => ok();
      v.currentTime = Math.min(0.1, segundos / 2 || 0);
      setTimeout(ok, 1500);
    });
    const lado = 200;
    const escala = Math.min(1, lado / Math.max(v.videoWidth || lado, v.videoHeight || lado));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((v.videoWidth || lado) * escala));
    c.height = Math.max(1, Math.round((v.videoHeight || lado) * escala));
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    const mini = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.7));
    v.removeAttribute("src");
    v.load();
    return { mini, segundos };
  } catch {
    return { mini: null, segundos: 0 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export class VideoError extends Error {
  /** El navegador pide un toque para reproducir (iPhone): se reintenta con un botón. */
  constructor(
    message: string,
    public necesitaToque = false,
  ) {
    super(message);
  }
}

/**
 * Deja el video listo para enviar: si ya es MP4 y cabe, tal cual; si pesa más (o es otro formato),
 * se vuelve a grabar más liviano en el celular. Tarda lo mismo que dura el video.
 */
export async function prepararVideo(f: File, limite: number, avance?: (p: number) => void): Promise<File> {
  if (esMp4(f) && f.size <= limite) return comoMp4(f, f.name);
  const formato = formatoMp4();
  if (!formato) {
    throw new VideoError(
      f.size > limite
        ? `El video pesa ${Math.round(f.size / 1048576)} MB y este canal acepta hasta ${Math.round(limite / 1048576)} MB. Este celular no puede achicarlo: envía uno más corto.`
        : "Este formato de video no se puede enviar. Prueba con un video grabado con la cámara del celular.",
    );
  }

  const url = URL.createObjectURL(f);
  const v = await cargar(url).catch((e) => {
    URL.revokeObjectURL(url);
    throw new VideoError(e instanceof Error ? e.message : "No se pudo abrir el video.");
  });
  // En el iPhone el video tiene que estar en la página para reproducirse.
  v.style.cssText = "position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(v);
  const limpiar = () => {
    v.pause();
    v.remove();
    URL.revokeObjectURL(url);
  };

  const segundos = v.duration;
  if (!Number.isFinite(segundos) || segundos <= 0) {
    limpiar();
    throw new VideoError("No se pudo leer la duración del video.");
  }
  // Bits disponibles con un margen; el audio va aparte.
  const audioBps = 96_000;
  const videoBps = Math.min(2_500_000, Math.floor((limite * 0.85 * 8) / segundos) - audioBps);
  if (videoBps < 250_000) {
    limpiar();
    const max = Math.floor((limite * 0.85 * 8) / (250_000 + audioBps) / 60);
    throw new VideoError(`El video es muy largo para este canal (hasta unos ${max} minutos). Recórtalo en la galería y vuelve a elegirlo.`);
  }
  // Menos resolución cuando hay pocos bits: se ve mejor que una imagen grande borrosa.
  const alto = videoBps > 1_500_000 ? 720 : videoBps > 700_000 ? 540 : 360;
  const escala = Math.min(1, alto / Math.min(v.videoWidth, v.videoHeight));
  const c = document.createElement("canvas");
  c.width = Math.round((v.videoWidth * escala) / 2) * 2;
  c.height = Math.round((v.videoHeight * escala) / 2) * 2;
  const ctx = c.getContext("2d")!;

  const pista = c.captureStream(30);
  let audio: AudioContext | null = null;
  try {
    audio = new AudioContext();
    const fuente = audio.createMediaElementSource(v);
    const destino = audio.createMediaStreamDestination();
    fuente.connect(destino); // solo a la grabación: no suena por el parlante
    for (const t of destino.stream.getAudioTracks()) pista.addTrack(t);
  } catch {
    // sin audio: se graba solo la imagen
  }

  const grabadora = new MediaRecorder(pista, { mimeType: formato, videoBitsPerSecond: videoBps, audioBitsPerSecond: audioBps });
  const partes: Blob[] = [];
  grabadora.ondataavailable = (e) => e.data.size && partes.push(e.data);
  const listo = new Promise<void>((ok) => (grabadora.onstop = () => ok()));

  try {
    v.currentTime = 0;
    // Sin un toque reciente, el navegador puede dejar el audio y el video en pausa (y no avisa).
    const conToque = (p: Promise<unknown>) =>
      Promise.race([p.then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), 2000))]).catch((e) => {
        throw new VideoError("Toca «Preparar video» para achicarlo.", (e as Error)?.name === "NotAllowedError");
      });
    if (audio && !(await conToque(audio.resume()))) throw new VideoError("Toca «Preparar video» para achicarlo.", true);
    if (!(await conToque(v.play()))) throw new VideoError("Toca «Preparar video» para achicarlo.", true);
    grabadora.start(1000);
    await new Promise<void>((ok, mal) => {
      const dibujar = () => {
        ctx.drawImage(v, 0, 0, c.width, c.height);
        avance?.(Math.min(0.99, v.currentTime / segundos));
        if (v.ended) return ok();
        if ("requestVideoFrameCallback" in v) v.requestVideoFrameCallback(dibujar);
        else requestAnimationFrame(dibujar);
      };
      v.onended = () => ok();
      v.onerror = () => mal(new VideoError("Se interrumpió el video mientras se preparaba."));
      dibujar();
    });
    grabadora.stop();
    await listo;
  } finally {
    if (grabadora.state !== "inactive") grabadora.stop();
    pista.getTracks().forEach((t) => t.stop());
    audio?.close().catch(() => null);
    limpiar();
  }

  const salida = new Blob(partes, { type: "video/mp4" });
  if (!salida.size) throw new VideoError("No se pudo preparar el video. Intenta de nuevo sin salir de esta pantalla.");
  if (salida.size > limite) {
    throw new VideoError(`Aun achicado, el video pesa ${Math.round(salida.size / 1048576)} MB. Recórtalo en la galería y vuelve a elegirlo.`);
  }
  avance?.(1);
  return comoMp4(salida, f.name);
}
