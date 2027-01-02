import { NextRequest, NextResponse } from "next/server";
import { SALDOS_SQL_MSG, adminDb, bad, cleanText, dbError, isDay, isUuid } from "@/lib/gastosServer";
import { calcCambio } from "@/lib/saldos";

export const dynamic = "force-dynamic";

const positive = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v < max;
const cents = (n: number) => Math.round(n * 100) / 100;

const DETALLE_SQL_MSG = "Faltan las columnas nuevas de los cambios: corre scripts/cambios-detalle.sql en Supabase.";
// PostgREST responde PGRST204 ("Could not find the 'x' column") o Postgres 42703 si falta una columna.
const missingColumns = (err: { code?: string; message: string }) =>
  err.code === "PGRST204" || err.code === "42703" || /column .* (does not exist|schema cache)|could not find the .* column/i.test(err.message);

type Row = {
  fecha: string;
  fecha_hora: string;
  bs_enviados: number;
  comision_bs: number;
  usd_recibidos: number;
  tasa_panel: number;
  referencia: string | null;
  valor_panel_usd: number;
  comision_usd: number;
  costo_cambio_usd: number;
  nota: string | null;
};

// Cuerpo: { fecha (día local), fechaHora (ISO), bsEnviados, comisionBs, usdRecibidos, tasaPanel, referencia, nota }.
// Valor a la tasa del panel, comisión en $ y costo del cambio los calcula el servidor.
function build(b: Record<string, unknown> | null): { error: string } | { row: Row } {
  if (!b) return { error: "Datos inválidos" };
  if (!isDay(b.fecha)) return { error: "Fecha inválida" };
  const fh = typeof b.fechaHora === "string" ? new Date(b.fechaHora) : null;
  if (!fh || Number.isNaN(fh.getTime())) return { error: "Fecha y hora inválidas" };
  if (!positive(b.bsEnviados, 1e12)) return { error: "Escribe los Bs que salieron del banco, mayor que 0" };
  const comisionBs = b.comisionBs == null || b.comisionBs === "" ? 0 : b.comisionBs;
  if (typeof comisionBs !== "number" || !Number.isFinite(comisionBs) || comisionBs < 0 || comisionBs >= 1e12)
    return { error: "La comisión del banco debe ser 0 o más" };
  if (!positive(b.usdRecibidos, 1e9)) return { error: "Escribe los dólares recibidos, mayor que 0" };
  if (!positive(b.tasaPanel, 1e9)) return { error: "Escribe la tasa del panel (Bs por $)" };
  const bs = cents(b.bsEnviados);
  const com = cents(comisionBs);
  const usd = cents(b.usdRecibidos);
  const c = calcCambio(bs, com, usd, b.tasaPanel);
  return {
    row: {
      fecha: b.fecha as string,
      fecha_hora: fh.toISOString(),
      bs_enviados: bs,
      comision_bs: com,
      usd_recibidos: usd,
      tasa_panel: b.tasaPanel,
      referencia: cleanText(b.referencia, 120),
      valor_panel_usd: c.valorPanelUsd,
      comision_usd: c.comisionUsd,
      costo_cambio_usd: c.costoCambioUsd,
      nota: cleanText(b.nota, 300),
    },
  };
}

function writeError(err: { code?: string; message: string }) {
  if (missingColumns(err)) return NextResponse.json({ error: DETALLE_SQL_MSG, missingColumns: true }, { status: 503 });
  return dbError(err, SALDOS_SQL_MSG);
}

export async function POST(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const v = build((await req.json().catch(() => null)) as Record<string, unknown> | null);
  if ("error" in v) return bad(v.error);
  const { data, error } = await a.db.from("binance_cambios").insert(v.row).select("id").single();
  if (error) return writeError(error);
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
  if (error) return writeError(error);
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
