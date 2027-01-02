import { NextRequest, NextResponse } from "next/server";
import { SALDOS_SQL_MSG, ZINLI_SQL_MSG, adminDb, bad, dbError } from "@/lib/gastosServer";

export const dynamic = "force-dynamic";


type SaldoRow = { id: string; cuenta: string; monto: number | string; estimado: number | string | null; creado: string };
const mapSaldo = (r: SaldoRow | undefined) =>
  r ? { id: r.id, monto: Number(r.monto), estimado: r.estimado != null ? Number(r.estimado) : null, creado: r.creado } : null;

const tablaFalta = (err: { code?: string; message: string } | null) =>
  !!err && (err.code === "42P01" || err.code === "PGRST205" || /could not find the table|does not exist/i.test(err.message));

// GET: saldo vigente de cada cuenta (el más reciente), los cambios de Bs a Binance y,
// si ya existen sus tablas, los pases a Zinli y los pagos con Zinli. Solo admin.
export async function GET(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const [binance, bs, cambios, zinli, pases, pagos] = await Promise.all([
    a.db.from("saldos").select("id, cuenta, monto, estimado, creado").eq("cuenta", "binance").order("creado", { ascending: false }).limit(1),
    a.db.from("saldos").select("id, cuenta, monto, estimado, creado").eq("cuenta", "bs").order("creado", { ascending: false }).limit(1),
    a.db
      .from("binance_cambios")
      // "*": funciona antes y después de correr scripts/cambios-detalle.sql.
      .select("*")
      .order("fecha", { ascending: false })
      .order("creado", { ascending: false }),
    a.db.from("saldos").select("id, cuenta, monto, estimado, creado").eq("cuenta", "zinli").order("creado", { ascending: false }).limit(1),
    a.db.from("zinli_pases").select("*").order("fecha", { ascending: false }).order("creado", { ascending: false }),
    a.db.from("zinli_pagos").select("*").order("fecha", { ascending: false }).order("creado", { ascending: false }),
  ]);
  for (const r of [binance, bs, cambios, zinli]) if (r.error) return dbError(r.error, SALDOS_SQL_MSG);
  // Sin scripts/zinli.sql todavía: lo demás funciona igual y Zinli queda vacío.
  const zinliMissing = tablaFalta(pases.error) || tablaFalta(pagos.error);
  for (const r of [pases, pagos]) if (r.error && !tablaFalta(r.error)) return dbError(r.error, ZINLI_SQL_MSG);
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
      zinli: mapSaldo(zinli.data?.[0] as SaldoRow | undefined),
      zinliMissing,
      zinliPases: (pases.data ?? []).map((r) => ({
        id: r.id,
        fecha: r.fecha,
        fechaHora: r.fecha_hora,
        usdEnviados: Number(r.usd_enviados),
        usdRecibidos: Number(r.usd_recibidos),
        comisionBinance: Number(r.comision_binance ?? 0),
        costoUsd: Number(r.costo_usd ?? 0),
        referencia: r.referencia ?? null,
        nota: r.nota ?? null,
        creado: r.creado,
      })),
      zinliPagos: (pagos.data ?? []).map((r) => ({
        id: r.id,
        fecha: r.fecha,
        fechaHora: r.fecha_hora,
        montoUsd: Number(r.monto_usd),
        nota: r.nota,
        creado: r.creado,
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

// POST: nuevo saldo real { cuenta: "binance" | "bs" | "zinli", monto, estimado? }.
// Pasa a ser el nuevo punto de partida; el anterior queda en el historial.
export async function POST(req: NextRequest) {
  const a = await adminDb(req);
  if ("error" in a) return a.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || (b.cuenta !== "binance" && b.cuenta !== "bs" && b.cuenta !== "zinli")) return bad("Cuenta inválida");
  const monto = b.monto;
  if (typeof monto !== "number" || !Number.isFinite(monto) || monto < 0 || monto >= 1e12) return bad("Escribe un saldo válido");
  const est = typeof b.estimado === "number" && Number.isFinite(b.estimado) ? Math.round(b.estimado * 100) / 100 : null;
  const { data, error } = await a.db
    .from("saldos")
    .insert({ cuenta: b.cuenta, monto: Math.round(monto * 100) / 100, estimado: est })
    .select("id")
    .single();
  if (error) {
    // 23514: la regla de cuentas todavía no acepta 'zinli' (falta scripts/zinli.sql).
    if (error.code === "23514" && b.cuenta === "zinli") return NextResponse.json({ error: ZINLI_SQL_MSG, missingTables: true }, { status: 503 });
    return dbError(error, SALDOS_SQL_MSG);
  }
  return NextResponse.json({ ok: true, id: data.id });
}
