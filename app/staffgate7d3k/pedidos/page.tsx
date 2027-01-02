"use client";

import { useMemo, useState } from "react";
import { useOrders, type OrderStatus } from "@/lib/ordersStore";
import clsx from "clsx";
import type { StoredOrder } from "@/lib/ordersStore";
import { orderProfit, salesPct, PCT_LABEL, SALES_PCT_LABEL } from "@/lib/profit";
import { adminFetch } from "@/lib/adminFetch";
import { WEEKDAY_NAMES, dayKey, recentDays } from "@/lib/netProfit";
import { formatBs, orderBs } from "@/lib/bolivares";
import { useCurrency } from "@/lib/currencyStore";

const STATUS_META: Record<OrderStatus, { label: string; className: string }> = {
  pendiente: { label: "Pendiente", className: "bg-brand-gold/15 text-brand-gold border-brand-gold/30" },
  confirmado: { label: "Confirmado", className: "bg-brand-green/15 text-brand-green border-brand-green/30" },
  rechazado: { label: "Rechazado", className: "bg-red-500/15 text-red-400 border-red-500/30" },
};

const METHOD_LABELS: Record<string, string> = {
  pago_movil_manual: "Pago Móvil",
};

// Mes y día según la hora del teléfono/computadora (igual que "hoy"), no UTC:
// un pedido de las 9 pm del 31 en Venezuela es del 31, no del 1.
function localMonthKey(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(key: string) {
  const [y, m] = key.split("-");
  const date = new Date(parseInt(y), parseInt(m) - 1, 1);
  return date.toLocaleDateString("es-VE", { month: "long", year: "numeric" });
}

// Inicio (00:00 local) del día de hace N días. N=0 → hoy a las 00:00.
function startOfLocalDay(daysAgo: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
}

type DateFilter = "all" | "today" | "last7" | "last30" | `month:${string}` | `day:${string}`;

function matchesDate(iso: string, f: DateFilter) {
  if (f === "all") return true;
  const t = new Date(iso).getTime();
  if (f === "today") return t >= startOfLocalDay(0);
  if (f === "last7") return t >= startOfLocalDay(6); // hoy + los 6 días anteriores
  if (f === "last30") return t >= startOfLocalDay(29);
  if (f.startsWith("day:")) return dayKey(new Date(iso)) === f.slice(4);
  return localMonthKey(iso) === f.slice(6);
}

function ProfitEditor({ order, onSaved }: { order: StoredOrder; onSaved: () => Promise<void> }) {
  const p = orderProfit(order);
  const edited = order.items.some((it) => it.costEdited);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(body: { gainUsd: number } | { reset: true }) {
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(`/api/admin/orders/${order.id}/profit`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? `Error ${res.status}`);
        return;
      }
      await onSaved();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo conectar con el servidor.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1 max-w-full">
      <span className="text-[11px] text-brand-textMuted text-right">
        {p.hasCost ? (
          <>
            Ganancia:{" "}
            <span className={p.gain >= 0 ? "font-semibold text-brand-green" : "font-semibold text-red-400"}>
              ${p.gain.toFixed(2)} · {p.pct.toFixed(1)}{PCT_LABEL}
            </span>
            {p.partial ? " (parcial)" : ""}
          </>
        ) : (
          "Sin costo cargado"
        )}
        {edited && (
          <span className="ml-1 rounded border border-brand-gold/40 bg-brand-gold/10 px-1 text-[10px] font-semibold text-brand-gold">
            editada
          </span>
        )}{" "}
        {!open && (
          <button
            type="button"
            onClick={() => {
              setValue(p.hasCost ? p.gain.toFixed(2) : "");
              setError(null);
              setOpen(true);
            }}
            className="ml-1 text-[10px] font-semibold text-brand-primary hover:underline"
          >
            Editar
          </button>
        )}
      </span>
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(value.replace(",", "."));
            if (!Number.isFinite(n) || value.trim() === "") {
              setError("Escribe un número, por ejemplo 1.25");
              return;
            }
            send({ gainUsd: n });
          }}
          className="flex flex-wrap items-center justify-end gap-1.5 text-[11px]"
        >
          <label className="text-brand-textMuted">
            Ganancia $
            <input
              type="text"
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoFocus
              className="ml-1 w-20 bg-brand-bg border border-brand-border rounded px-1.5 py-0.5 text-white"
            />
          </label>
          <button type="submit" disabled={busy} className="rounded bg-brand-primary px-2 py-0.5 font-semibold text-white disabled:opacity-50">
            Guardar
          </button>
          {edited && (
            <button
              type="button"
              disabled={busy}
              onClick={() => send({ reset: true })}
              className="rounded border border-brand-border px-2 py-0.5 font-semibold text-brand-gold disabled:opacity-50"
            >
              Restablecer
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => setOpen(false)} className="px-1 text-brand-textMuted hover:text-white">
            Cancelar
          </button>
          <span className="basis-full text-right text-[10px] text-brand-textMuted">
            Venta del pedido: ${order.totalUsd.toFixed(2)}. Solo cambia este pedido.
          </span>
          {error && <span className="basis-full text-right text-[10px] text-red-400">{error}</span>}
        </form>
      )}
    </div>
  );
}

export default function PedidosPage() {
  const { orders, hydrated, updateStatus, refresh } = useOrders();
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "all">("all");
  const [weekday, setWeekday] = useState<number | "all">("all"); // 0 = domingo … 6 = sábado
  const [showPctInfo, setShowPctInfo] = useState(false);
  const days = recentDays(7);

  const months = useMemo(() => {
    const set = new Set(orders.map((o) => localMonthKey(o.createdAt)));
    return Array.from(set).sort().reverse();
  }, [orders]);

  const matchesStatus = (o: StoredOrder) => statusFilter === "all" || o.status === statusFilter;
  const matchesWeekday = (o: StoredOrder) => weekday === "all" || new Date(o.createdAt).getDay() === weekday;
  // Contador del botón "Hoy": respeta los filtros de estado y día de la semana.
  const todayCount = orders.filter((o) => matchesDate(o.createdAt, "today") && matchesWeekday(o) && matchesStatus(o)).length;

  // Fecha + día de la semana + estado, con la fecha local del dispositivo.
  // El contador, las ventas confirmadas y la ganancia salen de esta misma lista.
  const filtered = orders.filter((o) => matchesDate(o.createdAt, dateFilter) && matchesWeekday(o) && matchesStatus(o));

  const confirmedInFilter = filtered.filter((o) => o.status === "confirmado");
  const totalConfirmed = confirmedInFilter.reduce((acc, o) => acc + o.totalUsd, 0);

  // Ganancia de los confirmados que se ven (solo líneas con costo cargado).
  // El % de la tarjeta es ganancia total ÷ ventas confirmadas del filtro
  // (% de las ventas): el mismo conjunto de la tarjeta "Ventas confirmadas".
  const profitSummary = confirmedInFilter.reduce(
    (acc, o) => {
      const p = orderProfit(o);
      acc.gain += p.gain;
      acc.cost += p.cost;
      acc.revenue += p.revenue;
      return acc;
    },
    { gain: 0, cost: 0, revenue: 0 }
  );
  const profitPct = salesPct(profitSummary.gain, totalConfirmed);
  const uncostedSales = totalConfirmed - profitSummary.revenue;

  // Ingreso en bolívares de los confirmados filtrados. Solo Pago Móvil cobra en
  // Bs; el monto exacto es el que se guardó al crear el pedido. Los que no lo
  // tienen se estiman con la tasa actual y NO suman al total exacto.
  const { rates } = useCurrency();
  const rateVes = rates.VES;
  const income = confirmedInFilter.reduce(
    (acc, o) => {
      const b = orderBs(o, rateVes);
      if (b.kind === "exact") acc.bs += b.bs;
      else if (b.kind === "approx") {
        acc.approxN++;
        acc.approxBs += b.bs;
      } else acc.usdOther += o.totalUsd;
      return acc;
    },
    { bs: 0, approxN: 0, approxBs: 0, usdOther: 0 }
  );

  if (!hydrated) {
    return <div className="max-w-5xl mx-auto px-4 py-10 text-brand-textMuted">Cargando...</div>;
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <h1 className="text-2xl font-extrabold mb-2">Pedidos</h1>
      <p className="text-sm text-brand-textMuted mb-6">
        Cada pedido enviado por WhatsApp queda registrado aquí. Marca como confirmado cuando
        verifiques el pago y hagas la recarga, o rechazado si el comprobante no es válido.
      </p>

      <div className="flex flex-wrap gap-3 mb-3">
        <button
          type="button"
          onClick={() => setDateFilter((v) => (v === "today" ? "all" : "today"))}
          className={`rounded-lg px-4 py-2 text-sm font-semibold border transition-colors ${
            dateFilter === "today"
              ? "bg-brand-primary text-white border-brand-primary"
              : "bg-brand-surfaceLight border-brand-border hover:border-brand-primary"
          }`}
        >
          Pedidos de hoy ({todayCount})
        </button>
        <select
          aria-label="Fecha"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value as DateFilter)}
          className="bg-brand-surfaceLight border border-brand-border rounded-lg px-3 py-2 text-sm max-w-full"
        >
          <option value="all">Todas las fechas</option>
          <option value="last7">Últimos 7 días</option>
          <option value="last30">Últimos 30 días</option>
          <optgroup label="Días">
            {days.map((d, i) => (
              <option key={d.key} value={i === 0 ? "today" : `day:${d.key}`}>
                {d.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Meses">
            {months.map((m) => (
              <option key={m} value={`month:${m}`}>
                {monthLabel(m)}
              </option>
            ))}
          </optgroup>
        </select>
        <select
          aria-label="Día de la semana"
          value={weekday}
          onChange={(e) => setWeekday(e.target.value === "all" ? "all" : Number(e.target.value))}
          className="bg-brand-surfaceLight border border-brand-border rounded-lg px-3 py-2 text-sm"
        >
          <option value="all">Todos los días</option>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <option key={d} value={d}>
              {WEEKDAY_NAMES[d]}
            </option>
          ))}
        </select>
        <select
          aria-label="Estado"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as OrderStatus | "all")}
          className="bg-brand-surfaceLight border border-brand-border rounded-lg px-3 py-2 text-sm"
        >
          <option value="all">Todos los estados</option>
          <option value="pendiente">Pendiente</option>
          <option value="confirmado">Confirmado</option>
          <option value="rechazado">Rechazado</option>
        </select>
        <div className="sm:ml-auto flex flex-wrap gap-3">
          <div className="bg-brand-surface border border-brand-border rounded-lg px-4 py-2 text-sm">
            <span className="text-brand-textMuted">Ventas confirmadas: </span>
            <span className="font-bold text-brand-green">${totalConfirmed.toFixed(2)}</span>
          </div>
          <div className="min-w-0 bg-brand-surface border border-brand-border rounded-lg px-4 py-2 text-sm" data-testid="income-bs">
            <span className="text-brand-textMuted">Ingreso en Bs: </span>
            <span className="font-bold text-brand-green whitespace-nowrap">{formatBs(income.bs)}</span>
            <span className="block text-[11px] text-brand-textMuted">
              Ingreso en USD (otros métodos): ${income.usdOther.toFixed(2)}
            </span>
            {income.approxN > 0 && (
              <span className="block text-[11px] text-brand-gold break-words">
                {income.approxN} {income.approxN === 1 ? "pedido" : "pedidos"} sin tasa guardada: monto aproximado (≈ {formatBs(income.approxBs)}, no sumado)
              </span>
            )}
          </div>
          <div className="bg-brand-surface border border-brand-border rounded-lg px-4 py-2 text-sm">
            <span className="text-brand-textMuted">Ganancia: </span>
            <span className="font-bold text-brand-green">${profitSummary.gain.toFixed(2)}</span>
            {totalConfirmed > 0 && (
              <span className="text-brand-textMuted" data-testid="profit-pct"> · {profitPct.toFixed(1)}{SALES_PCT_LABEL}</span>
            )}
            <button
              type="button"
              aria-label="¿Cómo se calcula el porcentaje?"
              aria-expanded={showPctInfo}
              onClick={() => setShowPctInfo((v) => !v)}
              className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full border border-brand-textMuted text-[10px] font-bold leading-none text-brand-textMuted align-middle hover:border-white hover:text-white"
            >
              i
            </button>
          </div>
        </div>
        {showPctInfo && (
          <p
            className="basis-full rounded-lg border border-brand-border bg-brand-surfaceLight px-3 py-2 text-xs text-brand-textMuted break-words"
            data-testid="pct-info"
          >
            Ganancia total ÷ ventas confirmadas de los pedidos filtrados (lo que te queda de cada dólar que entra).
            {uncostedSales > 0.005 &&
              ` Las ventas sin costo cargado ($${uncostedSales.toFixed(2)}) no entran en la cuenta.`}
          </p>
        )}
      </div>
      <p className="text-xs text-brand-textMuted mb-6" data-testid="filter-count">
        <span className="font-semibold text-white">{filtered.length}</span>{" "}
        {filtered.length === 1 ? "pedido coincide" : "pedidos coinciden"} con el filtro
        {statusFilter === "all" && confirmedInFilter.length !== filtered.length
          ? ` (${confirmedInFilter.length} confirmados)`
          : ""}
        . El % de la Ganancia es {SALES_PCT_LABEL} (ganancia ÷ ventas confirmadas); el de cada pedido, {PCT_LABEL} (ganancia ÷ costo)
        {uncostedSales > 0.005 ? `; $${uncostedSales.toFixed(2)} vendidos sin costo cargado no entran en la ganancia` : ""}.
      </p>

      {filtered.length === 0 && (
        <p className="text-sm text-brand-textMuted">{dateFilter === "today" ? "Hoy todavía no hay pedidos con estos filtros." : "No hay pedidos con estos filtros todavía."}</p>
      )}

      <div className="space-y-3">
        {filtered.map((order) => (
          <div key={order.id} className="bg-brand-surface border border-brand-border rounded-2xl p-4">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm break-words">
                  {order.customer.firstName} {order.customer.lastName}
                </div>
                <div className="text-[10px] text-brand-textMuted break-all">#{order.id}</div>
                <div className="text-xs text-brand-textMuted break-all">
                  {order.customer.email} · {order.customer.phone}
                </div>
                <div className="text-xs text-brand-textMuted">
                  {new Date(order.createdAt).toLocaleString("es-VE")}
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 ml-auto max-w-full">
                <span
                  className={clsx(
                    "text-xs font-semibold border rounded-full px-3 py-1",
                    STATUS_META[order.status].className
                  )}
                >
                  {STATUS_META[order.status].label}
                </span>
                <ProfitEditor order={order} onSaved={refresh} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-3">
              <div className="min-w-0 text-sm space-y-2 break-words">
                {order.items.map((item, i) => (
                  <div key={i}>
                    <div className="text-brand-textMuted">
                      {item.quantity} × {item.productName} — {item.variationLabel}
                    </div>
                    {item.gameFields.length > 0 && (
                      <div className="mt-0.5 pl-3 border-l-2 border-brand-border space-y-0.5">
                        {item.gameFields.map((f, fi) => (
                          <div key={fi} className="text-xs">
                            <span className="text-brand-textMuted">{f.label}:</span>{" "}
                            <span className="font-semibold">{f.value || "—"}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <div className="font-bold text-white pt-1">Total: ${order.totalUsd.toFixed(2)}</div>
                {(() => {
                  const b = orderBs(order, rateVes);
                  if (b.kind === "none") return null;
                  return (
                    <div className="text-xs font-semibold text-brand-textMuted" data-testid="order-bs">
                      {formatBs(b.bs)}
                      {b.kind === "approx" && (
                        <span className="ml-1 font-normal text-brand-gold">aprox. (sin tasa guardada, con la tasa de hoy)</span>
                      )}
                    </div>
                  );
                })()}
                <div className="text-xs text-brand-textMuted">
                  Pago: {METHOD_LABELS[order.payment.method] ?? order.payment.method} · Ref:{" "}
                  {order.payment.reference}
                </div>
              </div>

              <div>
                {order.payment.receiptDataUrl ? (
                  // Antes esto mostraba la miniatura YA cargada (next/image
                  // con unoptimized:true sirve el archivo entero, no una
                  // versión chica) — con 46+ pedidos y creciendo, cada vez
                  // que se abría esta página se descargaban TODOS los
                  // comprobantes de una, se hayan ido a mirar o no. Clic
                  // acá igual abría el mismo archivo en una pestaña nueva,
                  // así que la miniatura era trabajo duplicado. Ahora no
                  // se descarga nada hasta que el admin toque el botón.
                  <a
                    href={order.payment.receiptDataUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-28 h-28 rounded-lg border border-brand-border hover:border-brand-primary transition-colors flex flex-col items-center justify-center gap-1.5 text-brand-textMuted hover:text-brand-primary"
                  >
                    <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <rect x="4" y="3" width="16" height="18" rx="2" />
                      <path d="M8 8h8M8 12h8M8 16h5" />
                    </svg>
                    <span className="text-[11px] font-semibold text-center px-1">Ver comprobante</span>
                  </a>
                ) : (
                  <span className="text-xs text-brand-textMuted">Sin comprobante</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  const error = await updateStatus(order.id, "confirmado");
                  if (error) alert(`No se pudo confirmar el pedido: ${error}`);
                }}
                disabled={order.status === "confirmado"}
                className="text-xs font-semibold bg-brand-green/15 text-brand-green border border-brand-green/30 rounded-full px-3 py-1.5 disabled:opacity-40"
              >
                Confirmar
              </button>
              <button
                onClick={async () => {
                  const error = await updateStatus(order.id, "rechazado");
                  if (error) alert(`No se pudo rechazar el pedido: ${error}`);
                }}
                disabled={order.status === "rechazado"}
                className="text-xs font-semibold bg-red-500/15 text-red-400 border border-red-500/30 rounded-full px-3 py-1.5 disabled:opacity-40"
              >
                Rechazar
              </button>
              <button
                onClick={async () => {
                  const error = await updateStatus(order.id, "pendiente");
                  if (error) alert(`No se pudo actualizar el pedido: ${error}`);
                }}
                disabled={order.status === "pendiente"}
                className="text-xs font-semibold bg-brand-surfaceLight text-brand-textMuted border border-brand-border rounded-full px-3 py-1.5 disabled:opacity-40"
              >
                Marcar pendiente
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
