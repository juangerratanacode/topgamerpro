import { NextRequest, NextResponse } from "next/server";

// Modo mantenimiento: si está activo (se prende desde /staffgate7d3k/mantenimiento),
// todas las páginas públicas muestran /mantenimiento con código 503. Quedan
// fuera: el panel admin, las API (el checkout se bloquea aparte en
// /api/orders), los archivos estáticos y quien tenga la cookie de acceso
// de admin (botón "Ver el sitio como admin" en el panel).

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

const CACHE_MS = 5000;
const TIMEOUT_MS = 1500;
let cache: { at: number; enabled: boolean } | null = null;

async function fetchMaintenance(): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/site_settings?id=eq.1&select=maintenance_enabled`, {
      headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
      cache: "no-store",
      signal: ctrl.signal,
    });
    if (!res.ok) return false;
    const rows = (await res.json()) as { maintenance_enabled?: boolean }[];
    return Array.isArray(rows) && rows[0]?.maintenance_enabled === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Cualquier falla (tabla inexistente, Supabase caído, timeout) cuenta como
// "sitio abierto": la tienda nunca se cae por culpa de esta consulta. El
// resultado (también el de una falla) se cachea unos segundos para no
// consultar Supabase en cada visita.
async function isMaintenance(): Promise<boolean> {
  if (!SUPABASE_URL || !SUPABASE_ANON) return false;
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.enabled;
  const enabled = await fetchMaintenance();
  cache = { at: Date.now(), enabled };
  return enabled;
}

function maintenanceHeaders(res: NextResponse) {
  res.headers.set("Retry-After", "1800");
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const bypass = req.cookies.get("maint_bypass")?.value === "1";
  const enabled = bypass ? false : await isMaintenance();

  if (!enabled) {
    // Sitio normal: si alguien entra directo a /mantenimiento, lo mandamos al inicio.
    if (pathname === "/mantenimiento") {
      const res = NextResponse.redirect(new URL("/", req.url));
      res.headers.set("Cache-Control", "no-store");
      return res;
    }
    return NextResponse.next();
  }

  const url = req.nextUrl.clone();
  url.pathname = "/mantenimiento";
  url.search = "";
  return maintenanceHeaders(NextResponse.rewrite(url, { status: 503 }));
}

export const config = {
  // Se excluyen: /_next, /api, el panel admin (/staffgate7d3k) y cualquier
  // archivo con extensión (imágenes, sw.js, manifest, íconos, videos...).
  matcher: ["/((?!(?:_next|api|staffgate7d3k)(?:/|$)|.*\\..*).*)"],
};
