// Saldos de Binance (USD) y de bolívares, y su estimado automático.
//
// El saldo "real" es el último que escribiste. Entre una actualización y otra:
//   Bs estimado      = último saldo Bs + Bs de pagos móviles confirmados desde entonces
//                      − Bs pasados a Binance (y comisión del banco) desde entonces
//   Binance estimado = último saldo Binance + $ recibidos de esos cambios desde entonces
//                      − costo de los paquetes de pedidos confirmados desde entonces
//                      − comisiones de Binance desde entonces
//                      − dólares pasados a Zinli (y comisión de retiro) desde entonces
//   Zinli estimado   = último saldo Zinli + dólares recibidos de Binance desde entonces
//                      − pagos con Zinli desde entonces
//
// "Desde entonces":
// - pedidos: creados después de la actualización (el cliente paga al crear el pedido);
// - cambios con hora exacta: si su fecha y hora es posterior a la actualización;
// - cambios viejos y comisiones: anotados después de la actualización y con fecha de
//   ese día o posterior (si anotas algo con una fecha anterior, se toma como ya incluido).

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
  fecha: string; // YYYY-MM-DD (día local del cambio)
  fechaHora?: string | null; // ISO, hora exacta del cambio (cambios nuevos)
  bsEnviados: number; // Bs que salieron del banco
  comisionBs?: number | null; // comisión del banco en Bs (aparte de los Bs que salieron)
  usdRecibidos: number; // dólares netos recibidos en Binance
  tasaPanel?: number | null; // tasa de Pago Móvil del panel en ese momento
  referencia?: string | null;
  valorPanelUsd?: number | null;
  comisionUsd?: number | null;
  costoCambioUsd?: number | null;
  nota: string | null;
  creado: string; // ISO
}

// Pase de Binance a Zinli.
export interface PaseZinli {
  id: string;
  fecha: string; // YYYY-MM-DD (día local)
  fechaHora: string; // ISO
  usdEnviados: number; // USDT o dólares que salieron de Binance
  usdRecibidos: number; // dólares netos que llegaron a Zinli
  comisionBinance: number; // comisión de retiro cobrada aparte (0 si ya va dentro de lo enviado)
  costoUsd: number; // enviados − recibidos + comisión
  referencia: string | null;
  nota: string | null;
  creado: string; // ISO
}

// Pago hecho con Zinli (Vercel, Supabase, proveedor…). No resta de la ganancia.
export interface PagoZinli {
  id: string;
  fecha: string;
  fechaHora: string;
  montoUsd: number;
  nota: string;
  creado: string;
}

// Tasa obtenida: Bs por cada $ recibido.
export const tasaCambio = (c: Pick<CambioBs, "bsEnviados" | "usdRecibidos">) => (c.usdRecibidos > 0 ? c.bsEnviados / c.usdRecibidos : 0);

const cents = (n: number) => Math.round(n * 100) / 100;

// Cuentas de un cambio (las mismas en el formulario y en el servidor):
//   tasa que conseguí  = Bs que salieron ÷ dólares recibidos
//   valor a tasa panel = Bs que salieron ÷ tasa del panel
//   costo del cambio   = valor a tasa panel − dólares recibidos (positivo = perdiste, negativo = ganaste)
//   comisión en $      = comisión del banco en Bs ÷ tasa del panel
// Valor, comisión y costo van redondeados a centavos para que lo que ves sea lo que se guarda.
export function calcCambio(bsEnviados: number, comisionBs: number, usdRecibidos: number, tasaPanel: number) {
  const tasaConseguida = usdRecibidos > 0 ? bsEnviados / usdRecibidos : 0;
  const valorPanelUsd = tasaPanel > 0 ? cents(bsEnviados / tasaPanel) : 0;
  const comisionUsd = tasaPanel > 0 ? cents(comisionBs / tasaPanel) : 0;
  const costoCambioUsd = cents(valorPanelUsd - usdRecibidos);
  return { tasaConseguida, valorPanelUsd, comisionUsd, costoCambioUsd, restaDeGanancia: cents(costoCambioUsd + comisionUsd) };
}

// Cuentas de un pase a Zinli (las mismas en el formulario y en el servidor):
//   sale de Binance       = enviados + comisión de retiro (si se anotó aparte)
//   costo de pasar a Zinli = enviados − recibidos + comisión
export function calcPase(usdEnviados: number, usdRecibidos: number, comisionBinance: number) {
  return { saleDeBinance: cents(usdEnviados + comisionBinance), costoUsd: cents(usdEnviados - usdRecibidos + comisionBinance) };
}

// Resumen de los pases de un período (días locales [desde, hasta)).
export function resumenPases(pases: PaseZinli[], desde: string, hasta: string) {
  let enviados = 0;
  let comision = 0;
  let recibidos = 0;
  let costo = 0;
  let n = 0;
  for (const x of pases) {
    if (x.fecha < desde || x.fecha >= hasta) continue;
    n++;
    enviados += x.usdEnviados;
    comision += x.comisionBinance;
    recibidos += x.usdRecibidos;
    costo += x.costoUsd;
  }
  return { n, enviados, comision, recibidos, costo };
}

export function resumenPagosZinli(pagos: PagoZinli[], desde: string, hasta: string) {
  let total = 0;
  let n = 0;
  for (const x of pagos) {
    if (x.fecha < desde || x.fecha >= hasta) continue;
    n++;
    total += x.montoUsd;
  }
  return { n, total };
}

// Momento de un cambio: su hora exacta, o cuándo se anotó (cambios viejos).
const cambioTime = (c: CambioBs) => new Date(c.fechaHora ?? c.creado).getTime();

// Tasa de la tienda para comparar un cambio: promedio ponderado (Bs ÷ $) de los pagos
// móviles confirmados entre el cambio anterior y este. Si no hay cambio anterior (o no
// hubo pagos móviles con Bs guardado en ese lapso), la tasa de Pago Móvil de hoy.
export function tasaTienda(orders: StoredOrder[], cambios: CambioBs[], at: Date, rateHoy: number, excludeId?: string) {
  const t = at.getTime();
  let prev = -Infinity;
  for (const c of cambios) {
    if (c.id === excludeId) continue;
    const ct = cambioTime(c);
    if (ct < t && ct > prev) prev = ct;
  }
  if (prev === -Infinity) return { tasa: rateHoy, pedidos: 0, fuente: "hoy" as const };
  let bs = 0;
  let usd = 0;
  let n = 0;
  for (const o of orders) {
    if (o.status !== "confirmado" || o.payment.method !== "pago_movil_manual") continue;
    const ot = new Date(o.createdAt).getTime();
    if (ot <= prev || ot > t) continue;
    if (!(o.totalConverted != null && o.totalConverted > 0) || !(o.totalUsd > 0)) continue;
    bs += Math.round(o.totalConverted);
    usd += o.totalUsd;
    n++;
  }
  if (usd <= 0) return { tasa: rateHoy, pedidos: 0, fuente: "hoy" as const };
  return { tasa: Math.round((bs / usd) * 100) / 100, pedidos: n, fuente: "pedidos" as const };
}

// Lo que un cambio resta de la ganancia neta: costo del cambio + comisión del banco en $.
// Cambios viejos (sin tasa del panel) no restan nada.
export const cambioRestaUsd = (c: Pick<CambioBs, "costoCambioUsd" | "comisionUsd">) => (c.costoCambioUsd ?? 0) + (c.comisionUsd ?? 0);

// Resumen de los cambios de un período (días locales [desde, hasta)).
export function resumenCambios(cambios: CambioBs[], desde: string, hasta: string) {
  let bs = 0;
  let comisionBs = 0;
  let usd = 0;
  let costo = 0;
  let n = 0;
  for (const c of cambios) {
    if (c.fecha < desde || c.fecha >= hasta) continue;
    n++;
    bs += c.bsEnviados;
    comisionBs += c.comisionBs ?? 0;
    usd += c.usdRecibidos;
    costo += cambioRestaUsd(c);
  }
  return { n, bs, comisionBs, usd, tasaPromedio: usd > 0 ? bs / usd : 0, costo };
}

const localDayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ¿Un registro con fecha (día) y hora de anotado cuenta como "después" de la actualización?
// Si tiene hora exacta (fechaHora), manda esa.
function afterUpdate(fecha: string, creado: string | null | undefined, since: Date, fechaHora?: string | null): boolean {
  if (fechaHora) return new Date(fechaHora).getTime() > since.getTime();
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
    if (!afterUpdate(c.fecha, c.creado, since, c.fechaHora)) continue;
    enviadosBs += c.bsEnviados + (c.comisionBs ?? 0); // Bs que salieron + comisión del banco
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
  aZinli: number; // dólares pasados a Zinli + comisión de retiro
  pases: number;
}

export function estimarBinance(
  saldo: Saldo,
  orders: StoredOrder[],
  cambios: CambioBs[],
  registros: GastoRegistro[],
  pases: PaseZinli[] = []
): EstimadoBinance {
  const since = new Date(saldo.creado);
  let recibidos = 0;
  let nC = 0;
  for (const c of cambios) {
    if (!afterUpdate(c.fecha, c.creado, since, c.fechaHora)) continue;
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
  let aZinli = 0;
  let nP = 0;
  for (const x of pases) {
    if (!afterUpdate(x.fecha, x.creado, since, x.fechaHora)) continue;
    aZinli += x.usdEnviados + x.comisionBinance;
    nP++;
  }
  return {
    estimado: saldo.monto + recibidos - costoPaquetes - comisiones - aZinli,
    recibidos,
    cambios: nC,
    costoPaquetes,
    pedidos,
    pedidosSinCosto,
    comisiones,
    aZinli,
    pases: nP,
  };
}

export interface EstimadoZinli {
  estimado: number;
  recibidos: number;
  pases: number;
  pagado: number;
  pagos: number;
}

export function estimarZinli(saldo: Saldo, pases: PaseZinli[], pagos: PagoZinli[]): EstimadoZinli {
  const since = new Date(saldo.creado);
  let recibidos = 0;
  let nP = 0;
  for (const x of pases) {
    if (!afterUpdate(x.fecha, x.creado, since, x.fechaHora)) continue;
    recibidos += x.usdRecibidos;
    nP++;
  }
  let pagado = 0;
  let nG = 0;
  for (const x of pagos) {
    if (!afterUpdate(x.fecha, x.creado, since, x.fechaHora)) continue;
    pagado += x.montoUsd;
    nG++;
  }
  return { estimado: saldo.monto + recibidos - pagado, recibidos, pases: nP, pagado, pagos: nG };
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
