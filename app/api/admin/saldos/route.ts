import { NextRequest, NextResponse } from "next/server";
import { SALDOS_SQL_MSG, adminDb, bad, dbError } from "@/lib/gastosServer";

export const dynamic = "force-dynamic";


type SaldoRow = { id: string; cuenta: string; monto: number | string; estimado: number | string | null; creado: string };
const mapSaldo = (r: SaldoRow | undefined) =>
  r ? { id: r.id, monto: Number(r.monto), estimado: r.estimado != null ? Number(r.estimado) : null, creado: r.creado } : null;

// GET: saldo vigente de cada cuenta (el más reciente) y los cambios de Bs a Binance. Solo admin.
export async function GET(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const [binance, bs, cambios] = await Promise.all([
    a.db.from("saldos").select("id, cuenta, monto, estimado, creado").eq("cuenta", "binance").order("creado", { ascending: false }).limit(1),
    a.db.from("saldos").select("id, cuenta, monto, estimado, creado").eq("cuenta", "bs").order("creado", { ascending: false }).limit(1),
    a.db
      .from("binance_cambios")
      // "*": funciona antes y después de correr scripts/cambios-detalle.sql.
      .select("*")
      .order("fecha", { ascending: false })
      .order("creado", { ascending: false }),
  ]);
  for (const r of [binance, bs, cambios]) if (r.error) return dbError(r.error, SALDOS_SQL_MSG);
  return NextResponse.json(
    {
      binance: mapSaldo(binance.data?.[0] as SaldoRow | undefined),
      bs: mapSaldo(bs.data?.[0] as SaldoRow | undefined),
      cambios: (cambios.data ?? []).map((r) => ({
        id: r.id,
        fecha: r.fecha,
        bsEnviados: Number(r.bs_enviados),
        usdRecibidos: Number(r.usd_recibidos),
        fechaHora: r.fecha_hora ?? null,
        comisionBs: r.comision_bs != null ? Number(r.comision_bs) : 0,
        tasaPanel: r.tasa_panel != null ? Number(r.tasa_panel) : null,
        referencia: r.referencia ?? null,
        valorPanelUsd: r.valor_panel_usd != null ? Number(r.valor_panel_usd) : null,
        comisionUsd: r.comision_usd != null ? Number(r.comision_usd) : null,
        costoCambioUsd: r.costo_cambio_usd != null ? Number(r.costo_cambio_usd) : null,
        nota: r.nota,
        creado: r.creado,
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

// POST: nuevo saldo real { cuenta: "binance" | "bs", monto, estimado? }.
// Pasa a ser el nuevo punto de partida; el anterior queda en el historial.
export async function POST(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || (b.cuenta !== "binance" && b.cuenta !== "bs")) return bad("Cuenta inválida");
  const monto = b.monto;
  if (typeof monto !== "number" || !Number.isFinite(monto) || monto < 0 || monto >= 1e12) return bad("Escribe un saldo válido");
  const est = typeof b.estimado === "number" && Number.isFinite(b.estimado) ? Math.round(b.estimado * 100) / 100 : null;
  const { data, error } = await a.db
    .from("saldos")
    .insert({ cuenta: b.cuenta, monto: Math.round(monto * 100) / 100, estimado: est })
    .select("id")
    .single();
  if (error) return dbError(error, SALDOS_SQL_MSG);
  return NextResponse.json({ ok: true, id: data.id });
}
