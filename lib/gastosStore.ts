"use client";

// Lee gastos fijos y registros desde /api/admin/gastos (solo admin, con el
// token de sesión). Nunca se leen con la clave anon desde el navegador.
import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "./adminFetch";
import type { GastoFijoVersion, GastoRegistro } from "./netProfit";

export function useGastos() {
  const [fijos, setFijos] = useState<GastoFijoVersion[]>([]);
  const [registros, setRegistros] = useState<GastoRegistro[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingTables, setMissingTables] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await adminFetch("/api/admin/gastos", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMissingTables(!!data?.missingTables);
        setError(data?.error ?? `Error ${res.status} al leer los gastos.`);
      } else {
        setFijos(Array.isArray(data?.fijos) ? data.fijos : []);
        setRegistros(Array.isArray(data?.registros) ? data.registros : []);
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

  return { fijos, registros, loaded, error, missingTables, refresh };
}

// Escritura genérica a /api/admin/gastos/*. Devuelve el mensaje de error o null.
export async function gastosWrite(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<string | null> {
  try {
    const res = await adminFetch(`/api/admin/gastos/${path}`, {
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
