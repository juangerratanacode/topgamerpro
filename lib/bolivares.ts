// Montos en bolívares de los pedidos, para el panel admin.
//
// Misma cuenta que el checkout (components/CheckoutForm.tsx): Bs = USD × tasa
// de Pago Móvil (rates.VES), y al cliente se le muestra sin decimales
// (toLocaleString con 0 decimales, que redondea al entero más cercano). Por eso
// el monto "cobrado" de un pedido es ese entero.
//
// Cada pedido guarda en orders.total_converted el total en Bs calculado al
// crearlo (con la tasa de ese momento y el descuento de puntos ya aplicado).
// Ese es el monto exacto. Solo pedidos muy viejos no lo tienen: para esos se
// estima con la tasa actual y se marca como aproximado.

import type { StoredOrder } from "./ordersStore";

export function usdToBs(usd: number, rateVes: number): number {
  return usd * rateVes;
}

// Lo que vio el cliente en el checkout: Bs enteros.
export function roundBsLikeCheckout(bs: number): number {
  return Math.round(bs);
}

// "Bs 5.936,00": punto para miles, coma para decimales.
export function formatBs(bs: number): string {
  return `Bs ${bs.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export type OrderBs =
  | { kind: "exact"; bs: number }
  | { kind: "approx"; bs: number }
  | { kind: "none" }; // pedido que no se pagó en bolívares

export function orderBs(o: StoredOrder, currentRateVes: number): OrderBs {
  if (o.payment.method !== "pago_movil_manual") return { kind: "none" };
  if (o.totalConverted != null && o.totalConverted > 0) return { kind: "exact", bs: roundBsLikeCheckout(o.totalConverted) };
  return { kind: "approx", bs: roundBsLikeCheckout(usdToBs(o.totalUsd, currentRateVes)) };
}
