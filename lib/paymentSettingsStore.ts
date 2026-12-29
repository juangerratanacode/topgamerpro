"use client";

// Datos de las cuentas de cobro (Pago Móvil, PayPal).
// Antes vivían en localStorage; ahora se leen/escriben en la tabla
// `payment_settings` de Supabase vía /api/admin/payment-settings.

import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "./adminFetch";
import { WHATSAPP_NUMBER } from "./constants";

export interface PaymentSettings {
  pagoMovil: { banco: string; telefono: string; cedula: string; enabled: boolean };
  paypal: { correo: string; paypalMeUser: string; enabled: boolean };
  binance: { correoOId: string; nombre: string; enabled: boolean };
  // Número que recibe las comandas del checkout.
  whatsapp: { pedidos: string };
}

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  pagoMovil: { banco: "Banesco (0134)", telefono: "0412-3542332", cedula: "V-27894619", enabled: true },
  paypal: { correo: "pagos@novatop.com", paypalMeUser: "novatoprecargas", enabled: true },
  binance: { correoOId: "", nombre: "", enabled: true },
  whatsapp: { pedidos: WHATSAPP_NUMBER },
};

export interface PaymentSettingsSnapshot {
  settings: PaymentSettings;
  // null si la respuesta no trajo tasas (o falló): quien la use se queda
  // con lo que ya tenía.
  exchangeRates: Record<string, number> | null;
}

async function fetchSnapshot(): Promise<PaymentSettingsSnapshot> {
  try {
    const res = await fetch("/api/admin/payment-settings", { cache: "no-store" });
    if (!res.ok) return { settings: DEFAULT_PAYMENT_SETTINGS, exchangeRates: null };
    const data = await res.json();
    return {
      settings: data.settings ? { ...DEFAULT_PAYMENT_SETTINGS, ...data.settings } : DEFAULT_PAYMENT_SETTINGS,
      exchangeRates: data.exchangeRates && typeof data.exchangeRates === "object" ? data.exchangeRates : null,
    };
  } catch {
    return { settings: DEFAULT_PAYMENT_SETTINGS, exchangeRates: null };
  }
}

// Una sola petición compartida: CurrencyProvider y cada usePaymentSettings
// (el Header monta dos CurrencySwitcher) se enganchan a la misma mientras
// está en vuelo, así cada carga de página hace 1 llamada en vez de 3. No se
// guarda el resultado: quien monte después (ej. al entrar al checkout) pide
// datos frescos, igual que antes. Sin caché de CDN ni retraso.
let inflight: Promise<PaymentSettingsSnapshot> | null = null;
let generation = 0;
const listeners = new Set<(snap: PaymentSettingsSnapshot) => void>();

export function loadPaymentSettings(): Promise<PaymentSettingsSnapshot> {
  if (!inflight) {
    const gen = generation;
    const p = fetchSnapshot();
    inflight = p;
    p.then((snap) => {
      if (inflight === p) inflight = null;
      // Si mientras tanto se pidió un refresh, esta respuesta ya es vieja.
      if (gen === generation) listeners.forEach((l) => l(snap));
    });
  }
  return inflight;
}

// Descarta lo que esté en vuelo y vuelve a pedir; el resultado nuevo les
// llega a todos los componentes montados. Se llama al guardar algo en el
// admin y cuando cambia la sesión.
export function refreshPaymentSettings(): Promise<PaymentSettingsSnapshot> {
  generation++;
  inflight = null;
  return loadPaymentSettings();
}

export function subscribePaymentSettings(listener: (snap: PaymentSettingsSnapshot) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function persistSettings(settings: PaymentSettings): Promise<string | null> {
  try {
    const res = await adminFetch("/api/admin/payment-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings }),
    });
    if (res.ok) {
      refreshPaymentSettings();
      return null;
    }
    const body = await res.json().catch(() => null);
    return body?.error ?? `Error ${res.status} al guardar.`;
  } catch {
    return "No se pudo conectar.";
  }
}

export function usePaymentSettings() {
  const [settings, setSettings] = useState<PaymentSettings>(DEFAULT_PAYMENT_SETTINGS);
  const [hydrated, setHydrated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [saveErrorText, setSaveErrorText] = useState<string | null>(null);

  useEffect(() => {
    const apply = (snap: PaymentSettingsSnapshot) => {
      setSettings(snap.settings);
      setHydrated(true);
    };
    const unsubscribe = subscribePaymentSettings(apply);
    loadPaymentSettings();
    return unsubscribe;
  }, []);

  const save = useCallback(async () => {
    setSaving(true);
    const err = await persistSettings(settings);
    setSaveError(!!err);
    setSaveErrorText(err);
    setSaving(false);
    return !err;
  }, [settings]);

  const update = useCallback(<K extends keyof PaymentSettings>(key: K, patch: Partial<PaymentSettings[K]>) => {
    setSettings((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }, []);

  return { settings, hydrated, saving, saveError, saveErrorText, save, update };
}

export async function readPaymentSettings(): Promise<PaymentSettings> {
  return (await loadPaymentSettings()).settings;
}
