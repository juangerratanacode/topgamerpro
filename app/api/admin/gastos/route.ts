import { NextRequest, NextResponse } from "next/server";
import { adminDb, dbError } from "@/lib/gastosServer";

export const dynamic = "force-dynamic";

// Lista gastos fijos (todas sus versiones) y registros manuales. Solo admin.
export async function GET(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const [fijos, registros] = await Promise.all([
    a.db.from("gastos_fijos").select("id, serie_id, nombre, monto_usd, fecha_inicio, activo").order("fecha_inicio"),
    a.db.from("gastos_registros").select("id, fecha, tipo, monto_usd, nota").order("fecha", { ascending: false }).order("creado", { ascending: false }),
  ]);
  if (fijos.error) return dbError(fijos.error);
  if (registros.error) return dbError(registros.error);
  return NextResponse.json(
    {
      fijos: (fijos.data ?? []).map((r) => ({
        id: r.id,
        serieId: r.serie_id,
        nombre: r.nombre,
        montoUsd: Number(r.monto_usd),
        fechaInicio: r.fecha_inicio,
        activo: r.activo,
      })),
      registros: (registros.data ?? []).map((r) => ({
        id: r.id,
        fecha: r.fecha,
        tipo: r.tipo,
        montoUsd: Number(r.monto_usd),
        nota: r.nota,
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
