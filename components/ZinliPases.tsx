"use client";

// "Pasar de Binance a Zinli" y "Pagos con Zinli".
// - Pase: Binance estimado baja (enviados + comisión de retiro), Zinli sube (recibidos).
//   El costo (enviados − recibidos + comisión) resta de la ganancia neta en su propia
//   línea ("Costo de pasar a Zinli").
// - Pago con Zinli (Vercel, Supabase, proveedor…): baja Zinli estimado pero NO resta
//   de la ganancia neta, igual que los gastos fijos.
import { useEffect, useState } from "react";
import clsx from "clsx";
import { dayKey, type Period } from "@/lib/netProfit";
import { calcPase, parseUsd, resumenPagosZinli, resumenPases, type PagoZinli, type PaseZinli } from "@/lib/saldos";
import { saldosWrite } from "@/lib/saldosStore";
import { dateInputCls, fieldCls, fromLocalInput, inputCls, toLocalInput } from "./CambiosBsBinance";

const btn = "min-h-[44px] rounded-lg border border-brand-border px-3 whitespace-nowrap";
const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toFixed(2)}`;
// Costo: positivo resta (rojo); si diera negativo (llegó más de lo enviado) suma.
const costoTxt = (n: number) => (Math.abs(n) < 0.005 ? "$0.00" : n > 0 ? `−$${n.toFixed(2)}` : `+$${(-n).toFixed(2)}`);
const costoCls = (n: number) => (Math.abs(n) < 0.005 ? "text-white" : n > 0 ? "text-red-300" : "text-brand-green");
const fmtWhen = (x: { fecha: string; fechaHora: string | null }) =>
  x.fechaHora
    ? new Date(x.fechaHora).toLocaleString("es-VE", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })
    : new Date(x.fecha + "T12:00:00").toLocaleDateString("es-VE", { day: "numeric", month: "short", year: "numeric" });

function Buttons({ busy, disabled, submitLabel, onCancel }: { busy: boolean; disabled?: boolean; submitLabel: string; onCancel?: () => void }) {
  return (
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
  );
}

// ---------- pase de Binance a Zinli ----------

type PaseDraft = { fechaHora: string; enviados: string; recibidos: string; comision: string; referencia: string; nota: string };
type PaseBody = {
  fecha: string;
  fechaHora: string;
  usdEnviados: number;
  usdRecibidos: number;
  comisionBinance: number;
  referencia: string;
  nota: string;
};
const emptyPase = (): PaseDraft => ({ fechaHora: toLocalInput(new Date()), enviados: "", recibidos: "", comision: "0", referencia: "", nota: "" });
const paseDraftFrom = (x: PaseZinli): PaseDraft => ({
  fechaHora: toLocalInput(new Date(x.fechaHora)),
  enviados: x.usdEnviados.toFixed(2),
  recibidos: x.usdRecibidos.toFixed(2),
  comision: x.comisionBinance ? x.comisionBinance.toFixed(2) : "0",
  referencia: x.referencia ?? "",
  nota: x.nota ?? "",
});

function PaseForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  disabled,
}: {
  initial: PaseDraft;
  submitLabel: string;
  onSubmit: (b: PaseBody) => Promise<string | null>;
  onCancel?: () => void;
  disabled?: boolean;
}) {
  const [d, setD] = useState<PaseDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [d]);

  const env = parseUsd(d.enviados);
  const rec = parseUsd(d.recibidos);
  const com = d.comision.trim() === "" ? 0 : parseUsd(d.comision);
  const calc = env && rec && com !== null ? calcPase(env, rec, com) : null;

  return (
    <form
      className="flex flex-col gap-3"
      data-testid="pase-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const when = fromLocalInput(d.fechaHora);
        if (!when) return setError("Elige la fecha y la hora del pase");
        if (!env) return setError("Escribe los dólares enviados desde Binance, por ejemplo 100");
        if (!rec) return setError("Escribe los dólares que llegaron a Zinli, por ejemplo 99");
        if (com === null) return setError("La comisión de Binance debe ser un número (0 si no hubo)");
        setBusy(true);
        const err = await onSubmit({
          fecha: d.fechaHora.slice(0, 10),
          fechaHora: when.toISOString(),
          usdEnviados: env,
          usdRecibidos: rec,
          comisionBinance: com,
          referencia: d.referencia,
          nota: d.nota,
        });
        setBusy(false);
        if (err) setError(err);
        else if (!onCancel) setD(emptyPase());
      }}
    >
      <label className={fieldCls}>
        Fecha y hora
        <input type="datetime-local" required value={d.fechaHora} onChange={(e) => setD({ ...d, fechaHora: e.target.value })} className={dateInputCls} />
      </label>
      <label className={fieldCls}>
        USDT (o dólares) enviados desde Binance
        <input type="text" inputMode="decimal" placeholder="100.00" value={d.enviados} onChange={(e) => setD({ ...d, enviados: e.target.value })} className={inputCls} />
      </label>
      <label className={fieldCls}>
        Dólares recibidos en Zinli (neto)
        <input type="text" inputMode="decimal" placeholder="99.00" value={d.recibidos} onChange={(e) => setD({ ...d, recibidos: e.target.value })} className={inputCls} />
      </label>
      <label className={fieldCls}>
        Comisión de Binance por el retiro (opcional, USD)
        <input type="text" inputMode="decimal" placeholder="0" value={d.comision} onChange={(e) => setD({ ...d, comision: e.target.value })} className={inputCls} />
        <span className="mt-1 block font-normal text-[11px]">Solo si Binance la cobró aparte. Si ya va dentro de lo enviado, déjala en 0.</span>
      </label>
      <label className={fieldCls}>
        Número de operación o referencia (opcional)
        <input type="text" maxLength={120} value={d.referencia} onChange={(e) => setD({ ...d, referencia: e.target.value })} className={inputCls} />
      </label>
      <label className={fieldCls}>
        Nota (opcional)
        <input type="text" maxLength={300} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} className={inputCls} />
      </label>

      <div className="rounded-lg bg-brand-bg px-3 py-2 text-sm" data-testid="pase-calc">
        {calc && env && rec ? (
          <div className="space-y-1">
            <div className="flex flex-wrap justify-between gap-x-3">
              <span className="text-brand-textMuted">Sale de Binance</span>
              <span className="font-semibold text-white tabular-nums">${calc.saleDeBinance.toFixed(2)}</span>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <span className="text-brand-textMuted">Llega a Zinli</span>
              <span className="font-semibold text-white tabular-nums">${rec.toFixed(2)}</span>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <span className="text-brand-textMuted">Costo de pasar a Zinli</span>
              <span className={clsx("font-bold tabular-nums", costoCls(calc.costoUsd))}>{costoTxt(calc.costoUsd)}</span>
            </div>
            <p className="pt-1 text-[11px] text-brand-textMuted break-words">
              Costo = enviados − recibidos{com ? " + comisión de Binance" : ""}. Es lo que se quedó en el camino y resta de la ganancia neta.
            </p>
          </div>
        ) : (
          <span className="text-brand-textMuted">Escribe lo enviado y lo recibido para ver el costo.</span>
        )}
      </div>

      <Buttons busy={busy} disabled={disabled} submitLabel={submitLabel} onCancel={onCancel} />
      {error && <p className="text-xs text-red-400 break-words">{error}</p>}
    </form>
  );
}

// ---------- pago con Zinli ----------

type PagoDraft = { fechaHora: string; monto: string; nota: string };
type PagoBody = { fecha: string; fechaHora: string; montoUsd: number; nota: string };
const emptyPago = (): PagoDraft => ({ fechaHora: toLocalInput(new Date()), monto: "", nota: "" });

function PagoForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  disabled,
}: {
  initial: PagoDraft;
  submitLabel: string;
  onSubmit: (b: PagoBody) => Promise<string | null>;
  onCancel?: () => void;
  disabled?: boolean;
}) {
  const [d, setD] = useState<PagoDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [d]);
  return (
    <form
      className="flex flex-col gap-3"
      data-testid="pago-zinli-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const when = fromLocalInput(d.fechaHora);
        const monto = parseUsd(d.monto);
        if (!when) return setError("Elige la fecha y la hora del pago");
        if (!monto) return setError("Escribe los dólares pagados, por ejemplo 20");
        if (!d.nota.trim()) return setError("Escribe qué pagaste (por ejemplo Vercel)");
        setBusy(true);
        const err = await onSubmit({ fecha: d.fechaHora.slice(0, 10), fechaHora: when.toISOString(), montoUsd: monto, nota: d.nota });
        setBusy(false);
        if (err) setError(err);
        else if (!onCancel) setD(emptyPago());
      }}
    >
      <label className={fieldCls}>
        Fecha y hora
        <input type="datetime-local" required value={d.fechaHora} onChange={(e) => setD({ ...d, fechaHora: e.target.value })} className={dateInputCls} />
      </label>
      <label className={fieldCls}>
        Dólares pagados con Zinli
        <input type="text" inputMode="decimal" placeholder="20.00" value={d.monto} onChange={(e) => setD({ ...d, monto: e.target.value })} className={inputCls} />
      </label>
      <label className={fieldCls}>
        ¿Qué pagaste?
        <input
          type="text"
          maxLength={300}
          placeholder="Vercel, Supabase, proveedor…"
          value={d.nota}
          onChange={(e) => setD({ ...d, nota: e.target.value })}
          className={inputCls}
        />
      </label>
      <Buttons busy={busy} disabled={disabled} submitLabel={submitLabel} onCancel={onCancel} />
      {error && <p className="text-xs text-red-400 break-words">{error}</p>}
    </form>
  );
}

// ---------- sección ----------

export default function ZinliPases({
  pases,
  pagos,
  period,
  disabled,
  missingTables,
  onChanged,
}: {
  pases: PaseZinli[];
  pagos: PagoZinli[];
  period: Period;
  disabled: boolean;
  missingTables: boolean;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const desde = dayKey(period.start);
  const hasta = dayKey(period.end);
  const r = resumenPases(pases, desde, hasta);
  const rp = resumenPagosZinli(pagos, desde, hasta);
  const periodName = period.kind === "day" ? "del día" : period.kind === "week" ? "de la semana" : "del mes";

  const del = async (tipo: "pase" | "pago", id: string, what: string) => {
    if (!confirm(`¿Borrar ${what}?`)) return;
    const err = await saldosWrite(`zinli?tipo=${tipo}&id=${id}`, "DELETE");
    if (err) alert(err);
    else await onChanged();
  };

  return (
    <section className="min-w-0 bg-brand-surface border border-brand-border rounded-2xl p-4 sm:p-5 mb-6" data-testid="zinli">
      <h2 className="font-bold text-sm mb-1">Pasar de Binance a Zinli</h2>
      <p className="text-[11px] text-brand-textMuted mb-3 break-words">
        Anota cada pase. Binance baja en lo enviado (y la comisión de retiro), Zinli sube en lo recibido, y el costo de pasar a
        Zinli resta de la ganancia neta en su propia línea. No lo anotes también como &quot;Binance: comisión&quot;.
      </p>
      {missingTables && (
        <p className="mb-3 text-xs text-brand-gold break-words">Para guardar esto falta correr scripts/zinli.sql en Supabase.</p>
      )}

      <div className="mb-4 rounded-xl border border-brand-border bg-brand-surfaceLight p-3" data-testid="pases-resumen">
        <p className="mb-2 text-xs font-bold break-words">
          Pases {periodName}: {period.label} ({r.n})
        </p>
        {r.n === 0 ? (
          <p className="text-xs text-brand-textMuted">Sin pases en este período.</p>
        ) : (
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            <div className="min-w-0">
              <div className="text-brand-textMuted">Dólares pasados</div>
              <div className="font-bold text-white tabular-nums">${r.enviados.toFixed(2)}</div>
              {r.comision > 0 && <div className="text-[11px] text-brand-textMuted">+ comisión ${r.comision.toFixed(2)}</div>}
            </div>
            <div className="min-w-0">
              <div className="text-brand-textMuted">Recibidos</div>
              <div className="font-bold text-white tabular-nums">${r.recibidos.toFixed(2)}</div>
            </div>
            <div className="min-w-0">
              <div className="text-brand-textMuted">Costo total</div>
              <div className={clsx("font-bold tabular-nums", costoCls(r.costo))}>{costoTxt(r.costo)}</div>
            </div>
          </div>
        )}
      </div>

      <PaseForm
        initial={emptyPase()}
        submitLabel="Agregar pase"
        disabled={disabled}
        onSubmit={async (b) => {
          const err = await saldosWrite("zinli?tipo=pase", "POST", b);
          if (!err) await onChanged();
          return err;
        }}
      />
      <h3 className="mt-5 mb-2 text-xs font-bold">Pases anotados ({pases.length})</h3>
      {pases.length === 0 ? (
        <p className="text-xs text-brand-textMuted">Todavía no hay pases anotados.</p>
      ) : (
        <div className="space-y-1.5">
          {pases.map((x) =>
            editing === x.id ? (
              <div key={x.id} className="rounded-lg border border-brand-primary bg-brand-surfaceLight p-3">
                <PaseForm
                  initial={paseDraftFrom(x)}
                  submitLabel="Guardar"
                  onCancel={() => setEditing(null)}
                  onSubmit={async (b) => {
                    const err = await saldosWrite("zinli?tipo=pase", "PATCH", { id: x.id, ...b });
                    if (!err) {
                      await onChanged();
                      setEditing(null);
                    }
                    return err;
                  }}
                />
              </div>
            ) : (
              <div key={x.id} className="rounded-lg border border-brand-border bg-brand-surfaceLight p-3 text-xs" data-testid="pase-item">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 font-semibold break-words">{fmtWhen(x)}</span>
                  <span className="shrink-0 text-base font-bold tabular-nums text-white">${x.usdRecibidos.toFixed(2)}</span>
                </div>
                <div className="mt-0.5 text-brand-textMuted break-words">
                  ${x.usdEnviados.toFixed(2)} de Binance → ${x.usdRecibidos.toFixed(2)} en Zinli
                  {x.comisionBinance > 0 ? ` · comisión $${x.comisionBinance.toFixed(2)}` : ""} · costo{" "}
                  <span className={clsx("font-semibold", costoCls(x.costoUsd))}>{costoTxt(x.costoUsd)}</span>
                </div>
                {x.referencia && <div className="mt-0.5 text-brand-textMuted break-words">Ref.: {x.referencia}</div>}
                {x.nota && <div className="mt-0.5 text-brand-textMuted break-words">{x.nota}</div>}
                <div className="mt-2 flex flex-wrap gap-2 font-semibold">
                  <button type="button" onClick={() => setEditing(x.id)} className={clsx(btn, "text-brand-primary")}>
                    Editar
                  </button>
                  <button type="button" onClick={() => del("pase", x.id, `este pase de ${usd(x.usdEnviados)}`)} className={clsx(btn, "text-red-400")}>
                    Borrar
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      )}

      {/* pagos con Zinli */}
      <h2 className="mt-6 font-bold text-sm mb-1">Pagos con Zinli</h2>
      <p className="text-[11px] text-brand-textMuted mb-3 break-words">
        Dólares que salen de Zinli (Vercel, Supabase, proveedor…). Bajan tu saldo de Zinli pero no restan de la ganancia neta,
        igual que los gastos fijos.
        {rp.n > 0 && (
          <span className="block mt-1" data-testid="pagos-zinli-resumen">
            Pagos {periodName}: ${rp.total.toFixed(2)} ({rp.n})
          </span>
        )}
      </p>
      <PagoForm
        initial={emptyPago()}
        submitLabel="Agregar pago"
        disabled={disabled}
        onSubmit={async (b) => {
          const err = await saldosWrite("zinli?tipo=pago", "POST", b);
          if (!err) await onChanged();
          return err;
        }}
      />
      <h3 className="mt-5 mb-2 text-xs font-bold">Pagos anotados ({pagos.length})</h3>
      {pagos.length === 0 ? (
        <p className="text-xs text-brand-textMuted">Todavía no hay pagos con Zinli.</p>
      ) : (
        <div className="space-y-1.5">
          {pagos.map((x) =>
            editing === x.id ? (
              <div key={x.id} className="rounded-lg border border-brand-primary bg-brand-surfaceLight p-3">
                <PagoForm
                  initial={{ fechaHora: toLocalInput(new Date(x.fechaHora)), monto: x.montoUsd.toFixed(2), nota: x.nota }}
                  submitLabel="Guardar"
                  onCancel={() => setEditing(null)}
                  onSubmit={async (b) => {
                    const err = await saldosWrite("zinli?tipo=pago", "PATCH", { id: x.id, ...b });
                    if (!err) {
                      await onChanged();
                      setEditing(null);
                    }
                    return err;
                  }}
                />
              </div>
            ) : (
              <div key={x.id} className="rounded-lg border border-brand-border bg-brand-surfaceLight p-3 text-xs" data-testid="pago-zinli-item">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 font-semibold break-words">{fmtWhen(x)}</span>
                  <span className="shrink-0 text-base font-bold tabular-nums text-white">−${x.montoUsd.toFixed(2)}</span>
                </div>
                <div className="mt-0.5 text-brand-textMuted break-words">{x.nota}</div>
                <div className="mt-2 flex flex-wrap gap-2 font-semibold">
                  <button type="button" onClick={() => setEditing(x.id)} className={clsx(btn, "text-brand-primary")}>
                    Editar
                  </button>
                  <button type="button" onClick={() => del("pago", x.id, `este pago de ${usd(x.montoUsd)}`)} className={clsx(btn, "text-red-400")}>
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
