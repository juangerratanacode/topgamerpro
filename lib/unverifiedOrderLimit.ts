// Freno para pedidos de invitados que llegan SIN verificación de Cloudflare
// (bloqueador de contenido, VPN o mala señal). SOLO se importa desde API
// routes (server).
import type { SupabaseClient } from "@supabase/supabase-js";

const WINDOW_MS = 10 * 60 * 1000;
// Holgado a propósito: las operadoras móviles comparten una misma IP entre
// muchos clientes.
const MAX_PER_IP = 10;
const MAX_PER_CONTACT = 5;

// En memoria: cada instancia del servidor lleva su propia cuenta, así que es
// un freno aproximado, no un límite exacto.
const attemptsByIp = new Map<string, number[]>();

function ipLimitExceeded(ip: string): boolean {
  const since = Date.now() - WINDOW_MS;
  if (attemptsByIp.size > 5000) {
    for (const [key, times] of attemptsByIp) {
      if (times[times.length - 1] <= since) attemptsByIp.delete(key);
    }
  }
  const recent = (attemptsByIp.get(ip) ?? []).filter((t) => t > since);
  if (recent.length >= MAX_PER_IP) return true;
  attemptsByIp.set(ip, [...recent, Date.now()]);
  return false;
}

export async function unverifiedOrderLimitExceeded(
  db: SupabaseClient,
  { ip, email, phone }: { ip: string | null; email: string; phone: string }
): Promise<boolean> {
  if (ipLimitExceeded(ip ?? "desconocida")) return true;

  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const countBy = (column: "customer_email" | "customer_phone", value: string) =>
    db.from("orders").select("id", { count: "exact", head: true }).eq(column, value).gte("created_at", since);

  const results = await Promise.all([countBy("customer_email", email), countBy("customer_phone", phone)]);
  return results.some(({ count }) => (count ?? 0) >= MAX_PER_CONTACT);
}
