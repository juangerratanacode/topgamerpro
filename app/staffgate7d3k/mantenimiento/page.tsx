"use client";

import { useEffect, useState } from "react";
import { adminFetch } from "@/lib/adminFetch";
import clsx from "clsx";

const DEFAULT_MESSAGE =
  "Estamos haciendo mejoras en la página para atenderte mejor.";

export default function MantenimientoAdminPage() {
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [eta, setEta] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [bypass, setBypass] = useState(false);

  useEffect(() => {
    setBypass(document.cookie.split("; ").includes("maint_bypass=1"));
    adminFetch("/api/admin/maintenance", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setEnabled(!!d.enabled);
          setMessage(d.message || DEFAULT_MESSAGE);
          setEta(d.eta || "");
        } else {
          setStatus({ type: "error", text: "No se pudo cargar el estado. ¿Corriste scripts/mantenimiento.sql en Supabase?" });
        }
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  async function save(nextEnabled: boolean) {
    setSaving(true);
    setStatus(null);
    try {
      const res = await adminFetch("/api/admin/maintenance", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled, message, eta }),
      });
      if (res.ok) {
        setEnabled(nextEnabled);
        setStatus({
          type: "ok",
          text: nextEnabled
            ? "Modo mantenimiento ACTIVADO. Los clientes ya ven la pantalla de mantenimiento (puede tardar unos segundos)."
            : "Modo mantenimiento APAGADO. El sitio volvió a la normalidad.",
        });
      } else {
        const body = await res.json().catch(() => null);
        setStatus({ type: "error", text: body?.error ?? `Error ${res.status} al guardar.` });
      }
    } catch (err) {
      setStatus({ type: "error", text: err instanceof Error ? err.message : "No se pudo conectar." });
    } finally {
      setSaving(false);
    }
  }

  function toggleBypass() {
    if (bypass) {
      document.cookie = "maint_bypass=; path=/; max-age=0; samesite=lax";
      setBypass(false);
    } else {
      document.cookie = `maint_bypass=1; path=/; max-age=${12 * 60 * 60}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
      setBypass(true);
    }
  }

  if (!loaded) return <div className="max-w-3xl mx-auto px-4 py-10 text-brand-textMuted">Cargando...</div>;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
      <h1 className="text-2xl font-extrabold mb-2">Modo mantenimiento</h1>
      <p className="text-sm text-brand-textMuted mb-6">
        Cuando lo activas, los clientes ven una pantalla de &quot;Estamos mejorando&quot; en lugar de la tienda y no pueden
        crear pedidos nuevos. Este panel sigue funcionando normal.
      </p>

      <div
        className={clsx(
          "rounded-2xl border p-5 mb-6 flex items-center justify-between gap-4",
          enabled ? "bg-red-500/10 border-red-500/40" : "bg-brand-surface border-brand-border"
        )}
      >
        <div>
          <div className="font-bold">{enabled ? "Sitio EN MANTENIMIENTO" : "Sitio funcionando normal"}</div>
          <div className="text-xs text-brand-textMuted">
            {enabled ? "Los visitantes ven la pantalla de mantenimiento." : "Los visitantes ven la tienda con normalidad."}
          </div>
        </div>
        <button
          onClick={() => save(!enabled)}
          disabled={saving}
          className={clsx(
            "shrink-0 rounded-xl px-5 py-2.5 text-sm font-bold transition-colors disabled:opacity-50",
            enabled ? "bg-brand-green text-black hover:opacity-90" : "bg-red-500 text-white hover:bg-red-400"
          )}
        >
          {saving ? "Guardando..." : enabled ? "Desactivar mantenimiento" : "Activar mantenimiento"}
        </button>
      </div>

      <div className="bg-brand-surface border border-brand-border rounded-2xl p-5 space-y-4 mb-6">
        <div>
          <label className="block text-xs text-brand-textMuted mb-1">Mensaje para los clientes</label>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            maxLength={400}
            className="w-full bg-brand-bg border border-brand-border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-brand-textMuted mb-1">Hora estimada de regreso (opcional)</label>
          <input
            value={eta}
            onChange={(e) => setEta(e.target.value)}
            maxLength={80}
            placeholder="ej: 3:30 PM, o en 20 minutos"
            className="w-full bg-brand-bg border border-brand-border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <button
          onClick={() => save(enabled)}
          disabled={saving}
          className="rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          Guardar mensaje
        </button>
      </div>

      <div className="bg-brand-surface border border-brand-border rounded-2xl p-5 space-y-3">
        <h2 className="font-bold text-sm">Probar la pantalla</h2>
        <p className="text-xs text-brand-textMuted">
          Con el mantenimiento activo, tú sigues viendo la tienda normal si activas el acceso de admin (dura 12 horas
          en este navegador). Sin ese acceso verás la pantalla de mantenimiento igual que un cliente.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={toggleBypass}
            className="rounded-lg border border-brand-border bg-brand-surfaceLight px-4 py-2 text-xs font-semibold hover:border-brand-primary"
          >
            {bypass ? "Acceso admin al sitio: ACTIVO (clic para quitar)" : "Ver el sitio como admin"}
          </button>
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-brand-border bg-brand-surfaceLight px-4 py-2 text-xs font-semibold hover:border-brand-primary"
          >
            Abrir el sitio en otra pestaña →
          </a>
        </div>
      </div>

      {status && (
        <p className={clsx("mt-4 text-sm", status.type === "ok" ? "text-brand-green" : "text-red-400")}>{status.text}</p>
      )}
    </div>
  );
}
