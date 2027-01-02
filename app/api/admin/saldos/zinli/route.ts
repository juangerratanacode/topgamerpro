import { NextRequest, NextResponse } from "next/server";
import { ZINLI_SQL_MSG, adminDb, bad, cleanText, dbError, isDay, isUuid } from "@/lib/gastosServer";
import { calcPase } from "@/lib/saldos";

export const dynamic = "force-dynamic";

// Pases de Binance a Zinli (?tipo=pase) y pagos con Zinli (?tipo=pago). Solo admin.
// Tablas privadas zinli_pases y zinli_pagos (scripts/zinli.sql).

const positive = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < max;
const cents = (n: number) => Math.round(n * 100) / 100;

type Tipo = "pase" | "pago";
const TABLE: Record<Tipo, string> = { pase: "zinli_pases", pago: "zinli_pagos" };

function tipoOf(req: NextRequest): Tipo | null {
  const t = req.nextUrl.searchParams.get("tipo");
  return t === "pase" || t === "pago" ? t : null;
}

function when(b: Record<string, unknown>): { fecha: string; fecha_hora: string } | null {
  if (!isDay(b.fecha)) return null;
  const fh = typeof b.fechaHora === "string" ? new Date(b.fechaHora) : null;
  if (!fh || Number.isNaN(fh.getTime())) return null;
  return { fecha: b.fecha, fecha_hora: fh.toISOString() };
}

// Pase: { fecha, fechaHora, usdEnviados, usdRecibidos, comisionBinance?, referencia?, nota? }.
// El costo lo calcula el servidor.
// Pago: { fecha, fechaHora, montoUsd, nota }.
function build(tipo: Tipo, b: Record<string, unknown> | null): { error: string } | { row: Record<string, unknown> } {
  if (!b) return { error: "Datos inválidos" };
  const w = when(b);
  if (!w) return { error: "Fecha y hora inválidas" };
  if (tipo === "pago") {
    if (!positive(b.montoUsd, 1e9)) return { error: "Escribe los dólares pagados, mayor que 0" };
    const nota = cleanText(b.nota, 300);
    if (!nota) return { error: "Escribe qué pagaste (por ejemplo Vercel)" };
    return { row: { ...w, monto_usd: cents(b.montoUsd), nota } };
  }
  if (!positive(b.usdEnviados, 1e9)) return { error: "Escribe los dólares enviados desde Binance, mayor que 0" };
  if (!positive(b.usdRecibidos, 1e9)) return { error: "Escribe los dólares recibidos en Zinli, mayor que 0" };
  const com = b.comisionBinance == null || b.comisionBinance === "" ? 0 : b.comisionBinance;
  if (typeof com !== "number" || !Number.isFinite(com) || com < 0 || com >= 1e9) return { error: "La comisión de Binance debe ser 0 o más" };
  const env = cents(b.usdEnviados);
  const rec = cents(b.usdRecibidos);
  const c = cents(com);
  return {
    row: {
      ...w,
      usd_enviados: env,
      usd_recibidos: rec,
      comision_binance: c,
      costo_usd: calcPase(env, rec, c).costoUsd,
      referencia: cleanText(b.referencia, 120),
      nota: cleanText(b.nota, 300),
    },
  };
}

export async function POST(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const tipo = tipoOf(req);
  if (!tipo) return bad("Tipo inválido");
  const v = build(tipo, (await req.json().catch(() => null)) as Record<string, unknown> | null);
  if ("error" in v) return bad(v.error);
  const { data, error } = await a.db.from(TABLE[tipo]).insert(v.row).select("id").single();
  if (error) return dbError(error, ZINLI_SQL_MSG);
  return NextResponse.json({ ok: true, id: data.id });
}

export async function PATCH(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const tipo = tipoOf(req);
  if (!tipo) return bad("Tipo inválido");
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || !isUuid(b.id)) return bad("Registro inválido");
  const v = build(tipo, b);
  if ("error" in v) return bad(v.error);
  const { error } = await a.db.from(TABLE[tipo]).update(v.row).eq("id", b.id);
  if (error) return dbError(error, ZINLI_SQL_MSG);
  return NextResponse.json({ ok: true });
}

// DELETE ?tipo=…&id=…
export async function DELETE(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const tipo = tipoOf(req);
  if (!tipo) return bad("Tipo inválido");
  const id = req.nextUrl.searchParams.get("id");
  if (!isUuid(id)) return bad("Registro inválido");
  const { error } = await a.db.from(TABLE[tipo]).delete().eq("id", id);
  if (error) return dbError(error, ZINLI_SQL_MSG);
  return NextResponse.json({ ok: true });
}
