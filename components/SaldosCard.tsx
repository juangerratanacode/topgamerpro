"use client";

// Tarjeta "Mis saldos": saldo real de Binance (USD), bolívares y Zinli (USD), con su
// estimado automático desde la última actualización. La usan el Resumen y
// Gastos con el mismo dato (useSaldos → /api/admin/saldos).
import { useState } from "react";
import clsx from "clsx";
import type { StoredOrder } from "@/lib/ordersStore";
import type { GastoRegistro } from "@/lib/netProfit";
import { useCurrency } from "@/lib/currencyStore";
import { formatBs } from "@/lib/bolivares";
import { estimarBinance, estimarBs, estimarZinli, parseBs, parseUsd, type Saldo } from "@/lib/saldos";
import { saldosWrite, type useSaldos } from "@/lib/saldosStore";

type SaldosState = ReturnType<typeof useSaldos>;

const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toFixed(2)}`;
const bsFmt = (n: number) => (n < 0 ? `−${formatBs(-n)}` : formatBs(n));
const when = (iso: string) =>
  new Date(iso).toLocaleString("es-VE", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const inputCls = "block w-full min-w-0 min-h-[44px] bg-brand-bg border border-brand-border rounded-lg px-3 py-2 text-base sm:text-sm text-white";
const btn = "min-h-[44px] rounded-lg px-4 text-sm font-semibold";

// Logos solo del panel admin (public/admin/), dentro de un recuadro blanco.
// Zinli todavía no tiene logo: su tarjeta va sin él.
const LOGOS: Partial<Record<"binance" | "bs" | "zinli", { src: string; alt: string; cls: string }>> = {
  binance: { src: "/admin/logodebinance.svg", alt: "Logo de Binance", cls: "scale-[2]" }, // el SVG trae mucho margen
  bs: { src: "/admin/logodebnc.png", alt: "Logo de BNC", cls: "" },
};

function Cuenta({
  titulo,
  cuenta,
  saldo,
  estimado,
  detalle,
  aviso,
  fmt,
  parse,
  placeholder,
  disabled,
  onSaved,
}: {
  titulo: string;
  cuenta: "binance" | "bs" | "zinli";
  saldo: Saldo | null;
  estimado: number | null;
  detalle: string | null;
  aviso: string | null;
  fmt: (n: number) => string;
  parse: (s: string) => number | null;
  placeholder: string;
  disabled: boolean;
  onSaved: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cambio = estimado !== null && saldo !== null && Math.abs(estimado - saldo.monto) >= 0.005;
  const diff = saldo && saldo.estimado !== null ? saldo.monto - saldo.estimado : null;
  const logo = LOGOS[cuenta];

  return (
    <div className="min-w-0 rounded-xl border border-brand-border bg-brand-surfaceLight p-4" data-testid={`saldo-${cuenta}`}>
      <div className="flex items-center gap-2.5 min-w-0">
        {logo && (
          <span className="shrink-0 flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg bg-white p-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logo.src}
              alt={logo.alt}
              width={28}
              height={28}
              className={clsx("h-7 w-7 rounded-md object-contain", logo.cls)}
              data-testid={`saldo-${cuenta}-logo`}
            />
          </span>
        )}
        <p className="min-w-0 text-xs font-semibold text-brand-textMuted break-words">{titulo}</p>
      </div>
      {saldo ? (
        <>
          <p className="mt-1 text-2xl sm:text-3xl font-black tabular-nums break-words" data-testid={`saldo-${cuenta}-monto`}>
            {fmt(saldo.monto)}
          </p>
          <p className="text-[11px] text-brand-textMuted break-words">Actualizado: {when(saldo.creado)}</p>
          {estimado !== null && (
            <p className="mt-1 text-xs text-brand-textMuted break-words" data-testid={`saldo-${cuenta}-estimado`}>
              Estimado ahora: <span className="font-semibold">{fmt(estimado)}</span>
              <button
                type="button"
                aria-label="¿Qué es el estimado?"
                aria-expanded={showInfo}
                onClick={() => setShowInfo((v) => !v)}
                className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full border border-brand-textMuted align-middle text-[10px] font-bold leading-none hover:border-white hover:text-white"
              >
                i
              </button>
              {showInfo && (
                <span className="mt-1 block rounded-lg border border-brand-border bg-brand-bg px-2 py-1 text-[11px]" data-testid={`saldo-${cuenta}-info`}>
                  Estimado = tu último saldo + lo que entró − lo que salió desde entonces.
                </span>
              )}
              {cambio && detalle ? <span className="block text-[11px]">{detalle}</span> : null}
              {!cambio && <span className="block text-[11px]">Sin movimientos desde la última actualización.</span>}
            </p>
          )}
          {aviso && <p className="mt-1 text-[11px] text-brand-gold break-words">{aviso}</p>}
          {diff !== null && (
            <p className="mt-1 text-[11px] text-brand-textMuted break-words" data-testid={`saldo-${cuenta}-diff`}>
              Al actualizar, el estimado era {fmt(saldo.estimado as number)}: diferencia{" "}
              <span className={clsx("font-semibold", Math.abs(diff) < 0.005 ? "" : diff > 0 ? "text-brand-green" : "text-red-400")}>
                {diff > 0 ? "+" : ""}
                {fmt(diff)}
              </span>
            </p>
          )}
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-brand-textMuted">Todavía no escribiste este saldo.</p>
          {aviso && <p className="mt-1 text-[11px] text-brand-gold break-words">{aviso}</p>}
        </>
      )}

      {editing ? (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const n = parse(value);
            if (n === null) {
              setError(cuenta === "bs" ? "Escribe el saldo, por ejemplo 12.345,67" : "Escribe el saldo, por ejemplo 250.40");
              return;
            }
            setBusy(true);
            setError(null);
            const err = await saldosWrite("", "POST", { cuenta, monto: n, estimado: saldo ? estimado : null });
            if (!err) await onSaved();
            setBusy(false);
            if (err) setError(err);
            else {
              setEditing(false);
              setValue("");
            }
          }}
        >
          <label className="block text-xs font-semibold text-brand-textMuted">
            Saldo real {cuenta === "bs" ? "(Bs)" : "(USD)"}
            <input
              autoFocus
              type="text"
              inputMode="decimal"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              placeholder={placeholder}
              className={clsx(inputCls, "mt-1")}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className={clsx(btn, "flex-1 bg-brand-primary text-white disabled:opacity-50")}>
              {busy ? "Guardando…" : "Guardar"}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
              className={clsx(btn, "flex-1 border border-brand-border text-brand-textMuted")}
            >
              Cancelar
            </button>
          </div>
          {error && <p className="text-xs text-red-400 break-words">{error}</p>}
        </form>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setEditing(true)}
          className={clsx(btn, "mt-3 border border-brand-border text-brand-primary disabled:opacity-50")}
        >
          {saldo ? "Actualizar" : "Escribir saldo"}
        </button>
      )}
    </div>
  );
}

export default function SaldosCard({
  saldos,
  orders,
  registros,
  className,
}: {
  saldos: SaldosState;
  orders: StoredOrder[];
  registros: GastoRegistro[];
  className?: string;
}) {
  const { rates } = useCurrency();
  const eBin = saldos.binance ? estimarBinance(saldos.binance, orders, saldos.cambios, registros, saldos.zinliPases) : null;
  const eZin = saldos.zinli ? estimarZinli(saldos.zinli, saldos.zinliPases, saldos.zinliPagos) : null;
  const eBs = saldos.bs ? estimarBs(saldos.bs, orders, saldos.cambios, rates.VES) : null;

  const detBin = eBin
    ? [
        eBin.recibidos > 0 && `+${usd(eBin.recibidos)} recibidos de Bs`,
        eBin.costoPaquetes > 0 && `−${usd(eBin.costoPaquetes)} en paquetes (${eBin.pedidos} ${eBin.pedidos === 1 ? "pedido" : "pedidos"})`,
        eBin.comisiones > 0 && `−${usd(eBin.comisiones)} en comisiones`,
        eBin.aZinli > 0 && `−${usd(eBin.aZinli)} pasados a Zinli`,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;
  const detBs = eBs
    ? [
        eBs.ingresoBs > 0 && `+${formatBs(eBs.ingresoBs)} de ${eBs.pedidos} ${eBs.pedidos === 1 ? "pago móvil" : "pagos móviles"}`,
        eBs.enviadosBs > 0 && `−${formatBs(eBs.enviadosBs)} pasados a Binance`,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  const detZin = eZin
    ? [
        eZin.recibidos > 0 && `+${usd(eZin.recibidos)} recibidos de Binance`,
        eZin.pagado > 0 && `−${usd(eZin.pagado)} en ${eZin.pagos} ${eZin.pagos === 1 ? "pago" : "pagos"}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <section
      className={clsx("min-w-0 bg-brand-surface border border-brand-border rounded-2xl p-4 sm:p-5", className)}
      data-testid="mis-saldos"
    >
      <h2 className="font-bold text-sm mb-3">Mis saldos</h2>
      {saldos.missingTables ? (
        <p className="text-xs text-brand-gold break-words">Para guardar tus saldos falta correr scripts/saldos.sql en Supabase.</p>
      ) : saldos.error && !saldos.loaded ? null : (
        <>
          {saldos.error && <p className="mb-2 text-xs text-red-400 break-words">{saldos.error}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Cuenta
              titulo="Binance (USD)"
              cuenta="binance"
              saldo={saldos.binance}
              estimado={eBin ? eBin.estimado : null}
              detalle={detBin}
              aviso={
                eBin && eBin.pedidosSinCosto > 0
                  ? `${eBin.pedidosSinCosto} ${eBin.pedidosSinCosto === 1 ? "pedido tiene" : "pedidos tienen"} paquetes sin costo cargado: no se pudieron restar.`
                  : null
              }
              fmt={usd}
              parse={parseUsd}
              placeholder={eBin ? eBin.estimado.toFixed(2) : "0.00"}
              disabled={!saldos.loaded}
              onSaved={saldos.refresh}
            />
            <Cuenta
              titulo="Bolívares · BNC"
              cuenta="bs"
              saldo={saldos.bs}
              estimado={eBs ? eBs.estimado : null}
              detalle={detBs}
              aviso={
                eBs && eBs.aproximados > 0
                  ? `${eBs.aproximados} ${eBs.aproximados === 1 ? "pago móvil no tiene" : "pagos móviles no tienen"} Bs guardado: se estimó con la tasa de hoy.`
                  : null
              }
              fmt={bsFmt}
              parse={parseBs}
              placeholder={eBs ? eBs.estimado.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "12.345,67"}
              disabled={!saldos.loaded}
              onSaved={saldos.refresh}
            />
            <Cuenta
              titulo="Zinli (USD)"
              cuenta="zinli"
              saldo={saldos.zinli}
              estimado={eZin ? eZin.estimado : null}
              detalle={detZin}
              aviso={saldos.zinliMissing ? "Para guardar el saldo de Zinli falta correr scripts/zinli.sql en Supabase." : null}
              fmt={usd}
              parse={parseUsd}
              placeholder={eZin ? eZin.estimado.toFixed(2) : "0.00"}
              disabled={!saldos.loaded || saldos.zinliMissing}
              onSaved={saldos.refresh}
            />
          </div>
        </>
      )}
    </section>
  );
}
