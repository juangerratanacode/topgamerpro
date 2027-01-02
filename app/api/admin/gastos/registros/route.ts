import { NextRequest, NextResponse } from "next/server";
import { GASTO_TIPOS, adminDb, bad, cleanText, dbError, isAmount, isDay, isUuid } from "@/lib/gastosServer";

export const dynamic = "force-dynamic";

function validate(b: Record<string, unknown> | null) {
  if (!b) return "Datos inválidos";
  if (!isDay(b.fecha)) return "Fecha inválida";
  if (typeof b.tipo !== "string" || !(GASTO_TIPOS as readonly string[]).includes(b.tipo)) return "Tipo inválido";
  if (!isAmount(b.montoUsd) || b.montoUsd === 0) return "Escribe un monto mayor que 0";
  return null;
}

// POST: registro nuevo { fecha, tipo, montoUsd, nota }
export async function POST(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const err = validate(b);
  if (err) return bad(err);
  const { data, error } = await a.db
    .from("gastos_registros")
    .insert({ fecha: b!.fecha, tipo: b!.tipo, monto_usd: b!.montoUsd, nota: cleanText(b!.nota, 300) })
    .select("id")
    .single();
  if (error) return dbError(error);
  return NextResponse.json({ ok: true, id: data.id });
}

// PATCH: editar { id, fecha, tipo, montoUsd, nota }
export async function PATCH(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || !isUuid(b.id)) return bad("Registro inválido");
  const err = validate(b);
  if (err) return bad(err);
  const { error } = await a.db
    .from("gastos_registros")
    .update({ fecha: b.fecha, tipo: b.tipo, monto_usd: b.montoUsd, nota: cleanText(b.nota, 300) })
    .eq("id", b.id);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}

// DELETE ?id=…
export async function DELETE(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const id = req.nextUrl.searchParams.get("id");
  if (!isUuid(id)) return bad("Registro inválido");
  const { error } = await a.db.from("gastos_registros").delete().eq("id", id);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}
