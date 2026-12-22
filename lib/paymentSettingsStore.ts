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

async function fetchSettings(): Promise<PaymentSettings> {
  try {
    const res = await fetch("/api/admin/payment-settings", { cache: "no-store" });
    if (!res.ok) return DEFAULT_PAYMENT_SETTINGS;
    const data = await res.json();
    if (!data.settings) return DEFAULT_PAYMENT_SETTINGS;
    return { ...DEFAULT_PAYMENT_SETTINGS, ...data.settings };
  } catch {
    return DEFAULT_PAYMENT_SETTINGS;
  }
}

async function persistSettings(settings: PaymentSettings): Promise<string | null> {
  try {
    const res = await adminFetch("/api/admin/payment-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings }),
    });
    if (res.ok) return null;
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
    fetchSettings().then((s) => {
      setSettings(s);
      setHydrated(true);
    });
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
  return fetchSettings();
}
