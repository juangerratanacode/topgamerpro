import { NextResponse } from "next/server";
import { getMaintenance } from "@/lib/maintenance.server";

export const dynamic = "force-dynamic";

// Público: la pantalla de mantenimiento lo consulta para mostrar el mensaje
// y para saber cuándo volvió el sitio.
export async function GET() {
  const m = await getMaintenance();
  return NextResponse.json(m, { headers: { "Cache-Control": "no-store" } });
}
