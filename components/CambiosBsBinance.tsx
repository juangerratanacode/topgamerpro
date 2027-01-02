"use client";

// "Pasar Bs a Binance": cada cambio de bolívares a dólares en Binance.
// - Resumen: bloque plegable (cerrado por defecto) con el formulario y los cambios de hoy.
// - Gastos: solo el resumen del período y un enlace al formulario del Resumen.
// - Los saldos estimados se mueven solos: Bs baja (Bs que salieron + comisión del
//   banco) y Binance sube (dólares recibidos).
// - La tasa de comparación (tasa de la tienda) no se escribe: se calcula sola
//   (ver tasaTienda en lib/saldos.ts) y se guarda como tasa_panel. El costo del cambio
//   (valor a esa tasa − dólares recibidos) y la comisión del banco en $ restan de la
//   ganancia neta en su propia línea ("Costo del cambio Bs → USD"). Si dio ganancia, suma.
import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { formatBs } from "@/lib/bolivares";
import { useCurrency } from "@/lib/currencyStore";
import { dayKey, type Period } from "@/lib/netProfit";
import type { StoredOrder } from "@/lib/ordersStore";
import { calcCambio, parseBs, parseUsd, resumenCambios, tasaCambio, tasaTienda, type CambioBs } from "@/lib/saldos";
import { saldosWrite } from "@/lib/saldosStore";
import InfoTip from "./InfoTip";

export const fieldCls = "block min-w-0 text-xs font-semibold text-brand-textMuted";
export const inputCls = "mt-1 block w-full min-w-0 min-h-[44px] bg-brand-bg border border-brand-border rounded-lg px-3 py-2 text-base sm:text-sm text-white";
// iPhone (Safari) le da al input de fecha un ancho propio y se sale de la pantalla:
// sin apariencia nativa, ancho 100% y min-width 0 queda igual de ancho que los demás campos.
export const dateInputCls = inputCls + " max-w-full box-border appearance-none [-webkit-appearance:none] text-left [&::-webkit-date-and-time-value]:text-left [&::-webkit-date-and-time-value]:min-h-[1.5em]";
const btn = "min-h-[44px] rounded-lg border border-brand-border px-3 whitespace-nowrap";

const pad = (n: number) => String(n).padStart(2, "0");
// "YYYY-MM-DDTHH:mm" en hora local (lo que usa <input type="datetime-local">).
export const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
// Lo contrario, armando la fecha a mano (Safari viejo leía el texto como UTC).
export function fromLocalInput(v: string): Date | null {
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return Number.isNaN(d.getTime()) ? null : d;
}
const fmtWhen = (c: CambioBs) =>
  c.fechaHora
    ? new Date(c.fechaHora).toLocaleString("es-VE", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : new Date(c.fecha + "T12:00:00").toLocaleDateString("es-VE", { day: "numeric", month: "short", year: "numeric" });
const num2 = (n: number) => n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num1 = (n: number) => n.toLocaleString("es-VE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
// Resultado del cambio (lo que pasa en la ganancia): positivo = perdiste, negativo = ganaste.
const resultado = (n: number) => (Math.abs(n) < 0.005 ? "sin diferencia" : n > 0 ? `perdiste $${n.toFixed(2)}` : `ganaste $${(-n).toFixed(2)}`);
const costoTxt = (n: number) => (Math.abs(n) < 0.005 ? "$0.00" : n > 0 ? `−$${n.toFixed(2)}` : `+$${(-n).toFixed(2)}`);
const costoCls = (n: number) => (Math.abs(n) < 0.005 ? "text-white" : n > 0 ? "text-red-300" : "text-brand-green");

type Draft = { fechaHora: string; bs: string; comision: string; usd: string; nota: string; referencia: string };
type Body = {
  fecha: string;
  fechaHora: string;
  bsEnviados: number;
  comisionBs: number;
  usdRecibidos: number;
  tasaPanel: number;
  referencia: string;
  nota: string;
};

function CambioForm({
  initial,
  submitLabel,
  tasaFija,
  tasaPara,
  onSubmit,
  onCancel,
  disabled,
}: {
  initial: Draft;
  submitLabel: string;
  tasaFija?: number | null; // al editar: la tasa con la que se guardó
  tasaPara: (when: Date) => number; // tasa de la tienda calculada para ese momento
  onSubmit: (b: Body) => Promise<string | null>;
  onCancel?: () => void;
  disabled?: boolean;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [more, setMore] = useState(!!(initial.nota || (initial.comision && initial.comision !== "0")));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [d]);

  const when = fromLocalInput(d.fechaHora);
  const bs = parseBs(d.bs);
  const com = d.comision.trim() === "" ? 0 : parseBs(d.comision);
  const usdN = parseUsd(d.usd);
  const tasa = tasaFija && tasaFija > 0 ? tasaFija : when ? tasaPara(when) : 0;
  const calc = bs && usdN && tasa > 0 && com !== null ? calcCambio(bs, com, usdN, tasa) : null;

  return (
    <form
      className="flex flex-col gap-3"
      data-testid="cambio-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!when) return setError("Elige la fecha y la hora");
        if (!bs) return setError("Escribe los Bs, por ejemplo 50.000");
        if (com === null) return setError("La comisión debe ser un número");
        if (!usdN) return setError("Escribe los dólares, por ejemplo 45.60");
        if (!(tasa > 0)) return setError("Todavía no carga la tasa de la tienda");
        setBusy(true);
        const err = await onSubmit({
          fecha: d.fechaHora.slice(0, 10),
          fechaHora: when.toISOString(),
          bsEnviados: bs,
          comisionBs: com,
          usdRecibidos: usdN,
          tasaPanel: tasa,
          referencia: d.referencia,
          nota: d.nota,
        });
        setBusy(false);
        if (err) setError(err);
        else if (!onCancel) {
          setD({ fechaHora: toLocalInput(new Date()), bs: "", comision: "0", usd: "", nota: "", referencia: "" });
          setMore(false);
        }
      }}
    >
      <label className={fieldCls}>
        Fecha y hora
        <input type="datetime-local" required value={d.fechaHora} onChange={(e) => setD({ ...d, fechaHora: e.target.value })} className={dateInputCls} />
      </label>
      <label className={fieldCls}>
        Bs que salieron del banco
        <input type="text" inputMode="decimal" placeholder="50.000,00" value={d.bs} onChange={(e) => setD({ ...d, bs: e.target.value })} className={inputCls} />
      </label>
      <label className={fieldCls}>
        Dólares recibidos en Binance (neto)
        <input type="text" inputMode="decimal" placeholder="45.60" value={d.usd} onChange={(e) => setD({ ...d, usd: e.target.value })} className={inputCls} />
      </label>
      {more ? (
        <>
          <label className={fieldCls}>
            Comisión del banco en Bs (opcional)
            <input type="text" inputMode="decimal" placeholder="0" value={d.comision} onChange={(e) => setD({ ...d, comision: e.target.value })} className={inputCls} />
          </label>
          <label className={fieldCls}>
            Nota (opcional)
            <input type="text" maxLength={300} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} className={inputCls} />
          </label>
        </>
      ) : (
        <button type="button" onClick={() => setMore(true)} className="min-h-[44px] self-start text-xs font-semibold text-brand-primary hover:underline">
          Más opciones
        </button>
      )}

      <p className="rounded-lg bg-brand-bg px-3 py-2 text-sm break-words" data-testid="cambio-calc">
        {calc ? (
          <>
            <span className="font-semibold text-white tabular-nums">Tasa {num1(calc.tasaConseguida)}</span>
            <span className="text-brand-textMuted"> · </span>
            <span className={clsx("font-semibold", costoCls(calc.restaDeGanancia))}>{resultado(calc.restaDeGanancia)}</span>
            <InfoTip
              label="¿Comparado con qué?"
              testId="cambio-calc-info"
              text={`Comparado con la tasa de tu tienda (${num2(tasa)}): ${resultado(calc.restaDeGanancia)}${calc.comisionUsd > 0 ? ", con la comisión del banco" : ""}.`}
            />
          </>
        ) : (
          <span className="text-brand-textMuted">Tasa — · resultado —</span>
        )}
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy || disabled}
          className="min-h-[44px] flex-1 rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? "Guardando…" : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="min-h-[44px] flex-1 rounded-lg border border-brand-border px-4 py-2 text-sm text-brand-textMuted">
            Cancelar
          </button>
        )}
      </div>
      {error && <p className="text-xs text-red-400 break-words">{error}</p>}
    </form>
  );
}

const draftFrom = (c: CambioBs): Draft => ({
  fechaHora: c.fechaHora ? toLocalInput(new Date(c.fechaHora)) : `${c.fecha}T12:00`,
  bs: num2(c.bsEnviados),
  comision: c.comisionBs ? num2(c.comisionBs) : "0",
  usd: c.usdRecibidos.toFixed(2),
  nota: c.nota ?? "",
  referencia: c.referencia ?? "", // ya no se muestra, pero no se pierde al editar
});

// Resumen: bloque plegable "Pasar Bs a Binance" con el formulario y los cambios de hoy.
export default function PasarBsBinance({
  cambios,
  orders,
  disabled,
  missingTables,
  onChanged,
  className,
}: {
  cambios: CambioBs[];
  orders: StoredOrder[];
  disabled: boolean;
  missingTables: boolean;
  onChanged: () => Promise<void>;
  className?: string;
}) {
  const { rates } = useCurrency();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  // Desde Gastos ("Anotar un cambio") se llega con #pasar-bs: se abre solo.
  useEffect(() => {
    if (window.location.hash === "#pasar-bs") {
      setOpen(true);
      requestAnimationFrame(() => document.getElementById("pasar-bs")?.scrollIntoView({ block: "start" }));
    }
  }, []);
  const hoy = dayKey(new Date());
  const deHoy = cambios.filter((c) => c.fecha === hoy);
  const tasaPara = (excludeId?: string) => (when: Date) => tasaTienda(orders, cambios, when, rates.VES, excludeId).tasa;

  return (
    <section id="pasar-bs" className={clsx("min-w-0 scroll-mt-4 bg-brand-surface border border-brand-border rounded-2xl p-4 sm:p-5", className)} data-testid="cambios-bs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left text-sm font-bold"
      >
        <span>Pasar Bs a Binance</span>
        <span aria-hidden className={clsx("text-brand-textMuted transition-transform", open && "rotate-180")}>
          ▾
        </span>
      </button>
      {open && (
        <div className="mt-3">
          {missingTables && <p className="mb-3 text-xs text-brand-gold break-words">Falta correr scripts/saldos.sql en Supabase.</p>}
          <CambioForm
            initial={{ fechaHora: toLocalInput(new Date()), bs: "", comision: "0", usd: "", nota: "", referencia: "" }}
            submitLabel="Agregar"
            tasaPara={tasaPara()}
            disabled={disabled}
            onSubmit={async (b) => {
              const err = await saldosWrite("cambios", "POST", b);
              if (!err) await onChanged();
              return err;
            }}
          />
          <h3 className="mt-5 mb-2 text-xs font-bold">Cambios de hoy ({deHoy.length})</h3>
          {deHoy.length === 0 ? (
            <p className="text-xs text-brand-textMuted">Ninguno.</p>
          ) : (
            <div className="space-y-1.5">
              {deHoy.map((c) =>
                editing === c.id ? (
                  <div key={c.id} className="rounded-lg border border-brand-primary bg-brand-surfaceLight p-3">
                    <CambioForm
                      initial={draftFrom(c)}
                      submitLabel="Guardar"
                      tasaFija={c.tasaPanel}
                      tasaPara={tasaPara(c.id)}
                      onCancel={() => setEditing(null)}
                      onSubmit={async (b) => {
                        const err = await saldosWrite("cambios", "PATCH", { id: c.id, ...b });
                        if (!err) {
                          await onChanged();
                          setEditing(null);
                        }
                        return err;
                      }}
                    />
                  </div>
                ) : (
                  <div key={c.id} className="rounded-lg border border-brand-border bg-brand-surfaceLight p-3 text-xs" data-testid="cambio-item">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className="min-w-0 font-semibold break-words">{fmtWhen(c)}</span>
                      <span className="shrink-0 text-base font-bold tabular-nums text-white">${c.usdRecibidos.toFixed(2)}</span>
                    </div>
                    <div className="mt-0.5 text-brand-textMuted break-words">
                      {formatBs(c.bsEnviados)} · tasa {num1(tasaCambio(c))}
                      {c.tasaPanel ? (
                        <>
                          {" · "}
                          <span className={clsx("font-semibold", costoCls((c.costoCambioUsd ?? 0) + (c.comisionUsd ?? 0)))}>
                            {resultado((c.costoCambioUsd ?? 0) + (c.comisionUsd ?? 0))}
                          </span>
                        </>
                      ) : null}
                    </div>
                    {c.nota && <div className="mt-0.5 text-brand-textMuted break-words">{c.nota}</div>}
                    <div className="mt-2 flex flex-wrap gap-2 font-semibold">
                      <button type="button" onClick={() => setEditing(c.id)} className={clsx(btn, "text-brand-primary")}>
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!confirm(`¿Borrar este cambio de ${formatBs(c.bsEnviados)}?`)) return;
                          const err = await saldosWrite(`cambios?id=${c.id}`, "DELETE");
                          if (err) alert(err);
                          else await onChanged();
                        }}
                        className={clsx(btn, "text-red-400")}
                      >
                        Borrar
                      </button>
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// Gastos: resumen de los cambios del período y enlace al formulario del Resumen.
export function CambiosResumen({ cambios, period, missingTables }: { cambios: CambioBs[]; period: Period; missingTables: boolean }) {
  const r = resumenCambios(cambios, dayKey(period.start), dayKey(period.end));
  const periodName = period.kind === "day" ? "del día" : period.kind === "week" ? "de la semana" : "del mes";
  return (
    <section className="min-w-0 bg-brand-surface border border-brand-border rounded-2xl p-4 sm:p-5 mb-6" data-testid="cambios-resumen">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="min-w-0 text-sm font-bold break-words">
          Cambios Bs → Binance {periodName} ({r.n})
        </h2>
        <Link href="/staffgate7d3k#pasar-bs" className="inline-flex min-h-[44px] items-center text-xs font-semibold text-brand-primary hover:underline" data-testid="anotar-cambio">
          Anotar un cambio
        </Link>
      </div>
      {missingTables && <p className="mb-2 text-xs text-brand-gold break-words">Falta correr scripts/saldos.sql en Supabase.</p>}
      {r.n === 0 ? (
        <p className="text-xs text-brand-textMuted">Sin cambios.</p>
      ) : (
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2 text-xs">
          <div className="min-w-0">
            <div className="text-brand-textMuted">Bs cambiados</div>
            <div className="font-bold text-white tabular-nums break-words">{formatBs(r.bs)}</div>
            {r.comisionBs > 0 && <div className="text-[11px] text-brand-textMuted break-words">+ comisión {formatBs(r.comisionBs)}</div>}
          </div>
          <div className="min-w-0">
            <div className="text-brand-textMuted">Dólares recibidos</div>
            <div className="font-bold text-white tabular-nums">${r.usd.toFixed(2)}</div>
          </div>
          <div className="min-w-0">
            <div className="text-brand-textMuted">Tasa promedio</div>
            <div className="font-bold text-white tabular-nums">{num2(r.tasaPromedio)}</div>
          </div>
          <div className="min-w-0">
            <div className="text-brand-textMuted">Costo del cambio</div>
            <div className={clsx("font-bold tabular-nums", costoCls(r.costo))}>{costoTxt(r.costo)}</div>
          </div>
        </div>
      )}
    </section>
  );
}
