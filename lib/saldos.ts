// Saldos de Binance (USD) y de bolívares, y su estimado automático.
//
// El saldo "real" es el último que escribiste. Entre una actualización y otra:
//   Bs estimado      = último saldo Bs + Bs de pagos móviles confirmados desde entonces
//                      − Bs pasados a Binance desde entonces
//   Binance estimado = último saldo Binance + $ recibidos de esos cambios desde entonces
//                      − costo de los paquetes de pedidos confirmados desde entonces
//                      − comisiones de Binance desde entonces
//
// "Desde entonces":
// - pedidos: creados después de la actualización (el cliente paga al crear el pedido);
// - cambios y comisiones: anotados después de la actualización y con fecha de ese
//   día o posterior (si anotas algo con una fecha anterior, se toma como ya incluido).

import type { StoredOrder } from "./ordersStore";
import type { GastoRegistro } from "./netProfit";
import { orderProfit } from "./profit";
import { orderBs } from "./bolivares";

export interface Saldo {
  id: string;
  monto: number;
  estimado: number | null; // lo que el panel estimaba al escribir este saldo
  creado: string; // ISO
}

export interface CambioBs {
  id: string;
  fecha: string; // YYYY-MM-DD
  bsEnviados: number;
  usdRecibidos: number;
  nota: string | null;
  creado: string; // ISO
}

// Tasa obtenida: Bs por cada $ recibido.
export const tasaCambio = (c: Pick<CambioBs, "bsEnviados" | "usdRecibidos">) => (c.usdRecibidos > 0 ? c.bsEnviados / c.usdRecibidos : 0);

const localDayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ¿Un registro con fecha (día) y hora de anotado cuenta como "después" de la actualización?
function afterUpdate(fecha: string, creado: string | null | undefined, since: Date): boolean {
  if (fecha < localDayKey(since)) return false;
  if (!creado) return fecha > localDayKey(since); // sin hora: solo días posteriores
  return new Date(creado).getTime() > since.getTime();
}

export interface EstimadoBs {
  estimado: number;
  ingresoBs: number;
  pedidos: number;
  aproximados: number; // pedidos sin Bs guardado (estimados con la tasa de hoy)
  enviadosBs: number;
  cambios: number;
}

export function estimarBs(saldo: Saldo, orders: StoredOrder[], cambios: CambioBs[], rateVes: number): EstimadoBs {
  const since = new Date(saldo.creado);
  let ingresoBs = 0;
  let pedidos = 0;
  let aproximados = 0;
  for (const o of orders) {
    if (o.status !== "confirmado" || new Date(o.createdAt).getTime() <= since.getTime()) continue;
    const b = orderBs(o, rateVes);
    if (b.kind === "none") continue;
    ingresoBs += b.bs;
    pedidos++;
    if (b.kind === "approx") aproximados++;
  }
  let enviadosBs = 0;
  let n = 0;
  for (const c of cambios) {
    if (!afterUpdate(c.fecha, c.creado, since)) continue;
    enviadosBs += c.bsEnviados;
    n++;
  }
  return { estimado: saldo.monto + ingresoBs - enviadosBs, ingresoBs, pedidos, aproximados, enviadosBs, cambios: n };
}

export interface EstimadoBinance {
  estimado: number;
  recibidos: number;
  cambios: number;
  costoPaquetes: number;
  pedidos: number;
  pedidosSinCosto: number; // pedidos con algún paquete sin costo cargado (no se pudo restar)
  comisiones: number;
}

export function estimarBinance(saldo: Saldo, orders: StoredOrder[], cambios: CambioBs[], registros: GastoRegistro[]): EstimadoBinance {
  const since = new Date(saldo.creado);
  let recibidos = 0;
  let nC = 0;
  for (const c of cambios) {
    if (!afterUpdate(c.fecha, c.creado, since)) continue;
    recibidos += c.usdRecibidos;
    nC++;
  }
  let costoPaquetes = 0;
  let pedidos = 0;
  let pedidosSinCosto = 0;
  for (const o of orders) {
    if (o.status !== "confirmado" || new Date(o.createdAt).getTime() <= since.getTime()) continue;
    const p = orderProfit(o);
    costoPaquetes += p.cost;
    pedidos++;
    if (p.partial) pedidosSinCosto++;
  }
  let comisiones = 0;
  for (const r of registros) {
    if (r.tipo === "binance_comision" && afterUpdate(r.fecha, r.creado, since)) comisiones += r.montoUsd;
  }
  return {
    estimado: saldo.monto + recibidos - costoPaquetes - comisiones,
    recibidos,
    cambios: nC,
    costoPaquetes,
    pedidos,
    pedidosSinCosto,
    comisiones,
  };
}

// Montos en Bs escritos a mano: "12.345,67", "12345,67", "12345.67" o "12.345".
// Con coma: los puntos son de miles y la coma es decimal. Sin coma: si los
// puntos separan grupos de 3 cifras ("12.345", "1.200.000") son de miles; si no,
// el punto es decimal ("12345.67").
export function parseBs(s: string): number | null {
  const t = s.replace(/\s|Bs\.?/gi, "").trim();
  if (!t) return null;
  let norm: string;
  if (t.includes(",")) norm = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) norm = t.replace(/\./g, "");
  else norm = t;
  if (!/^\d+(\.\d+)?$/.test(norm)) return null;
  const n = Number(norm);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

// Dólares escritos a mano: "12.50" o "12,50".
export function parseUsd(s: string): number | null {
  const t = s.replace(/\s|\$/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Math.round(Number(t) * 100) / 100;
}
