"use client";

// "Pasar Bs a Binance": cada cambio de bolívares a dólares en Binance.
// - Los saldos estimados se mueven solos: Bs baja (Bs que salieron + comisión del
//   banco) y Binance sube (dólares recibidos).
// - El costo del cambio (valor a la tasa del panel − dólares recibidos) y la comisión
//   del banco en $ restan de la ganancia neta en su propia línea ("Costo del cambio
//   Bs → USD"). Si el cambio dio ganancia, suma.
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { formatBs } from "@/lib/bolivares";
import { useCurrency } from "@/lib/currencyStore";
import { dayKey, type Period } from "@/lib/netProfit";
import { calcCambio, parseBs, parseUsd, resumenCambios, tasaCambio, type CambioBs } from "@/lib/saldos";
import { saldosWrite } from "@/lib/saldosStore";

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
    ? new Date(c.fechaHora).toLocaleString("es-VE", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })
    : new Date(c.fecha + "T12:00:00").toLocaleDateString("es-VE", { day: "numeric", month: "short", year: "numeric" });
const num2 = (n: number) => n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toFixed(2)}`;
// Costo del cambio: positivo = perdiste (resta), negativo = ganaste (suma).
const costoTxt = (n: number) => (Math.abs(n) < 0.005 ? "$0.00" : n > 0 ? `−$${n.toFixed(2)}` : `+$${(-n).toFixed(2)}`);
const costoCls = (n: number) => (Math.abs(n) < 0.005 ? "text-white" : n > 0 ? "text-red-300" : "text-brand-green");

type Draft = { fechaHora: string; bs: string; comision: string; usd: string; tasa: string; referencia: string; nota: string };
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
  onSubmit,
  onCancel,
  disabled,
}: {
  initial: Draft;
  submitLabel: string;
  onSubmit: (b: Body) => Promise<string | null>;
  onCancel?: () => void;
  disabled?: boolean;
}) {
  const { rates } = useCurrency();
  const todayRate = rates.VES > 0 ? String(rates.VES) : "";
  const [d, setD] = useState<Draft>(() => ({ ...initial, tasa: initial.tasa || todayRate }));
  // La tasa de Pago Móvil llega un momento después (primero hay un valor por defecto):
  // mientras no la hayas escrito tú, se actualiza sola.
  const tasaTouched = useRef(!!initial.tasa);
  useEffect(() => {
    if (!tasaTouched.current && todayRate) setD((prev) => ({ ...prev, tasa: todayRate }));
  }, [todayRate]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [d]);

  const bs = parseBs(d.bs);
  const com = d.comision.trim() === "" ? 0 : parseBs(d.comision);
  const usdN = parseUsd(d.usd);
  const tasa = parseBs(d.tasa);
  const calc = bs && usdN && tasa && com !== null ? calcCambio(bs, com, usdN, tasa) : null;

  return (
    <form
      className="flex flex-col gap-3"
      data-testid="cambio-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const when = fromLocalInput(d.fechaHora);
        if (!when) return setError("Elige la fecha y la hora del cambio");
        if (!bs) return setError("Escribe los Bs que salieron del banco, por ejemplo 50.000");
        if (com === null) return setError("La comisión del banco debe ser un número (0 si no hubo)");
        if (!usdN) return setError("Escribe los dólares que recibiste en Binance, por ejemplo 45.60");
        if (!tasa) return setError("Escribe la tasa del panel, por ejemplo 1110");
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
        else if (!onCancel) setD({ fechaHora: toLocalInput(new Date()), bs: "", comision: "0", usd: "", tasa: d.tasa, referencia: "", nota: "" });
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
        Comisión del banco en Bs (opcional)
        <input type="text" inputMode="decimal" placeholder="0" value={d.comision} onChange={(e) => setD({ ...d, comision: e.target.value })} className={inputCls} />
      </label>
      <label className={fieldCls}>
        Dólares recibidos en Binance (neto)
        <input type="text" inputMode="decimal" placeholder="45.60" value={d.usd} onChange={(e) => setD({ ...d, usd: e.target.value })} className={inputCls} />
        <span className="mt-1 block font-normal text-[11px]">Lo que llegó a Binance, ya descontada su comisión.</span>
      </label>
      <label className={fieldCls}>
        Tasa del panel (Bs por $)
        <input
          type="text"
          inputMode="decimal"
          placeholder={todayRate || "1110"}
          value={d.tasa}
          onChange={(e) => {
            tasaTouched.current = true;
            setD({ ...d, tasa: e.target.value });
          }}
          className={inputCls}
        />
        <span className="mt-1 block font-normal text-[11px]">
          {todayRate ? `Tasa de Pago Móvil de hoy: ${num2(Number(todayRate))}. Puedes cambiarla.` : "Escribe la tasa del panel de ese momento."}
        </span>
      </label>
      <label className={fieldCls}>
        Número de orden o referencia (opcional)
        <input type="text" maxLength={120} value={d.referencia} onChange={(e) => setD({ ...d, referencia: e.target.value })} className={inputCls} />
      </label>
      <label className={fieldCls}>
        Nota (opcional)
        <input type="text" maxLength={300} value={d.nota} onChange={(e) => setD({ ...d, nota: e.target.value })} className={inputCls} />
      </label>

      <div className="rounded-lg bg-brand-bg px-3 py-2 text-sm" data-testid="cambio-calc">
        {calc ? (
          <div className="space-y-1">
            <div className="flex flex-wrap justify-between gap-x-3">
              <span className="text-brand-textMuted">Tasa que conseguí</span>
              <span className="font-semibold text-white tabular-nums">{num2(calc.tasaConseguida)} Bs por $</span>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <span className="text-brand-textMuted">Valor de esos Bs a la tasa del panel</span>
              <span className="font-semibold text-white tabular-nums">${calc.valorPanelUsd.toFixed(2)}</span>
            </div>
            <div className="flex flex-wrap justify-between gap-x-3">
              <span className="text-brand-textMuted">Costo del cambio</span>
              <span className={clsx("font-bold tabular-nums", costoCls(calc.costoCambioUsd))}>{costoTxt(calc.costoCambioUsd)}</span>
            </div>
            {calc.comisionUsd > 0 && (
              <div className="flex flex-wrap justify-between gap-x-3">
                <span className="text-brand-textMuted">Comisión del banco en $</span>
                <span className="font-semibold text-red-300 tabular-nums">−${calc.comisionUsd.toFixed(2)}</span>
              </div>
            )}
            <p className="pt-1 text-[11px] text-brand-textMuted break-words">
              {Math.abs(calc.costoCambioUsd) < 0.005
                ? "Cambiaste justo a la tasa del panel: no perdiste ni ganaste."
                : calc.costoCambioUsd > 0
                  ? `Perdiste ${usd(calc.costoCambioUsd)}: recibiste menos dólares de lo que valían esos Bs a la tasa del panel.`
                  : `Ganaste ${usd(-calc.costoCambioUsd)}: recibiste más dólares de lo que valían esos Bs a la tasa del panel.`}
              {" "}En la ganancia neta esto {calc.restaDeGanancia >= 0 ? `resta ${usd(calc.restaDeGanancia)}` : `suma ${usd(-calc.restaDeGanancia)}`}
              {calc.comisionUsd > 0 ? " (incluye la comisión del banco)" : ""}.
            </p>
          </div>
        ) : (
          <span className="text-brand-textMuted">Escribe los Bs, los dólares recibidos y la tasa del panel para ver las cuentas.</span>
        )}
      </div>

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
  tasa: c.tasaPanel ? String(c.tasaPanel) : "",
  referencia: c.referencia ?? "",
  nota: c.nota ?? "",
});

export default function CambiosBsBinance({
  cambios,
  period,
  disabled,
  missingTables,
  onChanged,
}: {
  cambios: CambioBs[];
  period: Period;
  disabled: boolean;
  missingTables: boolean;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const r = resumenCambios(cambios, dayKey(period.start), dayKey(period.end));
  const periodName = period.kind === "day" ? "del día" : period.kind === "week" ? "de la semana" : "del mes";

  return (
    <section className="min-w-0 bg-brand-surface border border-brand-border rounded-2xl p-4 sm:p-5 mb-6" data-testid="cambios-bs">
      <h2 className="font-bold text-sm mb-1">Pasar Bs a Binance</h2>
      <p className="text-[11px] text-brand-textMuted mb-3 break-words">
        Anota cada cambio de bolívares a dólares. Tus saldos se mueven solos (bajan los Bs, sube Binance) y el costo del cambio
        se resta de la ganancia neta en su propia línea. Si Binance ya descontó su comisión de los dólares recibidos, no la
        anotes otra vez como &quot;Binance: comisión&quot;.
      </p>
      {missingTables && (
        <p className="mb-3 text-xs text-brand-gold break-words">Para guardar estos registros falta correr scripts/saldos.sql en Supabase.</p>
      )}

      <div className="mb-4 rounded-xl border border-brand-border bg-brand-surfaceLight p-3" data-testid="cambios-resumen">
        <p className="mb-2 text-xs font-bold break-words">
          Cambios {periodName}: {period.label} ({r.n})
        </p>
        {r.n === 0 ? (
          <p className="text-xs text-brand-textMuted">Sin cambios en este período.</p>
        ) : (
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2 text-xs">
            <div className="min-w-0">
              <div className="text-brand-textMuted">Bs cambiados</div>
              <div className="font-bold text-white tabular-nums break-words">{formatBs(r.bs)}</div>
              {r.comisionBs > 0 && <div className="text-[11px] text-brand-textMuted break-words">+ comisión banco {formatBs(r.comisionBs)}</div>}
            </div>
            <div className="min-w-0">
              <div className="text-brand-textMuted">Dólares recibidos</div>
              <div className="font-bold text-white tabular-nums">${r.usd.toFixed(2)}</div>
            </div>
            <div className="min-w-0">
              <div className="text-brand-textMuted">Tasa promedio conseguida</div>
              <div className="font-bold text-white tabular-nums">{num2(r.tasaPromedio)} Bs por $</div>
            </div>
            <div className="min-w-0">
              <div className="text-brand-textMuted">Costo total del cambio</div>
              <div className={clsx("font-bold tabular-nums", costoCls(r.costo))}>
                {costoTxt(r.costo)}
                {Math.abs(r.costo) >= 0.005 && <span className="ml-1 text-[11px] font-normal">{r.costo > 0 ? "(perdiste)" : "(ganaste)"}</span>}
              </div>
            </div>
          </div>
        )}
      </div>

      <CambioForm
        initial={{ fechaHora: toLocalInput(new Date()), bs: "", comision: "0", usd: "", tasa: "", referencia: "", nota: "" }}
        submitLabel="Agregar"
        disabled={disabled}
        onSubmit={async (b) => {
          const err = await saldosWrite("cambios", "POST", b);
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
                  initial={draftFrom(c)}
                  submitLabel="Guardar"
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
                  {formatBs(c.bsEnviados)} → ${c.usdRecibidos.toFixed(2)} · tasa conseguida {num2(tasaCambio(c))} Bs por $
                </div>
                {c.tasaPanel ? (
                  <div className="mt-0.5 text-brand-textMuted break-words" data-testid="cambio-item-costo">
                    Tasa del panel {num2(c.tasaPanel)} · costo del cambio{" "}
                    <span className={clsx("font-semibold", costoCls(c.costoCambioUsd ?? 0))}>{costoTxt(c.costoCambioUsd ?? 0)}</span>
                    {c.comisionBs ? ` · comisión banco ${formatBs(c.comisionBs)} (−$${(c.comisionUsd ?? 0).toFixed(2)})` : ""}
                  </div>
                ) : (
                  <div className="mt-0.5 text-brand-textMuted">Sin tasa del panel: no resta de la ganancia.</div>
                )}
                {c.referencia && <div className="mt-0.5 text-brand-textMuted break-words">Ref.: {c.referencia}</div>}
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
