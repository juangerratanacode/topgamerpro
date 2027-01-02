"use client";

// Saldos (Binance y Bs) y cambios de Bs a Binance desde /api/admin/saldos
// (solo admin, con el token de sesión). Un solo lugar para el dato: la
// tarjeta "Mis saldos" del Resumen y la de Gastos leen lo mismo.
import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "./adminFetch";
import type { CambioBs, Saldo } from "./saldos";

export function useSaldos() {
  const [binance, setBinance] = useState<Saldo | null>(null);
  const [bs, setBs] = useState<Saldo | null>(null);
  const [cambios, setCambios] = useState<CambioBs[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingTables, setMissingTables] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await adminFetch("/api/admin/saldos", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMissingTables(!!data?.missingTables);
        setError(data?.error ?? `Error ${res.status} al leer los saldos.`);
      } else {
        setBinance(data?.binance ?? null);
        setBs(data?.bs ?? null);
        setCambios(Array.isArray(data?.cambios) ? data.cambios : []);
        setError(null);
        setMissingTables(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo conectar con el servidor.");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { binance, bs, cambios, loaded, error, missingTables, refresh };
}

// Escritura a /api/admin/saldos o /api/admin/saldos/<path>. Devuelve el error o null.
export async function saldosWrite(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<string | null> {
  try {
    const res = await adminFetch(`/api/admin/saldos${path ? `/${path}` : ""}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.error ?? `Error ${res.status}`;
  } catch (err) {
    return err instanceof Error ? err.message : "No se pudo conectar con el servidor.";
  }
}
