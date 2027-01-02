import { NextRequest, NextResponse } from "next/server";
import { SALDOS_SQL_MSG, adminDb, bad, cleanText, dbError, isDay, isUuid } from "@/lib/gastosServer";

export const dynamic = "force-dynamic";

const positive = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < max;

// Bs pasados a Binance: { fecha, bsEnviados, usdRecibidos, nota }. No resta de la ganancia.
type Row = { fecha: string; bs_enviados: number; usd_recibidos: number; nota: string | null };

function build(b: Record<string, unknown> | null): { error: string } | { row: Row } {
  if (!b) return { error: "Datos inválidos" };
  if (!isDay(b.fecha)) return { error: "Fecha inválida" };
  if (!positive(b.bsEnviados, 1e12)) return { error: "Escribe los Bs enviados, mayor que 0" };
  if (!positive(b.usdRecibidos, 1e9)) return { error: "Escribe los dólares recibidos, mayor que 0" };
  return {
    row: {
      // validado arriba con isDay
      fecha: b.fecha as string,
      bs_enviados: Math.round(b.bsEnviados * 100) / 100,
      usd_recibidos: Math.round(b.usdRecibidos * 100) / 100,
      nota: cleanText(b.nota, 300),
    },
  };
}

export async function POST(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const v = build((await req.json().catch(() => null)) as Record<string, unknown> | null);
  if ("error" in v) return bad(v.error);
  const { data, error } = await a.db.from("binance_cambios").insert(v.row).select("id").single();
  if (error) return dbError(error, SALDOS_SQL_MSG);
  return NextResponse.json({ ok: true, id: data.id });
}

export async function PATCH(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || !isUuid(b.id)) return bad("Registro inválido");
  const v = build(b);
  if ("error" in v) return bad(v.error);
  const { error } = await a.db.from("binance_cambios").update(v.row).eq("id", b.id);
  if (error) return dbError(error, SALDOS_SQL_MSG);
  return NextResponse.json({ ok: true });
}

// DELETE ?id=…
export async function DELETE(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const id = req.nextUrl.searchParams.get("id");
  if (!isUuid(id)) return bad("Registro inválido");
  const { error } = await a.db.from("binance_cambios").delete().eq("id", id);
  if (error) return dbError(error, SALDOS_SQL_MSG);
  return NextResponse.json({ ok: true });
}
