"use client";

// "Pasar Bs a Binance": Bs enviados y dólares recibidos, con la tasa obtenida.
// No resta de la ganancia; solo alimenta los saldos estimados.
import { useEffect, useState } from "react";
import clsx from "clsx";
import { formatBs } from "@/lib/bolivares";
import { parseBs, parseUsd, tasaCambio, type CambioBs } from "@/lib/saldos";
import { saldosWrite } from "@/lib/saldosStore";

const fieldCls = "block min-w-0 text-xs font-semibold text-brand-textMuted";
const inputCls = "mt-1 block w-full min-w-0 min-h-[44px] bg-brand-bg border border-brand-border rounded-lg px-3 py-2 text-base sm:text-sm text-white";
// iPhone (Safari) le da al input de fecha un ancho propio y se sale de la pantalla:
// sin apariencia nativa, ancho 100% y min-width 0 queda igual de ancho que los demás campos.
const dateInputCls = inputCls + " max-w-full box-border appearance-none [-webkit-appearance:none] text-left [&::-webkit-date-and-time-value]:text-left [&::-webkit-date-and-time-value]:min-h-[1.5em]";
const btn = "min-h-[44px] rounded-lg border border-brand-border px-3 whitespace-nowrap";
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmtDay = (k: string) =>
  new Date(k + "T12:00:00").toLocaleDateString("es-VE", { day: "numeric", month: "short", year: "numeric" });
const fmtTasa = (n: number) => n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esBs = (n: number) => n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Draft = { fecha: string; bs: string; usd: string; nota: string };

function CambioForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  disabled,
}: {
  initial: Draft;
  submitLabel: string;
  onSubmit: (d: { fecha: string; bsEnviados: number; usdRecibidos: number; nota: string }) => Promise<string | null>;
  onCancel?: () => void;
  disabled?: boolean;
}) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [d]);
  const bs = parseBs(d.bs);
  const usd = parseUsd(d.usd);
  const tasa = bs && usd ? tasaCambio({ bsEnviados: bs, usdRecibidos: usd }) : null;

  return (
    <form
      className="flex flex-col gap-3"
      data-testid="cambio-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!bs) return setError("Escribe los Bs enviados, por ejemplo 50.000");
        if (!usd) return setError("Escribe los dólares que recibiste en Binance, por ejemplo 45.60");
        setBusy(true);
        const err = await onSubmit({ fecha: d.fecha, bsEnviados: bs, usdRecibidos: usd, nota: d.nota });
        setBusy(false);
        if (err) setError(err);
        else if (!onCancel) setD({ fecha: d.fecha, bs: "", usd: "", nota: "" });
      }}
    >
      <label className={fieldCls}>
        Fecha
        <input type="date" required value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} className={dateInputCls} />
      </label>
      <label className={fieldCls}>
        Bs enviados
        <input type="text" inputMode="decimal" placeholder="50.000,00" value={d.bs} onChange={(e) => setD({ ...d, bs: e.target.value })} className={inputCls} />
      </label>
      <label className={fieldCls}>
        Dólares recibidos en Binance
        <input type="text" inputMode="decimal" placeholder="45.60" value={d.usd} onChange={(e) => setD({ ...d, usd: e.target.value })} className={inputCls} />
      </label>
      <p className="rounded-lg bg-brand-bg px-3 py-2 text-sm" data-testid="cambio-tasa">
        {tasa ? (
          <>
            Tasa obtenida: <span className="font-bold text-white">{fmtTasa(tasa)} Bs por $</span>
          </>
        ) : (
          <span className="text-brand-textMuted">Escribe los Bs y los dólares para ver la tasa obtenida.</span>
        )}
      </p>
      <label className={fieldCls}>
        Nota
        <input type="text" maxLength={300} placeholder="Opcional" value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} className={inputCls} />
      </label>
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

export default function CambiosBsBinance({
  cambios,
  disabled,
  missingTables,
  onChanged,
}: {
  cambios: CambioBs[];
  disabled: boolean;
  missingTables: boolean;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section className="min-w-0 bg-brand-surface border border-brand-border rounded-2xl p-4 sm:p-5 mb-6" data-testid="cambios-bs">
      <h2 className="font-bold text-sm mb-1">Pasar Bs a Binance</h2>
      <p className="text-[11px] text-brand-textMuted mb-3 break-words">
        Anota cada vez que cambias bolívares por dólares en Binance. No resta de la ganancia: solo mueve tus saldos (baja los
        Bs y sube Binance).
      </p>
      {missingTables && (
        <p className="mb-3 text-xs text-brand-gold break-words">Para guardar estos registros falta correr scripts/saldos.sql en Supabase.</p>
      )}
      <CambioForm
        initial={{ fecha: todayKey(), bs: "", usd: "", nota: "" }}
        submitLabel="Agregar"
        disabled={disabled}
        onSubmit={async (d) => {
          const err = await saldosWrite("cambios", "POST", d);
          if (!err) await onChanged();
          return err;
        }}
      />
      <h3 className="mt-5 mb-2 text-xs font-bold">Cambios anotados ({cambios.length})</h3>
      {cambios.length === 0 ? (
        <p className="text-xs text-brand-textMuted">Todavía no hay cambios anotados.</p>
      ) : (
        <div className="space-y-1.5">
          {cambios.map((c) =>
            editing === c.id ? (
              <div key={c.id} className="rounded-lg border border-brand-primary bg-brand-surfaceLight p-3">
                <CambioForm
                  initial={{ fecha: c.fecha, bs: esBs(c.bsEnviados), usd: c.usdRecibidos.toFixed(2), nota: c.nota ?? "" }}
                  submitLabel="Guardar"
                  onCancel={() => setEditing(null)}
                  onSubmit={async (d) => {
                    const err = await saldosWrite("cambios", "PATCH", { id: c.id, ...d });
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
                  <span className="min-w-0 font-semibold break-words">{fmtDay(c.fecha)}</span>
                  <span className="shrink-0 text-base font-bold tabular-nums text-white">${c.usdRecibidos.toFixed(2)}</span>
                </div>
                <div className="mt-0.5 text-brand-textMuted break-words">
                  {formatBs(c.bsEnviados)} → ${c.usdRecibidos.toFixed(2)} · tasa {fmtTasa(tasaCambio(c))} Bs por $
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
    </section>
  );
}
