"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import { useOrders } from "@/lib/ordersStore";
import { useGastos, gastosWrite } from "@/lib/gastosStore";
import { SALES_PCT_LABEL } from "@/lib/profit";
import {
  GASTO_TIPO_LABEL,
  addDays,
  dayKey,
  dayPeriod,
  groupSeries,
  recentDays,
  monthPeriod,
  netSummary,
  parseDayKey,
  registrosInPeriod,
  shiftPeriod,
  weekPeriod,
  type GastoFijoVersion,
  type GastoRegistro,
  type GastoTipo,
  type NetSummary,
  type Period,
} from "@/lib/netProfit";

const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toFixed(2)}`;
const fmtDay = (k: string) => parseDayKey(k).toLocaleDateString("es-VE", { day: "numeric", month: "short", year: "numeric" });
const inputCls = "w-full min-w-0 bg-brand-bg border border-brand-border rounded-lg px-3 py-2 text-sm";
const cardCls = "min-w-0 bg-brand-surface border border-brand-border rounded-2xl p-4 sm:p-5";

function parseAmount(s: string): number | null {
  const n = Number(s.replace(",", ".").trim());
  return s.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export default function GastosPage() {
  const { orders, hydrated } = useOrders();
  const g = useGastos();
  const [kind, setKind] = useState<"day" | "week" | "month">("week");
  const [offset, setOffset] = useState(0); // 0 = período actual, -1 = anterior…
  const days = recentDays(7);

  const period = useMemo(() => {
    const now = new Date();
    const base = kind === "day" ? dayPeriod(now) : kind === "week" ? weekPeriod(now) : monthPeriod(now);
    return shiftPeriod(base, offset);
  }, [kind, offset]);

  const summary = useMemo(() => netSummary(orders, g.fijos, g.registros, period), [orders, g.fijos, g.registros, period]);

  // Vista semanal: los 7 días (lunes a domingo) con el mismo cálculo.
  const weekDays = useMemo(
    () =>
      period.kind === "week"
        ? Array.from({ length: 7 }, (_, i) => netSummary(orders, g.fijos, g.registros, dayPeriod(addDays(period.start, i))))
        : [],
    [orders, g.fijos, g.registros, period]
  );

  // Fecha por defecto del formulario: el día elegido (vista Día), o hoy si cae
  // dentro de la semana/mes que se ve, o el primer día de ese período.
  const today = dayKey(new Date());
  const defaultDate =
    period.kind === "day" || !(today >= dayKey(period.start) && today < dayKey(period.end)) ? dayKey(period.start) : today;

  const registrosSection = (
    <Registros
      key={defaultDate}
      period={period}
      defaultDate={defaultDate}
      registros={g.registros}
      disabled={!!g.missingTables}
      onChanged={g.refresh}
    />
  );

  const history = useMemo(() => {
    const w0 = weekPeriod(new Date());
    const m0 = monthPeriod(new Date());
    return {
      weeks: Array.from({ length: 8 }, (_, i) => netSummary(orders, g.fijos, g.registros, shiftPeriod(w0, -i))),
      months: Array.from({ length: 6 }, (_, i) => netSummary(orders, g.fijos, g.registros, shiftPeriod(m0, -i))),
    };
  }, [orders, g.fijos, g.registros]);

  if (!hydrated || !g.loaded) {
    return <div className="max-w-5xl mx-auto px-4 py-10 text-brand-textMuted">Cargando...</div>;
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <h1 className="text-2xl font-extrabold mb-2">Gastos y ganancia neta</h1>
      <p className="text-sm text-brand-textMuted mb-6">
        Lo que de verdad te queda: la ganancia de los pedidos confirmados menos los gastos fijos, las comisiones de
        Binance y otros gastos.
      </p>

      {g.error && (
        <div className="mb-6 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300 break-words">
          {g.missingTables
            ? "Todavía no existen las tablas de gastos. Corre el archivo scripts/gastos.sql en Supabase (SQL Editor) y recarga esta página."
            : g.error}
        </div>
      )}

      {/* selector de período */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex rounded-lg border border-brand-border overflow-hidden text-sm font-semibold">
          {(["day", "week", "month"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKind(k);
                setOffset(0);
              }}
              className={clsx("px-4 py-2", kind === k ? "bg-brand-primary text-white" : "bg-brand-surfaceLight text-brand-textMuted")}
            >
              {k === "day" ? "Día" : k === "week" ? "Semana" : "Mes"}
            </button>
          ))}
        </div>
        {kind === "day" && (
          <select
            aria-label="Día"
            value={-offset < days.length ? String(-offset) : "otro"}
            onChange={(e) => e.target.value !== "otro" && setOffset(-Number(e.target.value))}
            className="bg-brand-surfaceLight border border-brand-border rounded-lg px-3 py-2 text-sm"
          >
            {days.map((d, i) => (
              <option key={d.key} value={String(i)}>
                {d.label}
              </option>
            ))}
            {-offset >= days.length && <option value="otro">{period.label}</option>}
          </select>
        )}
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            aria-label="Anterior"
            onClick={() => setOffset((o) => o - 1)}
            className="rounded-lg border border-brand-border bg-brand-surfaceLight px-3 py-2 text-sm"
          >
            ◀
          </button>
          <span className="px-2 text-sm font-semibold text-center min-w-0 break-words" data-testid="period-label">
            {period.label}
          </span>
          <button
            type="button"
            aria-label="Siguiente"
            onClick={() => setOffset((o) => Math.min(0, o + 1))}
            disabled={offset >= 0}
            className="rounded-lg border border-brand-border bg-brand-surfaceLight px-3 py-2 text-sm disabled:opacity-40"
          >
            ▶
          </button>
        </div>
        {offset !== 0 && (
          <button type="button" onClick={() => setOffset(0)} className="text-xs font-semibold text-brand-primary hover:underline">
            {kind === "day" ? "Ir a hoy" : kind === "week" ? "Ir a esta semana" : "Ir a este mes"}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
        <Breakdown s={summary} />
        <div className="min-w-0 space-y-4">
          {summary.paquetesSinCosto > 0 && (
            <div className="rounded-xl border border-brand-gold/40 bg-brand-gold/10 p-4 text-xs text-brand-gold break-words">
              <b>Ojo: la ganancia puede estar inflada: {summary.paquetesSinCosto} {summary.paquetesSinCosto === 1 ? "paquete" : "paquetes"} sin costo.</b>{" "}
              Se vendieron {usd(summary.ventasSinCosto)} en paquetes sin costo cargado y su costo se está contando como $0. Carga su
              costo en el Catálogo (o edita la ganancia del pedido en Pedidos) para que el número sea exacto.
            </div>
          )}
          <BinanceCard s={summary} />
        </div>
      </div>

      {kind === "day" && registrosSection}
      {kind === "week" && weekDays.length === 7 && <WeekDaysTable days={weekDays} total={summary} />}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        <HistoryList
          title="Últimas 8 semanas"
          rows={history.weeks}
          selected={kind === "week" ? period : null}
          onPick={(i) => {
            setKind("week");
            setOffset(-i);
          }}
        />
        <HistoryList
          title="Últimos 6 meses"
          rows={history.months}
          selected={kind === "month" ? period : null}
          onPick={(i) => {
            setKind("month");
            setOffset(-i);
          }}
        />
      </div>

      {kind !== "day" && registrosSection}
      <GastosFijos fijos={g.fijos} disabled={!!g.missingTables} onChanged={g.refresh} />
    </div>
  );
}

function Row({ label, value, strong, muted, negative }: { label: React.ReactNode; value: number; strong?: boolean; muted?: boolean; negative?: boolean }) {
  return (
    <div className={clsx("flex items-start justify-between gap-3 py-1.5", strong && "border-t border-brand-border mt-1 pt-2.5")}>
      <span className={clsx("min-w-0 break-words", muted ? "text-brand-textMuted" : "", strong && "font-bold")}>{label}</span>
      <span
        className={clsx(
          "shrink-0 tabular-nums",
          strong ? "font-black text-base" : "font-semibold",
          strong && (value >= 0 ? "text-brand-green" : "text-red-400"),
          negative && !strong && "text-red-300"
        )}
      >
        {negative && value > 0 ? "−" : ""}
        {usd(value)}
      </span>
    </div>
  );
}

function Breakdown({ s }: { s: NetSummary }) {
  return (
    <div className={cardCls} data-testid="breakdown">
      <h2 className="font-bold text-sm mb-1">
        Ganancia neta · {s.period.kind === "day" ? s.period.label : s.period.kind === "week" ? "semana" : "mes"}
      </h2>
      <p className="text-[11px] text-brand-textMuted mb-3">{s.pedidos} pedidos confirmados en el período</p>
      <div className="text-sm">
        <Row label="Ventas (pedidos confirmados)" value={s.ventas} />
        <Row label="Costo de los paquetes" value={s.costoPaquetes} negative muted />
        <Row label="Ganancia bruta" value={s.gananciaBruta} strong />
        <Row
          label={
            <>
              Gastos fijos
              {s.period.kind === "week" && <span className="block text-[10px]">prorrateados por días</span>}
              {s.period.kind === "day" && <span className="block text-[10px]">del día (gasto mensual ÷ días del mes)</span>}
              {s.gastosFijosDetalle.map((f) => (
                <span key={f.serieId} className="block text-[10px]">
                  {f.nombre}: {usd(f.usd)}
                </span>
              ))}
            </>
          }
          value={s.gastosFijos}
          negative
          muted
        />
        <Row label="Comisiones de Binance" value={s.comisiones} negative muted />
        <Row label="Otros gastos" value={s.otrosGastos} negative muted />
        <Row label="Ganancia neta" value={s.gananciaNeta} strong />
        <div className="flex items-start justify-between gap-3 pt-1 text-brand-textMuted">
          <span className="min-w-0 break-words">{SALES_PCT_LABEL} (ganancia neta ÷ ventas)</span>
          <span className="shrink-0 font-semibold text-white tabular-nums">{s.ventas > 0 ? `${s.pct.toFixed(1)}%` : "—"}</span>
        </div>
      </div>
    </div>
  );
}

function BinanceCard({ s }: { s: NetSummary }) {
  const diff = s.binanceMetido - s.costoPaquetes;
  return (
    <div className={cardCls} data-testid="binance">
      <h2 className="font-bold text-sm mb-1">Control de Binance</h2>
      <p className="text-[11px] text-brand-textMuted mb-3 break-words">
        Compara lo que metiste en Binance con lo que costaron los paquetes que vendiste en este período. Esto no cambia la
        ganancia, es solo para revisar tu saldo.
      </p>
      <div className="text-sm">
        <Row label="Dinero metido en Binance" value={s.binanceMetido} />
        <Row label="Costo de los paquetes vendidos" value={s.costoPaquetes} muted />
        <div className="flex items-start justify-between gap-3 border-t border-brand-border mt-1 pt-2.5">
          <span className="min-w-0 font-bold">Diferencia</span>
          <span className={clsx("shrink-0 font-black tabular-nums", diff >= 0 ? "text-brand-green" : "text-red-400")}>{usd(diff)}</span>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-brand-textMuted break-words">
        {Math.abs(diff) < 0.005
          ? "Metiste justo lo que costaron los paquetes."
          : diff > 0
            ? `Metiste ${usd(diff)} más de lo que costaron los paquetes: ese dinero debería seguir como saldo en Binance.`
            : `Los paquetes costaron ${usd(-diff)} más de lo que metiste: salió de saldo que ya tenías o te falta cargar.`}
      </p>
    </div>
  );
}

// Los 7 días de la semana (lunes a domingo). En pantallas anchas es una tabla;
// en el celular, una tarjeta por día. La fila "Semana" es el total de la semana,
// que es exactamente la suma de los 7 días (mismo cálculo, día por día).
function WeekDaysTable({ days, total }: { days: NetSummary[]; total: NetSummary }) {
  const cols: { key: keyof NetSummary; label: string; neg?: boolean }[] = [
    { key: "ventas", label: "Ventas" },
    { key: "costoPaquetes", label: "Costo paquetes", neg: true },
    { key: "gananciaBruta", label: "Ganancia bruta" },
    { key: "gastosFijos", label: "Gastos fijos", neg: true },
    { key: "comisiones", label: "Comisiones", neg: true },
    { key: "otrosGastos", label: "Otros gastos", neg: true },
    { key: "gananciaNeta", label: "Ganancia neta" },
  ];
  const cell = (s: NetSummary, c: (typeof cols)[number]) => {
    const v = s[c.key] as number;
    return c.neg && v > 0 ? `−$${v.toFixed(2)}` : usd(v);
  };
  const todayK = dayKey(new Date());
  const rows = [...days, total];
  return (
    <section className={clsx(cardCls, "mb-6")} data-testid="week-days">
      <h2 className="font-bold text-sm mb-1">Día por día</h2>
      <p className="text-[11px] text-brand-textMuted mb-3 break-words">
        Gastos fijos del día = gasto mensual ÷ días del mes. La fila &quot;Semana&quot; es la suma de los 7 días.
      </p>
      {/* escritorio */}
      <div className="hidden md:block">
        <table className="w-full text-xs tabular-nums">
          <thead>
            <tr className="text-brand-textMuted">
              <th className="text-left font-semibold py-1.5 pr-2">Día</th>
              {cols.map((c) => (
                <th key={c.key} className="text-right font-semibold py-1.5 px-1">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => {
              const isTotal = i === 7;
              const future = !isTotal && dayKey(s.period.start) > todayK;
              return (
                <tr
                  key={isTotal ? "total" : s.period.start.toISOString()}
                  className={clsx("border-t border-brand-border", isTotal && "font-bold", future && "opacity-40")}
                >
                  <td className="py-1.5 pr-2 text-left">{isTotal ? "Semana" : s.period.label}</td>
                  {cols.map((c) => (
                    <td
                      key={c.key}
                      className={clsx(
                        "py-1.5 px-1 text-right",
                        c.key === "gananciaNeta" && ((s.gananciaNeta >= 0 ? "text-brand-green" : "text-red-400") + " font-semibold")
                      )}
                    >
                      {cell(s, c)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {/* celular */}
      <div className="md:hidden space-y-1.5">
        {rows.map((s, i) => {
          const isTotal = i === 7;
          const future = !isTotal && dayKey(s.period.start) > todayK;
          return (
            <details
              key={isTotal ? "total" : s.period.start.toISOString()}
              className={clsx("rounded-lg border bg-brand-surfaceLight px-3 py-2 text-xs", isTotal ? "border-brand-primary" : "border-brand-border", future && "opacity-40")}
            >
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-3">
                <span className="font-semibold">{isTotal ? "Semana (total)" : s.period.label}</span>
                <span className={clsx("ml-auto font-semibold tabular-nums", s.gananciaNeta >= 0 ? "text-brand-green" : "text-red-400")}>
                  {usd(s.gananciaNeta)}
                </span>
              </summary>
              <div className="mt-1.5 space-y-0.5 border-t border-brand-border pt-1.5">
                {cols.slice(0, 6).map((c) => (
                  <div key={c.key} className="flex justify-between gap-3">
                    <span className="text-brand-textMuted">{c.label}</span>
                    <span className="tabular-nums">{cell(s, c)}</span>
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

function HistoryList({ title, rows, selected, onPick }: { title: string; rows: NetSummary[]; selected: Period | null; onPick: (i: number) => void }) {
  return (
    <div className={cardCls}>
      <h2 className="font-bold text-sm mb-1">{title}</h2>
      <p className="text-[10px] text-brand-textMuted mb-2">Ganancia neta · {SALES_PCT_LABEL}</p>
      <div className="space-y-1">
        {rows.map((r, i) => {
          const active = selected && selected.start.getTime() === r.period.start.getTime();
          return (
            <button
              key={r.period.start.toISOString()}
              type="button"
              onClick={() => onPick(i)}
              className={clsx(
                "w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors",
                active ? "border-brand-primary bg-brand-primary/10" : "border-brand-border bg-brand-surfaceLight hover:border-brand-primary"
              )}
            >
              <span className="min-w-0 break-words font-semibold">
                {r.period.label}
                {r.paquetesSinCosto > 0 && <span className="ml-1 text-brand-gold" title="Hay paquetes sin costo">⚠</span>}
              </span>
              <span className="ml-auto whitespace-nowrap">
                <span className={clsx("font-semibold", r.gananciaNeta >= 0 ? "text-brand-green" : "text-red-400")}>{usd(r.gananciaNeta)}</span>
                <span className="text-brand-textMuted"> · {r.ventas > 0 ? `${r.pct.toFixed(1)}%` : "—"}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------- registros manuales ----------------

type Draft = { fecha: string; tipo: GastoTipo; monto: string; nota: string };
const emptyDraft = (fecha: string = dayKey(new Date())): Draft => ({ fecha, tipo: "binance_comision", monto: "", nota: "" });

function RegistroForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  disabled,
}: {
  initial: Draft;
  submitLabel: string;
  onSubmit: (d: Draft) => Promise<string | null>;
  onCancel?: () => void;
  disabled?: boolean;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const n = parseAmount(d.monto);
        if (n === null || n === 0) {
          setError("Escribe un monto mayor que 0, por ejemplo 12.50");
          return;
        }
        setBusy(true);
        setError(null);
        const err = await onSubmit({ ...d, monto: String(n) });
        setBusy(false);
        if (err) setError(err);
        else if (!onCancel) setD({ ...emptyDraft(), tipo: d.tipo, fecha: d.fecha });
      }}
      className="grid grid-cols-2 sm:grid-cols-[9rem_12rem_7rem_1fr_auto] gap-2 items-end"
    >
      <label className="min-w-0 text-[11px] text-brand-textMuted">
        Fecha
        <input type="date" required value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} className={inputCls} />
      </label>
      <label className="min-w-0 text-[11px] text-brand-textMuted">
        Tipo
        <select value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value as GastoTipo })} className={inputCls}>
          {(Object.keys(GASTO_TIPO_LABEL) as GastoTipo[]).map((t) => (
            <option key={t} value={t}>
              {GASTO_TIPO_LABEL[t]}
            </option>
          ))}
        </select>
      </label>
      <label className="min-w-0 text-[11px] text-brand-textMuted">
        Monto (USD)
        <input
          type="text"
          inputMode="decimal"
          placeholder="0.00"
          value={d.monto}
          onChange={(e) => setD({ ...d, monto: e.target.value })}
          className={inputCls}
        />
      </label>
      <label className="min-w-0 text-[11px] text-brand-textMuted col-span-2 sm:col-span-1">
        Nota
        <input type="text" maxLength={300} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} placeholder="Opcional" className={inputCls} />
      </label>
      <div className="col-span-2 sm:col-span-1 flex gap-2">
        <button type="submit" disabled={busy || disabled} className="flex-1 sm:flex-none rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-lg border border-brand-border px-3 py-2 text-sm text-brand-textMuted">
            Cancelar
          </button>
        )}
      </div>
      {d.tipo === "binance_deposito" && (
        <p className="col-span-2 sm:col-span-5 text-[11px] text-brand-textMuted">
          &quot;Dinero metido&quot; no es un gasto: no resta de la ganancia, solo sirve para el control de Binance.
        </p>
      )}
      {error && <p className="col-span-2 sm:col-span-5 text-[11px] text-red-400 break-words">{error}</p>}
    </form>
  );
}

function Registros({
  period,
  defaultDate,
  registros,
  disabled,
  onChanged,
}: {
  period: Period;
  defaultDate: string;
  registros: GastoRegistro[];
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const list = registrosInPeriod(registros, period);
  const toBody = (d: Draft) => ({ fecha: d.fecha, tipo: d.tipo, montoUsd: Number(d.monto), nota: d.nota });
  const periodName = period.kind === "day" ? "del día" : period.kind === "week" ? "de la semana" : "del mes";

  return (
    <section className={clsx(cardCls, "mb-6")} data-testid="registros">
      <h2 className="font-bold text-sm mb-1">{period.kind === "day" ? `Anotar gasto · ${period.label}` : "Registros manuales"}</h2>
      <p className="text-[11px] text-brand-textMuted mb-3 break-words">
        Anota las comisiones de Binance, otros gastos y el dinero que metiste en Binance. Puedes anotar varios el mismo día.
      </p>
      <RegistroForm initial={emptyDraft(defaultDate)} submitLabel="Agregar" disabled={disabled} onSubmit={async (d) => {
        const err = await gastosWrite("registros", "POST", toBody(d));
        if (!err) await onChanged();
        return err;
      }} />

      <h3 className="mt-5 mb-2 text-xs font-bold break-words">
        Registros {periodName}: {period.label} ({list.length})
      </h3>
      {list.length === 0 ? (
        <p className="text-xs text-brand-textMuted">No hay registros en este período.</p>
      ) : (
        <div className="space-y-1.5">
          {list.map((r) =>
            editing === r.id ? (
              <div key={r.id} className="rounded-lg border border-brand-primary bg-brand-surfaceLight p-3">
                <RegistroForm
                  initial={{ fecha: r.fecha, tipo: r.tipo, monto: r.montoUsd.toFixed(2), nota: r.nota ?? "" }}
                  submitLabel="Guardar"
                  onCancel={() => setEditing(null)}
                  onSubmit={async (d) => {
                    const err = await gastosWrite("registros", "PATCH", { id: r.id, ...toBody(d) });
                    if (!err) {
                      await onChanged();
                      setEditing(null);
                    }
                    return err;
                  }}
                />
              </div>
            ) : (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-brand-border bg-brand-surfaceLight px-3 py-2 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold break-words">
                    {GASTO_TIPO_LABEL[r.tipo]}{" "}
                    <span className="font-normal text-brand-textMuted whitespace-nowrap">· {fmtDay(r.fecha)}</span>
                  </div>
                  {r.nota && <div className="text-brand-textMuted break-words">{r.nota}</div>}
                </div>
                <div className="flex items-center gap-3 ml-auto">
                  <span className={clsx("font-semibold tabular-nums", r.tipo === "binance_deposito" ? "text-white" : "text-red-300")}>
                    {r.tipo === "binance_deposito" ? "" : "−"}
                    {usd(r.montoUsd)}
                  </span>
                  <button type="button" onClick={() => setEditing(r.id)} className="font-semibold text-brand-primary hover:underline">
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!confirm(`¿Borrar este registro de ${usd(r.montoUsd)}?`)) return;
                      const err = await gastosWrite(`registros?id=${r.id}`, "DELETE");
                      if (err) alert(err);
                      else await onChanged();
                    }}
                    className="font-semibold text-red-400 hover:underline"
                  >
                    Borrar
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </section>
  );
}

// ---------------- gastos fijos ----------------

function GastosFijos({ fijos, disabled, onChanged }: { fijos: GastoFijoVersion[]; disabled: boolean; onChanged: () => Promise<void> }) {
  const series = Array.from(groupSeries(fijos).entries());
  const [adding, setAdding] = useState(false);
  const today = dayKey(new Date());

  return (
    <section className={cardCls}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <h2 className="font-bold text-sm">Gastos fijos mensuales</h2>
        {!adding && (
          <button type="button" disabled={disabled} onClick={() => setAdding(true)} className="text-xs font-semibold text-brand-primary hover:underline disabled:opacity-50">
            + Agregar gasto fijo
          </button>
        )}
      </div>
      <p className="text-[11px] text-brand-textMuted mb-3 break-words">
        Se cobran cada mes. Si cambias el monto o lo pausas, el cambio cuenta desde la fecha que elijas: los meses anteriores
        conservan el monto que tenían.
      </p>
      {adding && (
        <FijoForm
          withName
          submitLabel="Agregar"
          initial={{ nombre: "", monto: "", fecha: today }}
          onCancel={() => setAdding(false)}
          onSubmit={async (f) => {
            const err = await gastosWrite("fijos", "POST", { nombre: f.nombre, montoUsd: Number(f.monto), fechaInicio: f.fecha });
            if (!err) {
              await onChanged();
              setAdding(false);
            }
            return err;
          }}
        />
      )}
      {series.length === 0 ? (
        <p className="text-xs text-brand-textMuted">No hay gastos fijos.</p>
      ) : (
        <div className="space-y-2">
          {series.map(([serieId, versions]) => (
            <FijoItem key={serieId} serieId={serieId} versions={versions} onChanged={onChanged} />
          ))}
        </div>
      )}
    </section>
  );
}

type FijoDraft = { nombre: string; monto: string; fecha: string };

function FijoForm({
  initial,
  withName,
  withAmount = true,
  submitLabel,
  onSubmit,
  onCancel,
  hint,
}: {
  initial: FijoDraft;
  withName?: boolean;
  withAmount?: boolean;
  submitLabel: string;
  onSubmit: (f: FijoDraft) => Promise<string | null>;
  onCancel: () => void;
  hint?: string;
}) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const n = withAmount ? parseAmount(f.monto) : 0;
        if (n === null) {
          setError("Escribe un monto, por ejemplo 20");
          return;
        }
        if (withName && !f.nombre.trim()) {
          setError("Escribe un nombre");
          return;
        }
        setBusy(true);
        setError(null);
        const err = await onSubmit({ ...f, monto: String(n) });
        setBusy(false);
        if (err) setError(err);
      }}
      className="mb-3 grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-2 rounded-lg border border-brand-border bg-brand-bg p-3"
    >
      {withName && (
        <label className="col-span-2 min-w-0 text-[11px] text-brand-textMuted sm:w-56">
          Nombre
          <input value={f.nombre} maxLength={80} onChange={(e) => setF({ ...f, nombre: e.target.value })} className={inputCls} />
        </label>
      )}
      {withAmount && (
        <label className="min-w-0 text-[11px] text-brand-textMuted sm:w-28">
          Monto al mes
          <input type="text" inputMode="decimal" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} className={inputCls} />
        </label>
      )}
      <label className="min-w-0 text-[11px] text-brand-textMuted sm:w-40">
        Desde
        <input type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} className={inputCls} />
      </label>
      <div className="col-span-2 flex gap-2">
        <button type="submit" disabled={busy} className="rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="rounded-lg border border-brand-border px-3 py-2 text-sm text-brand-textMuted">
          Cancelar
        </button>
      </div>
      {hint && <p className="col-span-2 basis-full text-[11px] text-brand-textMuted break-words">{hint}</p>}
      {error && <p className="col-span-2 basis-full text-[11px] text-red-400 break-words">{error}</p>}
    </form>
  );
}

function FijoItem({ serieId, versions, onChanged }: { serieId: string; versions: GastoFijoVersion[]; onChanged: () => Promise<void> }) {
  const today = dayKey(new Date());
  const current = [...versions].reverse().find((v) => v.fechaInicio <= today) ?? null;
  const upcoming = versions.filter((v) => v.fechaInicio > today);
  const last = versions[versions.length - 1];
  const nombre = last.nombre;
  const [mode, setMode] = useState<null | "amount" | "pause" | "resume" | "rename">(null);
  const [showHistory, setShowHistory] = useState(false);
  const activeNow = current?.activo ?? false;
  const refMonto = (current ?? last).montoUsd;

  const addVersion = async (montoUsd: number, fechaInicio: string, activo: boolean) => {
    const err = await gastosWrite("fijos", "POST", { serieId, montoUsd, fechaInicio, activo });
    if (!err) {
      await onChanged();
      setMode(null);
    }
    return err;
  };

  return (
    <div className="rounded-lg border border-brand-border bg-brand-surfaceLight px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <div className="font-semibold break-words">
            {nombre}{" "}
            {!activeNow && <span className="rounded border border-brand-border px-1 text-[10px] font-normal text-brand-textMuted">pausado</span>}
          </div>
          <div className="text-brand-textMuted break-words">
            {current
              ? activeNow
                ? `${`$${current.montoUsd.toFixed(2)}`} al mes desde ${fmtDay(current.fechaInicio)}`
                : `Pausado desde ${fmtDay(current.fechaInicio)}`
              : `Empieza el ${fmtDay(versions[0].fechaInicio)}`}
            {upcoming.map((u) => (
              <span key={u.id} className="block text-brand-gold">
                Desde {fmtDay(u.fechaInicio)}: {u.activo ? `$${u.montoUsd.toFixed(2)} al mes` : "pausado"}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 ml-auto font-semibold">
          <button type="button" onClick={() => setMode("amount")} className="text-brand-primary hover:underline">
            Cambiar monto
          </button>
          {activeNow ? (
            <button type="button" onClick={() => setMode("pause")} className="text-brand-gold hover:underline">
              Pausar
            </button>
          ) : (
            <button type="button" onClick={() => setMode("resume")} className="text-brand-green hover:underline">
              Reanudar
            </button>
          )}
          <button type="button" onClick={() => setMode("rename")} className="text-brand-textMuted hover:underline">
            Renombrar
          </button>
          <button type="button" onClick={() => setShowHistory((v) => !v)} className="text-brand-textMuted hover:underline">
            Historial
          </button>
        </div>
      </div>

      {mode && (
        <div className="mt-2">
          {mode === "amount" && (
            <FijoForm
              submitLabel="Guardar"
              initial={{ nombre, monto: refMonto.toFixed(2), fecha: today }}
              hint="El monto nuevo cuenta desde la fecha elegida. Lo anterior no cambia."
              onCancel={() => setMode(null)}
              onSubmit={(f) => addVersion(Number(f.monto), f.fecha, true)}
            />
          )}
          {(mode === "pause" || mode === "resume") && (
            <FijoForm
              withAmount={mode === "resume"}
              submitLabel={mode === "pause" ? "Pausar" : "Reanudar"}
              initial={{ nombre, monto: refMonto.toFixed(2), fecha: today }}
              hint={mode === "pause" ? "Desde esa fecha deja de contarse. Los días anteriores sí se cuentan." : "Vuelve a contarse desde esa fecha."}
              onCancel={() => setMode(null)}
              onSubmit={(f) => addVersion(mode === "pause" ? refMonto : Number(f.monto), f.fecha, mode === "resume")}
            />
          )}
          {mode === "rename" && (
            <RenameForm
              initial={nombre}
              onCancel={() => setMode(null)}
              onSubmit={async (n) => {
                const err = await gastosWrite("fijos", "PATCH", { serieId, nombre: n });
                if (!err) {
                  await onChanged();
                  setMode(null);
                }
                return err;
              }}
            />
          )}
        </div>
      )}

      {showHistory && (
        <div className="mt-2 space-y-1 border-t border-brand-border pt-2">
          {[...versions].reverse().map((v) => (
            <div key={v.id} className="flex flex-wrap items-center justify-between gap-x-3 text-[11px]">
              <span className="min-w-0 break-words text-brand-textMuted">
                Desde {fmtDay(v.fechaInicio)}: {v.activo ? `$${v.montoUsd.toFixed(2)} al mes` : "pausado"}
              </span>
              {versions.length > 1 && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!confirm("¿Borrar este cambio? Úsalo solo para corregir un cambio mal cargado: recalcula los meses desde esa fecha.")) return;
                    const err = await gastosWrite(`fijos?versionId=${v.id}`, "DELETE");
                    if (err) alert(err);
                    else await onChanged();
                  }}
                  className="font-semibold text-red-400 hover:underline"
                >
                  Borrar cambio
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={async () => {
              if (!confirm(`¿Borrar "${nombre}" con todo su historial? Esto cambia la ganancia neta de los meses pasados. Si solo dejaste de pagarlo, usa "Pausar".`)) return;
              const err = await gastosWrite(`fijos?serieId=${serieId}`, "DELETE");
              if (err) alert(err);
              else await onChanged();
            }}
            className="mt-1 text-[11px] font-semibold text-red-400 hover:underline"
          >
            Borrar gasto completo
          </button>
        </div>
      )}
    </div>
  );
}

function RenameForm({ initial, onSubmit, onCancel }: { initial: string; onSubmit: (n: string) => Promise<string | null>; onCancel: () => void }) {
  const [n, setN] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!n.trim()) return setError("Escribe un nombre");
        const err = await onSubmit(n.trim());
        if (err) setError(err);
      }}
      className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-brand-border bg-brand-bg p-3"
    >
      <label className="min-w-0 flex-1 text-[11px] text-brand-textMuted">
        Nombre
        <input value={n} maxLength={80} onChange={(e) => setN(e.target.value)} className={inputCls} />
      </label>
      <button type="submit" className="rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white">
        Guardar
      </button>
      <button type="button" onClick={onCancel} className="rounded-lg border border-brand-border px-3 py-2 text-sm text-brand-textMuted">
        Cancelar
      </button>
      {error && <p className="basis-full text-[11px] text-red-400">{error}</p>}
    </form>
  );
}
