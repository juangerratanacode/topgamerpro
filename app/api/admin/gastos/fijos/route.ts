import { NextRequest, NextResponse } from "next/server";
import { adminDb, bad, cleanText, dbError, isAmount, isDay, isUuid } from "@/lib/gastosServer";

export const dynamic = "force-dynamic";

// POST: gasto fijo nuevo { nombre, montoUsd, fechaInicio }
//   o versión nueva de uno existente { serieId, montoUsd, fechaInicio, activo }
//   (cambiar el monto hacia adelante, pausar o reanudar). Nunca cambia
//   versiones anteriores, así los meses pasados quedan igual.
export async function POST(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return bad("Datos inválidos");
  if (!isAmount(b.montoUsd)) return bad("Monto inválido");
  if (!isDay(b.fechaInicio)) return bad("Fecha inválida");
  const activo = b.activo !== false;

  if (b.serieId !== undefined) {
    if (!isUuid(b.serieId)) return bad("Gasto inválido");
    const { data: prev, error } = await a.db.from("gastos_fijos").select("nombre").eq("serie_id", b.serieId).limit(1);
    if (error) return dbError(error);
    if (!prev?.length) return bad("Ese gasto no existe");
    // misma fecha de inicio → se reemplaza esa versión (corrige un error del mismo día)
    const { error: delErr } = await a.db.from("gastos_fijos").delete().eq("serie_id", b.serieId).eq("fecha_inicio", b.fechaInicio);
    if (delErr) return dbError(delErr);
    const { error: insErr } = await a.db
      .from("gastos_fijos")
      .insert({ serie_id: b.serieId, nombre: prev[0].nombre, monto_usd: b.montoUsd, fecha_inicio: b.fechaInicio, activo });
    if (insErr) return dbError(insErr);
    return NextResponse.json({ ok: true });
  }

  const nombre = cleanText(b.nombre, 80);
  if (!nombre) return bad("Escribe un nombre");
  const { error } = await a.db.from("gastos_fijos").insert({ nombre, monto_usd: b.montoUsd, fecha_inicio: b.fechaInicio, activo });
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}

// PATCH: renombrar { serieId, nombre } (cambia el nombre en todas sus versiones).
export async function PATCH(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || !isUuid(b.serieId)) return bad("Gasto inválido");
  const nombre = cleanText(b.nombre, 80);
  if (!nombre) return bad("Escribe un nombre");
  const { error } = await a.db.from("gastos_fijos").update({ nombre }).eq("serie_id", b.serieId);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}

// DELETE ?versionId=…  borra una versión (para corregir un cambio mal cargado)
// DELETE ?serieId=…    borra el gasto completo con todo su historial
export async function DELETE(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const versionId = req.nextUrl.searchParams.get("versionId");
  const serieId = req.nextUrl.searchParams.get("serieId");
  if (versionId && isUuid(versionId)) {
    const { error } = await a.db.from("gastos_fijos").delete().eq("id", versionId);
    if (error) return dbError(error);
    return NextResponse.json({ ok: true });
  }
  if (serieId && isUuid(serieId)) {
    const { error } = await a.db.from("gastos_fijos").delete().eq("serie_id", serieId);
    if (error) return dbError(error);
    return NextResponse.json({ ok: true });
  }
  return bad("Falta qué borrar");
}
