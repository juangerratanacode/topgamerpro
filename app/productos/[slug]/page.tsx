import Image from "next/image";
import type { Metadata } from "next";
import ProductDetailClient from "@/components/ProductDetailClient";
import ProductReviews from "@/components/ProductReviews";
import RelatedProducts from "@/components/RelatedProducts";
// Cliente dedicado con ISR (30s) en vez de no-store — ver el comentario en
// lib/supabasePublicServer.ts.
import { supabasePublicServer as supabase } from "@/lib/supabasePublicServer";
import { dedupeVariations, isActiveVariation } from "@/lib/productUtils";
import { fetchProductSlugsServer } from "@/lib/homeData.server";
import type { Product } from "@/lib/types";

// 30 (antes 0): revalidate=0 bloqueaba CADA visita a una página de
// producto esperando la respuesta de Supabase — la causa real de la
// pantalla negra al navegar entre juegos. Con ISR, Vercel sirve la versión
// ya cacheada al instante y la revalida sola en segundo plano; mismo
// número que lib/supabasePublicServer.ts usa en su fetch interno, para que
// ambos respeten la misma ventana de 30s en vez de pisarse.
export const revalidate = 30;

// Sin generateStaticParams, Next trataba esta ruta como 100% dinámica y la
// ignoraba el revalidate de arriba: cada visita (y cada bot) armaba la
// página de cero contra Supabase. Con esto queda cacheada (ISR); los juegos
// nuevos se generan en su primera visita (dynamicParams) y cada guardado
// del admin borra la caché al instante (lib/revalidateCatalog.ts).
export const dynamicParams = true;

export async function generateStaticParams() {
  const rows = await fetchProductSlugsServer();
  return rows.map((p) => ({ slug: p.slug }));
}

function mapProductRow(row: any): Product {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    shortDescription: row.short_description ?? undefined,
    description: row.description ?? undefined,
    imageUrl: row.image_url ?? undefined,
    genre: row.genre,
    requiresActivisionLink: row.requires_activision_link ?? undefined,
    requiresKonamiId: row.requires_konami_id ?? undefined,
    relatedSlugs: row.related_slugs ?? [],
    requiresDeviceSelection: row.requires_device_selection ?? undefined,
    deviceIcons: row.device_icons ?? undefined,
    fields: row.fields ?? [],
    variations: dedupeVariations(
      (row.product_variations ?? [])
        .filter(isActiveVariation)
        .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((v: any) => ({
          id: v.id,
          label: v.label,
          priceUsd: Number(v.price_usd),
          priceUsdPaypal: v.price_usd_paypal != null ? Number(v.price_usd_paypal) : undefined,
          icon: v.icon,
          iconImageUrl: v.icon_image_url ?? undefined,
          reloadlyProductId: v.reloadly_product_id ?? undefined,
          fieldsOverride: v.fields_override ?? undefined,
        }))
    ),
  };
}

async function getProductBySlugServer(slug: string): Promise<Product | undefined> {
  // Siempre se lee directo de Supabase — el catálogo real es lo único que
  // se le muestra al cliente. Antes, si Supabase no estaba configurado o
  // la consulta fallaba, esto caía en mockProducts.ts (datos de muestra
  // del viejo WordPress de pitcharge.com) sin avisar nada, y un cliente
  // real podía terminar viendo paquetes y precios de mentira como si
  // fueran reales. Ahora cualquier problema se trata como "no encontrado".
  if (!supabase) {
    console.error("Supabase no está configurado — no se puede cargar el producto.");
    return undefined;
  }

  // Un blip de red momentáneo entre Vercel y Supabase (pasa de vez en
  // cuando, sobre todo en cold starts) ya no se disfraza de catálogo
  // falso, pero tampoco debería mandarle a un cliente real la pantalla de
  // "no encontramos este juego" por un simple hipo — se reintenta una vez
  // antes de darlo por perdido.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data: row, error } = await supabase
      .from("products")
      .select("*, product_variations(*)")
      .eq("slug", slug)
      .maybeSingle();

    if (!error) return row ? mapProductRow(row) : undefined;

    console.error(`Error cargando el producto "${slug}" desde Supabase (intento ${attempt}):`, error.message);
    if (attempt === 1) await new Promise((resolve) => setTimeout(resolve, 300));
  }

  return undefined;
}

async function getRelatedProducts(slugs: string[]): Promise<Product[]> {
  if (!supabase || slugs.length === 0) return [];

  const { data: rows, error } = await supabase
    .from("products")
    .select("*, product_variations(*)")
    .in("slug", slugs);

  if (error || !rows) return [];

  // .in() no respeta el orden que eligió el admin — se reordena acá para
  // que coincida con el orden en que se marcaron los checkboxes.
  const bySlug = new Map(rows.map((r) => [r.slug, mapProductRow(r)]));
  return slugs.map((s) => bySlug.get(s)).filter((p): p is Product => !!p && p.variations.length > 0);
}

// SEO por producto: sin esto, todas las páginas de producto heredaban el
// title/description genérico de app/layout.tsx, y Google no tenía forma de
// distinguir una página de otra en resultados de búsqueda.
export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const product = await getProductBySlugServer(params.slug);
  if (!product) return {};

  const title = `${product.name} — Recarga rápida | TopGamerPro`;
  const description =
    (product.shortDescription || product.description)?.slice(0, 160) ||
    `Recarga ${product.name} de forma rápida y segura con Pago Móvil o PayPal. Entrega en minutos.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: product.imageUrl ? [{ url: product.imageUrl }] : undefined,
    },
  };
}

// Server Component: el producto llega ya resuelto en el HTML — nada de
// "Cargando..." ni fetch en el navegador, igual que en la Home.
export default async function ProductPage({ params }: { params: { slug: string } }) {
  const product = await getProductBySlugServer(params.slug);

  // Sin paquetes todavía (juego recién creado en el admin) no hay nada
  // comprable que mostrar — y ProductDetailClient asume que existe al
  // menos uno para preseleccionarlo, así que se trata igual que "no
  // encontrado" en vez de crashear.
  if (!product || product.variations.length === 0) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-20 text-center">
        <p className="text-brand-textMuted">No encontramos este juego en el catálogo.</p>
      </div>
    );
  }

  const relatedProducts = await getRelatedProducts(product.relatedSlugs ?? []);

  return (
    <div className="relative">
      {/* Fondo a pantalla completa con el arte del propio juego, oscurecido y
          con degradado de marca encima — así cada producto "ambienta" su
          página sin competir con el contenido. */}
      {product.imageUrl && (
        // will-change-transform: promueve el fondo a su propia capa de
        // composición — es fixed y no debería repintarse en cada scroll,
        // pero con blur-2xl + scale-110 conviene asegurarlo en vez de
        // confiar en que el navegador lo decida solo.
        <div className="fixed inset-0 -z-10 overflow-hidden will-change-transform">
          <Image
            src={product.imageUrl}
            alt=""
            fill
            sizes="100vw"
            priority
            className="object-cover scale-110 blur-2xl opacity-60 sm:opacity-50"
          />
          <div className="absolute inset-0 bg-gradient-to-br from-brand-primary/35 via-brand-bg/70 to-brand-accent2/35 sm:from-brand-primary/25 sm:via-brand-bg/60 sm:to-brand-accent2/25" />
          <div className="absolute inset-0 bg-brand-bg/75 sm:bg-brand-bg/70" />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-brand-bg/50 to-brand-bg sm:via-brand-bg/40" />
        </div>
      )}

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
        <ProductDetailClient product={product} />
        <ProductReviews slug={product.slug} productName={product.name} />
        <RelatedProducts products={relatedProducts} />
      </div>
    </div>
  );
}
