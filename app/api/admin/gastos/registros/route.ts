import { NextRequest, NextResponse } from "next/server";
import { GASTO_TIPOS, adminDb, bad, cleanText, dbError, isAmount, isDay, isUuid } from "@/lib/gastosServer";

export const dynamic = "force-dynamic";

// Solo los tipos de Binance se pueden anotar en bolívares.
const BS_TIPOS = ["binance_comision", "binance_deposito"];

const isPositive = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < max;

// Columnas opcionales de scripts/gastos-moneda.sql: si aún no existen,
// PostgREST responde PGRST204 ("Could not find the 'moneda' column") o Postgres 42703.
function missingMonedaColumns(err: { code?: string; message: string }) {
  return err.code === "PGRST204" || err.code === "42703" || /(moneda|monto_original|tasa).*(column|schema cache)|column.*(moneda|monto_original|tasa)/i.test(err.message);
}

type Row = { fecha: string; tipo: string; monto_usd: number; nota: string | null };
type MonedaCols = { moneda: "USD" | "VES"; monto_original: number | null; tasa: number | null };

// Valida el cuerpo y arma la fila. El monto en USD siempre lo calcula el servidor:
// en Bs es montoOriginal ÷ tasa, redondeado a centavos.
function build(b: Record<string, unknown> | null): { error: string } | { row: Row; cols: MonedaCols } {
  if (!b) return { error: "Datos inválidos" };
  if (!isDay(b.fecha)) return { error: "Fecha inválida" };
  if (typeof b.tipo !== "string" || !(GASTO_TIPOS as readonly string[]).includes(b.tipo)) return { error: "Tipo inválido" };
  const nota = cleanText(b.nota, 300);
  if (b.moneda === "VES") {
    if (!BS_TIPOS.includes(b.tipo)) return { error: "Solo las comisiones y el dinero metido en Binance se pueden anotar en bolívares" };
    if (!isPositive(b.montoOriginal, 1e12)) return { error: "Escribe el monto en bolívares, mayor que 0" };
    if (!isPositive(b.tasa, 1e9)) return { error: "Escribe una tasa válida (Bs por $)" };
    const bs = Math.round(b.montoOriginal * 100) / 100;
    const usd = Math.round((bs / b.tasa) * 100) / 100;
    if (usd <= 0) return { error: "Con esa tasa el monto da menos de $0.01" };
    if (!isAmount(usd)) return { error: "Monto demasiado grande" };
    return { row: { fecha: b.fecha, tipo: b.tipo, monto_usd: usd, nota }, cols: { moneda: "VES", monto_original: bs, tasa: b.tasa } };
  }
  if (!isAmount(b.montoUsd) || b.montoUsd === 0) return { error: "Escribe un monto mayor que 0" };
  return { row: { fecha: b.fecha, tipo: b.tipo, monto_usd: b.montoUsd, nota }, cols: { moneda: "USD", monto_original: null, tasa: null } };
}

const SQL_MSG = "Para anotar en bolívares falta correr scripts/gastos-moneda.sql en Supabase. En dólares sí se puede.";

// POST: registro nuevo { fecha, tipo, nota, moneda?: "USD"|"VES", montoUsd | (montoOriginal, tasa) }
export async function POST(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const v = build((await req.json().catch(() => null)) as Record<string, unknown> | null);
  if ("error" in v) return bad(v.error);
  let res = await a.db.from("gastos_registros").insert({ ...v.row, ...v.cols }).select("id").single();
  if (res.error && missingMonedaColumns(res.error)) {
    if (v.cols.moneda === "VES") return NextResponse.json({ error: SQL_MSG, missingMoneda: true }, { status: 503 });
    res = await a.db.from("gastos_registros").insert(v.row).select("id").single();
  }
  if (res.error) return dbError(res.error);
  return NextResponse.json({ ok: true, id: res.data.id });
}

// PATCH: editar { id, ...mismo cuerpo que POST }
export async function PATCH(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || !isUuid(b.id)) return bad("Registro inválido");
  const v = build(b);
  if ("error" in v) return bad(v.error);
  let res = await a.db.from("gastos_registros").update({ ...v.row, ...v.cols }).eq("id", b.id);
  if (res.error && missingMonedaColumns(res.error)) {
    if (v.cols.moneda === "VES") return NextResponse.json({ error: SQL_MSG, missingMoneda: true }, { status: 503 });
    res = await a.db.from("gastos_registros").update(v.row).eq("id", b.id);
  }
  if (res.error) return dbError(res.error);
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
