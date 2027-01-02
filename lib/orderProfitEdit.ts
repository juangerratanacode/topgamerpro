import { supabaseAdmin } from "./supabaseAdmin";
import { lineRevenues } from "./profit";

// Corrige la ganancia de UN pedido. Solo servidor (usa la service role).
//
// { gainUsd }  → el admin escribe la ganancia total deseada. El costo total
//   (venta − ganancia) se reparte entre las líneas en proporción a lo que se
//   cobró por cada una y se guarda en order_item_costs (tabla privada). Si
//   una línea no tenía fila, se crea.
// { reset: true } → vuelve al costo actual del catálogo (variation_costs).
//   Las líneas cuyo paquete no tiene costo en el catálogo quedan sin costo.
//
// Nunca toca variation_costs ni otros pedidos.
type Result = { status: number; body: { ok?: true; error?: string } };
const res = (body: Result["body"], init?: { status: number }): Result => ({ status: init?.status ?? 200, body });

export async function editOrderProfit(
  orderId: string,
  body: { gainUsd?: unknown; reset?: unknown } | null
): Promise<Result> {
  if (!supabaseAdmin) return res({ error: "Supabase no configurado" }, { status: 500 });
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return res({ error: "Pedido inválido" }, { status: 400 });

  const reset = body?.reset === true;
  const gainUsd = typeof body?.gainUsd === "number" ? body.gainUsd : NaN;
  if (!reset && !Number.isFinite(gainUsd)) {
    return res({ error: "Escribe la ganancia en dólares (por ejemplo 1.25)." }, { status: 400 });
  }

  const { data: order, error } = await supabaseAdmin
    .from("orders")
    .select("id, payment_method, total_usd, order_items(id, variation_id, quantity, unit_price_usd, unit_price_usd_paypal)")
    .eq("id", orderId)
    .maybeSingle();
  if (error) return res({ error: error.message }, { status: 500 });
  if (!order) return res({ error: "Pedido no encontrado" }, { status: 404 });

  const items = (order.order_items ?? []) as {
    id: string;
    variation_id: string | null;
    quantity: number;
    unit_price_usd: number;
    unit_price_usd_paypal: number | null;
  }[];
  if (items.length === 0) return res({ error: "El pedido no tiene líneas" }, { status: 400 });

  if (reset) {
    const variationIds = items.map((it) => it.variation_id).filter(Boolean) as string[];
    const { data: catalog, error: catErr } = variationIds.length
      ? await supabaseAdmin.from("variation_costs").select("variation_id, cost_usd").in("variation_id", variationIds)
      : { data: [], error: null };
    if (catErr) return res({ error: catErr.message }, { status: 500 });
    const catalogCost = new Map((catalog ?? []).map((c) => [c.variation_id as string, Number(c.cost_usd)]));

    const upserts = items
      .filter((it) => it.variation_id && catalogCost.has(it.variation_id))
      .map((it) => ({ order_item_id: it.id, cost_usd: catalogCost.get(it.variation_id!)! }));
    const toDelete = items.filter((it) => !(it.variation_id && catalogCost.has(it.variation_id))).map((it) => it.id);

    if (upserts.length) {
      const { error: upErr } = await supabaseAdmin.from("order_item_costs").upsert(upserts, { onConflict: "order_item_id" });
      if (upErr) return res({ error: upErr.message }, { status: 500 });
    }
    if (toDelete.length) {
      const { error: delErr } = await supabaseAdmin.from("order_item_costs").delete().in("order_item_id", toDelete);
      if (delErr) return res({ error: delErr.message }, { status: 500 });
    }
    return res({ ok: true });
  }

  const revs = lineRevenues(
    items.map((it) => ({
      unitPriceUsd: Number(it.unit_price_usd),
      unitPriceUsdPaypal: it.unit_price_usd_paypal != null ? Number(it.unit_price_usd_paypal) : undefined,
      quantity: it.quantity,
    })),
    order.payment_method,
    Number(order.total_usd)
  );
  const revenue = revs.reduce((a, b) => a + b, 0);
  if (revenue <= 0) return res({ error: "El pedido no tiene ventas para calcular la ganancia." }, { status: 400 });

  const totalCost = revenue - gainUsd;
  if (totalCost < 0) {
    return res(
      { error: `La ganancia no puede ser mayor que la venta del pedido ($${revenue.toFixed(2)}).` },
      { status: 400 }
    );
  }

  const rows = items.map((it, i) => ({
    order_item_id: it.id,
    // costo por unidad de esta línea (el costo total se reparte según lo cobrado)
    cost_usd: Math.round(((totalCost * (revs[i] / revenue)) / Math.max(1, it.quantity)) * 1e6) / 1e6,
  }));
  const { error: upErr } = await supabaseAdmin.from("order_item_costs").upsert(rows, { onConflict: "order_item_id" });
  if (upErr) return res({ error: upErr.message }, { status: 500 });

  return res({ ok: true });
}
