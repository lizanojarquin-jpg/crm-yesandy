import { NextResponse } from "next/server";
import { enviarMensaje } from "@/app/(app)/_bandeja/envio";

// Enviar texto desde el chat (ver envio.ts). La sesión y el permiso los revisa enviarMensaje.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Solo desde el propio CRM (en las acciones lo revisa Next; aquí se hace a mano).
  const origen = request.headers.get("origin");
  if (!origen || !URL.canParse(origen) || new URL(origen).host !== request.headers.get("host")) {
    return NextResponse.json({ ok: false, mensaje: "Solicitud no permitida." }, { status: 403 });
  }
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ ok: false, mensaje: "La conversación no existe." }, { status: 404 });
  return NextResponse.json(await enviarMensaje(id, await request.formData()));
}
