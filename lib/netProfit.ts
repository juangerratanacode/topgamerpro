// Ganancia neta por semana y por mes. Cálculo puro (sin red), lo usan la
// pestaña Gastos y el Resumen.
//
// ganancia neta = ventas confirmadas − costo de los paquetes
//                 − gastos fijos del período − comisiones Binance − otros gastos
//
// Fechas: todo se mide con la fecha LOCAL del dispositivo (igual que "hoy"
// en Pedidos). Semana = lunes a domingo.

import type { StoredOrder } from "./ordersStore";
import { lineRevenues, salesPct } from "./profit";

export type GastoTipo = "binance_deposito" | "binance_comision" | "otro_gasto";

export const GASTO_TIPO_LABEL: Record<GastoTipo, string> = {
  binance_deposito: "Binance: dinero metido",
  binance_comision: "Binance: comisión",
  otro_gasto: "Otro gasto",
};

// Una versión de un gasto fijo: desde fechaInicio cuesta montoUsd al mes
// (o está pausado si activo = false). Versiones de un mismo gasto comparten serieId.
export interface GastoFijoVersion {
  id: string;
  serieId: string;
  nombre: string;
  montoUsd: number;
  fechaInicio: string; // YYYY-MM-DD
  activo: boolean;
}

export interface GastoRegistro {
  id: string;
  fecha: string; // YYYY-MM-DD
  tipo: GastoTipo;
  montoUsd: number;
  nota: string | null;
}

export interface Period {
  kind: "day" | "week" | "month";
  start: Date; // 00:00 local del primer día
  end: Date; // 00:00 local del día siguiente al último (exclusivo)
  label: string;
}

// ---------- fechas locales ----------

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function parseDayKey(k: string): Date {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

function daysInMonth(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

const WEEKDAY_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MONTH_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const WEEKDAY_NAMES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

// "Hoy", "Ayer", "Anteayer" y después "Lun 29 dic" (fecha local del dispositivo).
export function dayLabel(d: Date): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = Math.round((today.getTime() - day.getTime()) / 86400000);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Ayer";
  if (diff === 2) return "Anteayer";
  const base = `${WEEKDAY_SHORT[day.getDay()]} ${day.getDate()} ${MONTH_SHORT[day.getMonth()]}`;
  // el año solo si el día es de hace más de ~6 meses (en la última semana sobra)
  return Math.abs(diff) < 180 ? base : `${base} ${day.getFullYear()}`;
}

// Los últimos n días (hoy primero) como { key: "YYYY-MM-DD", label }.
export function recentDays(n = 7): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  for (let i = 0; i < n; i++) {
    out.push({ key: dayKey(d), label: dayLabel(d) });
    d.setDate(d.getDate() - 1);
  }
  return out;
}

export function dayPeriod(ref: Date): Period {
  const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  return { kind: "day", start, end: addDays(start, 1), label: dayLabel(start) };
}

export function weekPeriod(ref: Date): Period {
  const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const dow = (start.getDay() + 6) % 7; // lunes = 0 … domingo = 6
  start.setDate(start.getDate() - dow);
  const end = addDays(start, 7);
  const last = addDays(start, 6);
  const fmt = (x: Date) => x.toLocaleDateString("es-VE", { day: "numeric", month: "short" });
  return { kind: "week", start, end, label: `${fmt(start)} – ${fmt(last)} ${last.getFullYear()}` };
}

export function monthPeriod(ref: Date): Period {
  const start = new Date(ref.getFullYear(), ref.getMonth(), 1);
  const end = new Date(ref.getFullYear(), ref.getMonth() + 1, 1);
  const label = start.toLocaleDateString("es-VE", { month: "long", year: "numeric" });
  return { kind: "month", start, end, label: label.charAt(0).toUpperCase() + label.slice(1) };
}

export function shiftPeriod(p: Period, n: number): Period {
  if (p.kind === "day") return dayPeriod(addDays(p.start, n));
  if (p.kind === "week") return weekPeriod(addDays(p.start, 7 * n));
  return monthPeriod(new Date(p.start.getFullYear(), p.start.getMonth() + n, 1));
}

function inPeriod(d: Date, p: Period) {
  return d >= p.start && d < p.end;
}

// ---------- gastos fijos ----------

// Versión vigente de cada serie en un día dado (la de fechaInicio más reciente ≤ día).
function versionOn(versions: GastoFijoVersion[], day: string): GastoFijoVersion | null {
  let best: GastoFijoVersion | null = null;
  for (const v of versions) {
    if (v.fechaInicio <= day && (!best || v.fechaInicio > best.fechaInicio)) best = v;
  }
  return best;
}

export function groupSeries(fijos: GastoFijoVersion[]): Map<string, GastoFijoVersion[]> {
  const m = new Map<string, GastoFijoVersion[]>();
  for (const v of fijos) {
    const list = m.get(v.serieId) ?? [];
    list.push(v);
    m.set(v.serieId, list);
  }
  m.forEach((list) => list.sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio)));
  return m;
}

// Cada día cuesta (monto mensual ÷ días de ese mes). Un mes completo suma el
// monto mensual exacto; una semana suma solo sus días, del mes al que pertenece
// cada día. Un cambio de monto a mitad de mes se cuenta desde su día.
export function fixedCostForPeriod(fijos: GastoFijoVersion[], p: Period) {
  const series = groupSeries(fijos);
  const byName: { serieId: string; nombre: string; usd: number }[] = [];
  let total = 0;
  series.forEach((versions, serieId) => {
    let usd = 0;
    for (let d = new Date(p.start); d < p.end; d = addDays(d, 1)) {
      const v = versionOn(versions, dayKey(d));
      if (v && v.activo) usd += v.montoUsd / daysInMonth(d);
    }
    if (usd > 0.0000001) {
      byName.push({ serieId, nombre: versions[versions.length - 1].nombre, usd });
      total += usd;
    }
  });
  return { total, byName };
}

// ---------- resumen del período ----------

export interface NetSummary {
  period: Period;
  ventas: number; // total cobrado en pedidos confirmados
  costoPaquetes: number; // costo (guardado por pedido) de los paquetes vendidos
  gananciaBruta: number; // ventas − costo de paquetes
  gastosFijos: number;
  gastosFijosDetalle: { serieId: string; nombre: string; usd: number }[];
  comisiones: number;
  otrosGastos: number;
  gananciaNeta: number;
  pct: number; // ganancia neta ÷ ventas
  binanceMetido: number;
  pedidos: number;
  paquetesSinCosto: number;
  ventasSinCosto: number;
}

export function netSummary(
  orders: StoredOrder[],
  fijos: GastoFijoVersion[],
  registros: GastoRegistro[],
  p: Period
): NetSummary {
  let ventas = 0;
  let costoPaquetes = 0;
  let pedidos = 0;
  let paquetesSinCosto = 0;
  let ventasSinCosto = 0;
  for (const o of orders) {
    if (o.status !== "confirmado") continue;
    if (!inPeriod(new Date(o.createdAt), p)) continue;
    pedidos++;
    ventas += o.totalUsd;
    const revs = lineRevenues(o.items, o.payment.method, o.totalUsd);
    o.items.forEach((it, i) => {
      if (it.costUsd && it.costUsd > 0) costoPaquetes += it.costUsd * it.quantity;
      else {
        paquetesSinCosto += it.quantity;
        ventasSinCosto += revs[i];
      }
    });
  }
  const fixed = fixedCostForPeriod(fijos, p);
  const startK = dayKey(p.start);
  const endK = dayKey(p.end);
  let comisiones = 0;
  let otrosGastos = 0;
  let binanceMetido = 0;
  for (const r of registros) {
    if (r.fecha < startK || r.fecha >= endK) continue;
    if (r.tipo === "binance_comision") comisiones += r.montoUsd;
    else if (r.tipo === "otro_gasto") otrosGastos += r.montoUsd;
    else binanceMetido += r.montoUsd;
  }
  const gananciaBruta = ventas - costoPaquetes;
  const gananciaNeta = gananciaBruta - fixed.total - comisiones - otrosGastos;
  return {
    period: p,
    ventas,
    costoPaquetes,
    gananciaBruta,
    gastosFijos: fixed.total,
    gastosFijosDetalle: fixed.byName,
    comisiones,
    otrosGastos,
    gananciaNeta,
    pct: salesPct(gananciaNeta, ventas),
    binanceMetido,
    pedidos,
    paquetesSinCosto,
    ventasSinCosto,
  };
}

export function registrosInPeriod(registros: GastoRegistro[], p: Period) {
  const s = dayKey(p.start);
  const e = dayKey(p.end);
  return registros.filter((r) => r.fecha >= s && r.fecha < e);
}
