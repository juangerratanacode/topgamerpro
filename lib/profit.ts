// Cálculo de ganancia compartido por todo el panel (Resumen, Pedidos,
// Catálogo) y por el endpoint que edita la ganancia de un pedido.
//
// Un solo porcentaje en todo el panel: "% de las ventas" =
// ganancia ÷ ventas. Es lo que te queda de cada dólar vendido.

import { getItemPriceForMethod } from "./pricing";
import type { CartItem } from "./types";

export const SALES_PCT_LABEL = "% de las ventas";

export function salesPct(gain: number, revenue: number): number {
  return revenue > 0 ? (gain / revenue) * 100 : 0;
}

type LineLike = Pick<CartItem, "unitPriceUsd" | "unitPriceUsdPaypal" | "quantity"> & { costUsd?: number };

// Ingreso real de cada línea: el precio según el método de pago, repartido
// proporcional al total cobrado (así los descuentos por puntos ya quedan
// descontados de cada línea).
export function lineRevenues(items: LineLike[], paymentMethod: string, totalUsd: number): number[] {
  const gross = items.map((it) => getItemPriceForMethod(it as CartItem, paymentMethod) * it.quantity);
  const sum = gross.reduce((a, b) => a + b, 0);
  const ratio = sum > 0 ? totalUsd / sum : 1;
  return gross.map((g) => g * ratio);
}

// Ganancia de un pedido: solo cuentan las líneas con costo cargado.
export function orderProfit(o: { items: LineLike[]; payment: { method: string }; totalUsd: number }) {
  const revs = lineRevenues(o.items, o.payment.method, o.totalUsd);
  let revenue = 0;
  let cost = 0;
  let partial = false;
  o.items.forEach((it, i) => {
    if (!(it.costUsd && it.costUsd > 0)) {
      partial = true;
      return;
    }
    revenue += revs[i];
    cost += it.costUsd * it.quantity;
  });
  const gain = revenue - cost;
  return { gain, cost, revenue, partial, hasCost: cost > 0, pct: salesPct(gain, revenue) };
}
