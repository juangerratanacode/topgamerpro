"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { AreaChart, Area, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { useOrders } from "@/lib/ordersStore";
import { useStorefrontProducts } from "@/lib/adminStore";
import AnimatedCounter from "@/components/AnimatedCounter";
import { getItemPriceForMethod } from "@/lib/pricing";
import { PCT_LABEL, SALES_PCT_LABEL, costPct, salesPct } from "@/lib/profit";
import { useGastos } from "@/lib/gastosStore";
import { useSaldos } from "@/lib/saldosStore";
import SaldosCard from "@/components/SaldosCard";
import { monthPeriod, netSummary, weekPeriod } from "@/lib/netProfit";

const container = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06 } },
};

const item = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4 } },
};

function isoDay(iso: string) {
  return iso.slice(0, 10);
}

// Mes según la hora del dispositivo (igual que Pedidos y Gastos), no UTC:
// un pedido de las 9 pm del 31 en Venezuela es de ese mes, no del siguiente.
function localMonthKey(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default function AdminDashboard() {
  const { orders, hydrated } = useOrders();
  const { products } = useStorefrontProducts();
  const [totalReviews, setTotalReviews] = useState(0);
  const [openMonth, setOpenMonth] = useState<string | null>(null);
  const gastos = useGastos();
  const saldos = useSaldos();

  useEffect(() => {
    fetch("/api/reviews", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { reviews: [] }))
      .then((data) => setTotalReviews(Array.isArray(data.reviews) ? data.reviews.length : 0))
      .catch(() => {});
  }, []);

  const stats = useMemo(() => {
    const confirmed = orders.filter((o) => o.status === "confirmado");
    const pending = orders.filter((o) => o.status === "pendiente");
    const revenue = confirmed.reduce((acc, o) => acc + o.totalUsd, 0);

    const uniqueCustomers = new Set(orders.map((o) => o.customer.email.toLowerCase()));

    // últimos 14 días
    const days: { date: string; label: string; ventas: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      days.push({
        date: key,
        label: d.toLocaleDateString("es-VE", { day: "2-digit", month: "2-digit" }),
        ventas: 0,
      });
    }
    for (const o of confirmed) {
      const day = isoDay(o.createdAt);
      const bucket = days.find((d) => d.date === day);
      if (bucket) bucket.ventas += o.totalUsd;
    }

    const revenueByProduct = new Map<string, number>();
    for (const o of confirmed) {
      for (const it of o.items) {
        revenueByProduct.set(
          it.productName,
          (revenueByProduct.get(it.productName) ?? 0) + it.unitPriceUsd * it.quantity
        );
      }
    }
    const topProducts = Array.from(revenueByProduct.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    return {
      orderCount: orders.length,
      pendingCount: pending.length,
      revenue,
      customerCount: uniqueCustomers.size,
      days,
      topProducts,
      recent: orders.slice(0, 5),
    };
  }, [orders]);


  // Ganancia: se calcula solo sobre pedidos confirmados y líneas que tienen
  // costo base cargado (foto al momento de la venta, o costo actual si el
  // pedido es anterior a esta función). El ingreso de cada línea se
  // reparte proporcional al total real cobrado, así los descuentos por
  // puntos ya quedan descontados.
  const profit = useMemo(() => {
    let revenue = 0;
    let cost = 0;
    let ventas = 0; // todas las ventas confirmadas (base del "% de las ventas")
    let unitsNoCost = 0;
    const noCost = new Map<string, number>();
    const byPackage = new Map<string, { name: string; units: number; revenue: number; cost: number }>();
    const byMonth = new Map<string, { revenue: number; cost: number; ventas: number }>();
    type OrderProfit = { id: string; createdAt: string; name: string; items: string; revenue: number; cost: number; partial: boolean };
    const ordersByMonth = new Map<string, OrderProfit[]>();
    for (const o of orders) {
      if (o.status !== "confirmado") continue;
      ventas += o.totalUsd;
      {
        const vKey = localMonthKey(o.createdAt);
        const vm = byMonth.get(vKey) ?? { revenue: 0, cost: 0, ventas: 0 };
        vm.ventas += o.totalUsd;
        byMonth.set(vKey, vm);
      }
      const sumItems = o.items.reduce((a, it) => a + getItemPriceForMethod(it, o.payment.method) * it.quantity, 0);
      const ratio = sumItems > 0 ? o.totalUsd / sumItems : 1;
      let oRev = 0;
      let oCost = 0;
      let oPartial = false;
      for (const it of o.items) {
        if (!(it.costUsd && it.costUsd > 0)) {
          oPartial = true;
          unitsNoCost += it.quantity;
          const nk = `${it.productName} — ${it.variationLabel}`;
          noCost.set(nk, (noCost.get(nk) ?? 0) + it.quantity);
          continue;
        }
        const rev = getItemPriceForMethod(it, o.payment.method) * it.quantity * ratio;
        const c = it.costUsd * it.quantity;
        revenue += rev;
        cost += c;
        oRev += rev;
        oCost += c;
        const key = `${it.productName} — ${it.variationLabel}`;
        const pk = byPackage.get(key) ?? { name: key, units: 0, revenue: 0, cost: 0 };
        pk.units += it.quantity;
        pk.revenue += rev;
        pk.cost += c;
        byPackage.set(key, pk);
        const mKey = localMonthKey(o.createdAt);
        const mo = byMonth.get(mKey) ?? { revenue: 0, cost: 0, ventas: 0 };
        mo.revenue += rev;
        mo.cost += c;
        byMonth.set(mKey, mo);
      }
      if (oCost > 0) {
        const mKey2 = localMonthKey(o.createdAt);
        const list = ordersByMonth.get(mKey2) ?? [];
        list.push({
          id: o.id,
          createdAt: o.createdAt,
          name: `${o.customer.firstName} ${o.customer.lastName}`.trim(),
          items: o.items.map((it) => `${it.variationLabel}${it.quantity > 1 ? ` ×${it.quantity}` : ""}`).join(", "),
          revenue: oRev,
          cost: oCost,
          partial: oPartial,
        });
        ordersByMonth.set(mKey2, list);
      }
    }
    const gain = revenue - cost;
    return {
      hasData: cost > 0,
      gain,
      revenue,
      cost,
      ventas,
      // Total general: ganancia ÷ todas las ventas confirmadas (% de las ventas).
      pct: salesPct(gain, ventas),
      unitsNoCost,
      noCostList: Array.from(noCost.entries()).sort((a, b) => b[1] - a[1]),
      packages: Array.from(byPackage.values())
        .map((p) => ({ ...p, gain: p.revenue - p.cost, pct: costPct(p.revenue - p.cost, p.cost) }))
        .sort((a, b) => b.gain - a.gain)
        .slice(0, 8),
      months: Array.from(byMonth.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .slice(0, 6)
        .map(([m, v]) => ({
          month: m,
          gain: v.revenue - v.cost,
          ventas: v.ventas,
          // Total del mes: % de las ventas del mes.
          pct: salesPct(v.revenue - v.cost, v.ventas),
          orders: (ordersByMonth.get(m) ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        })),
    };
  }, [orders]);

  const net = useMemo(() => {
    const now = new Date();
    return {
      month: netSummary(orders, gastos.registros, monthPeriod(now), saldos.cambios, saldos.zinliPases),
      week: netSummary(orders, gastos.registros, weekPeriod(now), saldos.cambios, saldos.zinliPases),
    };
  }, [orders, gastos.registros, saldos.cambios, saldos.zinliPases]);

  if (!hydrated) {
    return <div className="max-w-6xl mx-auto px-4 py-10 text-brand-textMuted">Cargando...</div>;
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-2xl font-extrabold mb-1">Resumen del negocio</h1>
        <p className="text-sm text-brand-textMuted mb-8">
          Vista general de {products.length} juegos activos, {stats.orderCount} pedidos y{" "}
          {totalReviews.toLocaleString()} reseñas reales de tus clientes.
        </p>
      </motion.div>

      <SaldosCard saldos={saldos} orders={orders} registros={gastos.registros} className="mb-8" />

      <motion.div
        variants={container}
        initial="hidden"
        animate="show"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8"
      >
        <StatCard
          label="Ventas confirmadas"
          value={<AnimatedCounter value={stats.revenue} prefix="$" decimals={2} />}
          accent="from-brand-primary to-brand-accent"
        />
        <StatCard
          label="Pedidos totales"
          value={<AnimatedCounter value={stats.orderCount} />}
          accent="from-brand-accent to-brand-gold"
        />
        <StatCard
          label="Pedidos pendientes"
          value={<AnimatedCounter value={stats.pendingCount} />}
          accent="from-brand-gold to-brand-green"
          href="/staffgate7d3k/pedidos"
        />
        <StatCard
          label="Clientes únicos"
          value={<AnimatedCounter value={stats.customerCount} />}
          accent="from-brand-green to-brand-primary"
          href="/staffgate7d3k/clientes"
        />
      </motion.div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8" data-testid="net-cards">
        {([
          ["Ganancia neta del mes", net.month],
          ["Ganancia neta de la semana", net.week],
        ] as const).map(([label, s]) => (
          <Link
            key={label}
            href="/staffgate7d3k/gastos"
            className="min-w-0 bg-brand-surface border border-brand-border rounded-2xl p-5 hover:border-brand-primary transition-colors"
          >
            <p className="text-xs text-brand-textMuted mb-1 break-words">
              {label} · {s.period.label}
            </p>
            <p className={`text-2xl font-black ${s.gananciaNeta >= 0 ? "text-brand-green" : "text-red-400"}`}>
              {s.gananciaNeta < 0 ? "−" : ""}${Math.abs(s.gananciaNeta).toFixed(2)}
            </p>
            <p className="text-[11px] text-brand-textMuted break-words">
              {s.ventas > 0 ? `${s.pct.toFixed(1)}${SALES_PCT_LABEL} · ` : ""}
              ventas ${s.ventas.toFixed(2)} − paquetes ${s.costoPaquetes.toFixed(2)} − comisiones y gastos $
              {(s.comisiones + s.otrosGastos).toFixed(2)}
              {Math.abs(s.costoCambio) >= 0.005 &&
                (s.costoCambio > 0
                  ? ` − costo del cambio $${s.costoCambio.toFixed(2)}`
                  : ` + ganancia por cambio $${(-s.costoCambio).toFixed(2)}`)}
              {Math.abs(s.costoZinli) >= 0.005 && ` − costo Zinli $${s.costoZinli.toFixed(2)}`}
            </p>
            {gastos.missingTables && (
              <p className="mt-1 text-[11px] text-brand-gold">Sin gastos todavía: falta correr scripts/gastos.sql.</p>
            )}
            {s.paquetesSinCosto > 0 && (
              <p className="mt-1 text-[11px] text-brand-gold">Puede estar inflada: {s.paquetesSinCosto} paquetes sin costo.</p>
            )}
            <p className="mt-2 text-xs font-semibold text-brand-primary">Ver gastos →</p>
          </Link>
        ))}
      </div>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1, duration: 0.4 }}
        className="bg-brand-surface border border-brand-border rounded-2xl p-5 mb-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="font-bold text-sm">Ganancia y rentabilidad</h2>
          <Link href="/staffgate7d3k/catalogo" className="text-xs text-brand-primary font-semibold hover:underline">
            Cargar costos base →
          </Link>
        </div>
        {!profit.hasData ? (
          <p className="text-xs text-brand-textMuted">
            Carga el costo base de tus paquetes en el Catálogo (campo &quot;Costo base&quot;) y aquí vas a ver tu ganancia en
            dólares y en %.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
              <div className="min-w-0 bg-brand-surfaceLight border border-brand-border rounded-xl p-4">
                <p className="text-xs text-brand-textMuted mb-1">Ganancia total</p>
                <p className="text-2xl font-black text-brand-green break-words">${profit.gain.toFixed(2)}</p>
                <p className="text-[10px] text-brand-textMuted break-words">
                  ventas confirmadas ${profit.ventas.toFixed(2)} · costo de los paquetes ${profit.cost.toFixed(2)}
                  {profit.ventas - profit.revenue > 0.005 &&
                    ` · $${(profit.ventas - profit.revenue).toFixed(2)} vendidos sin costo cargado no suman ganancia`}
                </p>
              </div>
              <div className="min-w-0 bg-brand-surfaceLight border border-brand-border rounded-xl p-4">
                <p className="text-xs text-brand-textMuted mb-1">Porcentaje de ganancia</p>
                <p className="text-2xl font-black" data-testid="total-pct">
                  {profit.pct.toFixed(1)}
                  <span className="text-sm font-semibold text-brand-textMuted">{SALES_PCT_LABEL}</span>
                </p>
                <p className="text-[10px] text-brand-textMuted break-words">
                  ganancia total ÷ ventas confirmadas: de cada $1 que entra te quedan ${(profit.pct / 100).toFixed(2)}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="min-w-0">
                <h3 className="text-xs font-bold mb-2">Paquetes más rentables</h3>
                <div className="space-y-1.5">
                  {profit.packages.map((p) => (
                    <div key={p.name} className="flex items-center justify-between gap-3 text-xs bg-brand-surfaceLight border border-brand-border rounded-lg px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold break-words">{p.name}</div>
                        <div className="text-brand-textMuted">{p.units} vendidos</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-semibold text-brand-green">${p.gain.toFixed(2)}</div>
                        <div className="text-brand-textMuted">{p.pct.toFixed(1)}{PCT_LABEL}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-bold mb-2">Ganancia mes a mes</h3>
                <p className="text-[10px] text-brand-textMuted mb-2">Ganancia del mes en $ · {SALES_PCT_LABEL} del mes</p>
                <div className="space-y-1.5">
                  {profit.months.map((m) => (
                    <div key={m.month}>
                      <button
                        type="button"
                        onClick={() => setOpenMonth(openMonth === m.month ? null : m.month)}
                        className="w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-left text-xs bg-brand-surfaceLight border border-brand-border rounded-lg px-3 py-2 hover:border-brand-primary transition-colors"
                      >
                        <span className="font-semibold min-w-0 break-words">
                          {openMonth === m.month ? "▾" : "▸"} {m.month}{" "}
                          <span className="text-brand-textMuted font-normal">({m.orders.length} pedidos)</span>
                        </span>
                        <span className="ml-auto text-right">
                          <span className="font-semibold text-brand-green whitespace-nowrap">${m.gain.toFixed(2)}</span>
                          <span className="text-brand-textMuted whitespace-nowrap"> · {m.pct.toFixed(1)}{SALES_PCT_LABEL}</span>
                        </span>
                      </button>
                      {openMonth === m.month && (
                        <div className="mt-1.5 mb-2 ml-2 space-y-1 max-h-80 overflow-y-auto overflow-x-hidden pr-1">
                          {m.orders.map((od) => {
                            const g = od.revenue - od.cost;
                            const pct = costPct(g, od.cost);
                            return (
                              <div
                                key={od.id}
                                className="flex items-start justify-between gap-3 text-[11px] bg-brand-bg border border-brand-border rounded-lg px-3 py-1.5"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="font-semibold break-words">
                                    {od.name || "Cliente"}{" "}
                                    <span className="text-brand-textMuted font-normal whitespace-nowrap">
                                      · {new Date(od.createdAt).toLocaleDateString("es-VE")}
                                    </span>
                                  </div>
                                  <div className="text-brand-textMuted break-words">
                                    {od.items}
                                    {od.partial ? " (algunas líneas sin costo)" : ""}
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className={g >= 0 ? "font-semibold text-brand-green" : "font-semibold text-red-400"}>
                                    ${g.toFixed(2)}
                                  </div>
                                  <div className="text-brand-textMuted">{pct.toFixed(1)}{PCT_LABEL}</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {profit.unitsNoCost > 0 && (
              <div className="mt-4 text-[11px] text-brand-textMuted">
                <p className="mb-2">
                  {profit.unitsNoCost} unidades vendidas no tienen costo base cargado y no entran en este cálculo:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {profit.noCostList.map(([name, units]) => (
                    <span key={name} className="bg-brand-surfaceLight border border-brand-border rounded-md px-2 py-1">
                      {name} <span className="text-brand-gold font-semibold">×{units}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15, duration: 0.4 }}
        className="bg-brand-surface border border-brand-border rounded-2xl p-5 mb-8"
      >
        <h2 className="font-bold text-sm mb-4">Ventas de los últimos 14 días</h2>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={stats.days} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="ventasGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22D3EE" stopOpacity={0.5} />
                  <stop offset="100%" stopColor="#22D3EE" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#232B3D" vertical={false} />
              <XAxis dataKey="label" stroke="#8A93A6" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis stroke="#8A93A6" fontSize={11} tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={{
                  background: "#161C2C",
                  border: "1px solid #232B3D",
                  borderRadius: 8,
                  fontSize: 12,
                }}
                formatter={(v: number) => [`$${v.toFixed(2)}`, "Ventas"]}
              />
              <Area
                type="monotone"
                dataKey="ventas"
                stroke="#22D3EE"
                strokeWidth={2}
                fill="url(#ventasGradient)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <motion.div
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.2, duration: 0.4 }}
          className="min-w-0 bg-brand-surface border border-brand-border rounded-2xl p-5"
        >
          <h2 className="font-bold text-sm mb-4">Juegos más vendidos</h2>
          {stats.topProducts.length === 0 ? (
            <p className="text-xs text-brand-textMuted">
              Todavía no hay ventas confirmadas para mostrar un ranking.
            </p>
          ) : (
            <div className="space-y-3">
              {stats.topProducts.map(([name, revenue], i) => {
                const max = stats.topProducts[0][1];
                const pct = Math.max(8, (revenue / max) * 100);
                return (
                  <div key={name}>
                    <div className="flex justify-between gap-3 text-xs mb-1">
                      <span className="font-semibold min-w-0 break-words">
                        {i + 1}. {name}
                      </span>
                      <span className="text-brand-green font-semibold shrink-0">${revenue.toFixed(2)}</span>
                    </div>
                    <div className="h-2 bg-brand-surfaceLight rounded-full overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.6, delay: 0.1 * i }}
                        className="h-full bg-gradient-to-r from-brand-primary to-brand-accent rounded-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.25, duration: 0.4 }}
          className="min-w-0 bg-brand-surface border border-brand-border rounded-2xl p-5"
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-sm">Pedidos recientes</h2>
            <Link href="/staffgate7d3k/pedidos" className="text-xs text-brand-primary font-semibold hover:underline">
              Ver todos →
            </Link>
          </div>
          {stats.recent.length === 0 ? (
            <p className="text-xs text-brand-textMuted">Todavía no hay pedidos.</p>
          ) : (
            <div className="space-y-2">
              {stats.recent.map((o) => (
                <div
                  key={o.id}
                  className="flex items-center justify-between gap-3 text-xs bg-brand-surfaceLight border border-brand-border rounded-lg px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold break-words">
                      {o.customer.firstName} {o.customer.lastName}
                    </div>
                    <div className="text-brand-textMuted">
                      {new Date(o.createdAt).toLocaleDateString("es-VE")}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-semibold text-brand-green">${o.totalUsd.toFixed(2)}</div>
                    <div
                      className={
                        o.status === "confirmado"
                          ? "text-brand-green"
                          : o.status === "rechazado"
                          ? "text-red-400"
                          : "text-brand-gold"
                      }
                    >
                      {o.status}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  accent,
  href,
}: {
  label: string;
  value: React.ReactNode;
  accent: string;
  href?: string;
}) {
  const content = (
    <motion.div
      variants={item}
      whileHover={{ y: -3 }}
      className="relative bg-brand-surface border border-brand-border rounded-2xl p-5 overflow-hidden group"
    >
      <div
        className={`absolute -top-8 -right-8 w-24 h-24 rounded-full bg-gradient-to-br ${accent} opacity-20 blur-2xl group-hover:opacity-30 transition-opacity`}
      />
      <p className="text-xs text-brand-textMuted mb-1 relative">{label}</p>
      <p className="text-2xl font-black relative">{value}</p>
    </motion.div>
  );

  return href ? <Link href={href}>{content}</Link> : content;
}
