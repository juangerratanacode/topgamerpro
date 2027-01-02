// Ayudas de servidor para las rutas /api/admin/gastos*. Solo servidor:
// usa la service role. Las tablas gastos_fijos y gastos_registros son
// privadas (RLS sin políticas), ver scripts/gastos.sql.
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "./supabaseAdmin";
import { requireAdmin } from "./adminAuth";

export const GASTO_TIPOS = ["binance_deposito", "binance_comision", "otro_gasto"] as const;

// Devuelve el cliente de servidor si quien llama es admin; si no, la respuesta de error.
export async function adminDb(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return { error: NextResponse.json({ error: "No autorizado" }, { status: auth.status }) } as const;
  if (!supabaseAdmin) return { error: NextResponse.json({ error: "Supabase no configurado" }, { status: 500 }) } as const;
  return { db: supabaseAdmin } as const;
}

// Error de Supabase → respuesta. Si la tabla no existe todavía, avisa que
// falta correr scripts/gastos.sql.
export function dbError(
  err: { code?: string; message: string },
  missingMsg = "Faltan las tablas de gastos: corre scripts/gastos.sql en Supabase."
) {
  if (err.code === "42P01" || err.code === "PGRST205" || /could not find the table|does not exist/i.test(err.message)) {
    return NextResponse.json(
      { error: missingMsg, missingTables: true },
      { status: 503 }
    );
  }
  return NextResponse.json({ error: err.message }, { status: 500 });
}

export function bad(msg: string) {
  return NextResponse.json({ error: msg }, { status: 400 });
}

export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function isAmount(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1_000_000;
}

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
}

export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t.length ? t : null;
}

// Aviso cuando faltan las tablas de saldos (scripts/saldos.sql).
export const SALDOS_SQL_MSG = "Faltan las tablas de saldos: corre scripts/saldos.sql en Supabase.";

// Aviso cuando faltan las tablas de Zinli (scripts/zinli.sql).
export const ZINLI_SQL_MSG = "Faltan las tablas de Zinli: corre scripts/zinli.sql en Supabase.";
