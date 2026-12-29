import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/adminAuth";
import { dedupeProducts, isActiveVariation } from "@/lib/productUtils";
import type { Product } from "@/lib/types";
import { revalidateCatalog } from "@/lib/revalidateCatalog";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: "No autorizado" }, { status: auth.status });
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase no configurado" }, { status: 500 });

  const { data: rows, error } = await supabaseAdmin
    .from("products")
    .select("*, product_variations(*)")
    .order("sort_order", { ascending: true })
    .order("sort_order", { referencedTable: "product_variations", ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Costos base (tabla privada, solo service role). Si no se pueden leer se
  // corta acá: un catálogo cargado sin costos, al guardarse, los borraría
  // todos (el PUT limpia los paquetes que llegan sin costo).
  const { data: costRows, error: costError } = await supabaseAdmin
    .from("variation_costs")
    .select("variation_id, cost_usd");
  if (costError) {
    return NextResponse.json({ error: `No se pudieron leer los costos: ${costError.message}` }, { status: 500 });
  }
  const costById = new Map((costRows ?? []).map((c: any) => [c.variation_id as string, Number(c.cost_usd)]));

  const products: Product[] = (rows ?? []).map((row: any) => ({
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
    // Los paquetes archivados no se muestran ni se pueden editar en el admin.
    variations: (row.product_variations ?? []).filter(isActiveVariation).map((v: any) => ({
      id: v.id,
      label: v.label,
      priceUsd: Number(v.price_usd),
      priceUsdPaypal: v.price_usd_paypal != null ? Number(v.price_usd_paypal) : undefined,
      icon: v.icon,
      iconImageUrl: v.icon_image_url ?? undefined,
      reloadlyProductId: v.reloadly_product_id ?? undefined,
      fieldsOverride: v.fields_override ?? undefined,
      costUsd: costById.get(v.id),
    })),
  }));

  return NextResponse.json({ products: dedupeProducts(products) });
}

// Reemplazo completo del catálogo (mismo patrón que el localStorage
// original: el admin edita en memoria y esto persiste el array entero).
//
// Las páginas públicas del catálogo están cacheadas: en cuanto este guardado
// toca la base (aunque falle a la mitad) se borra esa caché, para que el
// cambio se vea al instante en el sitio público.
export async function PUT(req: NextRequest) {
  const touched = { wrote: false, slugs: new Set<string>() };
  try {
    return await saveCatalog(req, touched);
  } finally {
    if (touched.wrote) revalidateCatalog(touched.slugs);
  }
}

async function saveCatalog(req: NextRequest, touched: { wrote: boolean; slugs: Set<string> }) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: "No autorizado" }, { status: auth.status });
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase no configurado" }, { status: 500 });

  const { products: rawProducts } = (await req.json()) as { products: Product[] };
  if (!Array.isArray(rawProducts)) {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  // Defensa contra estado corrupto del cliente (ej. una pestaña vieja del
  // admin que quedó abierta con datos de antes de una limpieza manual, y
  // termina reescribiéndolos al guardar sin que el usuario lo note): sin
  // importar qué mande el navegador, el servidor nunca persiste un
  // producto repetido por slug ni un paquete repetido por nombre dentro
  // del mismo producto. Se queda con la ÚLTIMA aparición de cada uno —
  // es la más reciente en el array tal como lo arma el admin.
  const productsBySlug = new Map<string, Product>();
  for (const p of rawProducts) productsBySlug.set(p.slug, p);
  const products = Array.from(productsBySlug.values());

  // slugs que ya no están en el array recibido => se borraron en el admin
  const { data: existing } = await supabaseAdmin.from("products").select("id, slug");
  const incomingSlugs = new Set(products.map((p) => p.slug));
  const deletedRows = (existing ?? []).filter((e) => !incomingSlugs.has(e.slug));
  const toDelete = deletedRows.map((e) => e.id);

  // Desde acá se escribe en la base: hay que revalidar las páginas
  // públicas pase lo que pase (incluidos los productos borrados).
  touched.wrote = true;
  for (const slug of incomingSlugs) touched.slugs.add(slug);
  for (const row of deletedRows) touched.slugs.add(row.slug);
  if (toDelete.length > 0) {
    await supabaseAdmin.from("products").delete().in("id", toDelete);
  }

  const skippedDeletions: { product: string; id: string; reason: string }[] = [];
  const archivedVariations: { product: string; id: string }[] = [];
  let costWarning: string | null = null;

  for (const [index, p] of products.entries()) {
    const { data: upserted, error } = await supabaseAdmin
      .from("products")
      .upsert(
        {
          slug: p.slug,
          name: p.name,
          short_description: p.shortDescription ?? null,
          description: p.description ?? null,
          image_url: p.imageUrl ?? null,
          // La columna "category" ya no se usa desde la app (la tarjeta de
          // producto usa el nombre directo) ni se puede editar aparte desde
          // el admin — eso fue justo lo que causó que "Dream League Soccer"
          // se quedara con el valor por defecto "Nuevo Juego" para siempre,
          // sin ninguna forma de corregirlo desde la UI. Se sigue mandando
          // el nombre acá solo para no tener que migrar la columna (que es
          // NOT NULL), nunca más se lee de vuelta.
          category: p.name,
          genre: p.genre,
          requires_activision_link: p.requiresActivisionLink ?? false,
          requires_konami_id: p.requiresKonamiId ?? false,
          related_slugs: p.relatedSlugs ?? [],
          requires_device_selection: p.requiresDeviceSelection ?? false,
          device_icons: p.deviceIcons ?? {},
          fields: p.fields ?? [],
          sort_order: index,
        },
        { onConflict: "slug" }
      )
      .select()
      .single();

    if (error || !upserted) {
      return NextResponse.json({ error: error?.message ?? "Error guardando producto" }, { status: 500 });
    }

    // select("*") y no una lista de columnas: así funciona igual antes y
    // después de correr scripts/paquetes-archivados.sql (archived_at).
    const { data: existingVariations } = await supabaseAdmin
      .from("product_variations")
      .select("*")
      .eq("product_id", upserted.id);
    const activeRows = (existingVariations ?? []).filter(isActiveVariation);
    const archivedRows = (existingVariations ?? []).filter((v) => !isActiveVariation(v));
    const archivedIds = new Set(archivedRows.map((v) => v.id as string));
    const archivedIdByLabel = new Map(archivedRows.map((v) => [v.label as string, v.id as string]));

    // Un paquete archivado nunca vuelve por un guardado: si una pestaña vieja
    // del admin todavía lo tiene (con su id real), se ignora.
    const variationsByLabel = new Map<string, (typeof p.variations)[number]>();
    for (const v of p.variations) {
      if (archivedIds.has(v.id)) continue;
      variationsByLabel.set(v.label.trim().toLowerCase(), v);
    }
    const dedupedVariations = Array.from(variationsByLabel.values());

    // Antes esto era "borrar todo lo que tenga este producto, después
    // insertar todo de nuevo". El problema: si algún paquete ya tiene un
    // pedido real asociado (order_items.variation_id lo referencia), el
    // DELETE completo fallaba por la foreign key — y como el resultado de
    // ese delete nunca se chequeaba, el código seguía igual e insertaba el
    // set nuevo ENCIMA del viejo (que nunca se había borrado). Eso era la
    // causa real de los paquetes duplicados, no un bug de lectura.
    //
    // Ahora se sincroniza por id: real UUID existente = UPDATE, id
    // temporal del cliente (o sin id) = INSERT nuevo, y solo se borran los
    // ids que existían antes y ya no vienen en el array — si ese borrado
    // puntual falla por tener pedidos reales, se omite ese paquete en vez
    // de tumbar el guardado entero, y se avisa en la respuesta.
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    // Solo los paquetes activos cuentan como "existentes": los archivados no
    // se actualizan ni se intentan borrar de nuevo.
    const existingIds = new Set(activeRows.map((v) => v.id as string));

    const toUpdate = dedupedVariations.filter((v) => UUID_RE.test(v.id) && existingIds.has(v.id));
    const toInsert = dedupedVariations.filter((v) => !UUID_RE.test(v.id) || !existingIds.has(v.id));
    const keptIds = new Set(toUpdate.map((v) => v.id));
    const idsToRemove = [...existingIds].filter((id) => !keptIds.has(id));

    for (const [vIndex, v] of dedupedVariations.entries()) {
      const row = {
        label: v.label,
        price_usd: v.priceUsd,
        price_usd_paypal: v.priceUsdPaypal ?? null,
        icon: v.icon,
        icon_image_url: v.iconImageUrl ?? null,
        reloadly_product_id: v.reloadlyProductId ?? null,
        fields_override: v.fieldsOverride ?? null,
        sort_order: vIndex,
      };
      if (toUpdate.includes(v)) {
        const { error: updError } = await supabaseAdmin
          .from("product_variations")
          .update(row)
          .eq("id", v.id);
        if (updError) return NextResponse.json({ error: updError.message }, { status: 500 });
      } else if (toInsert.includes(v) && archivedIdByLabel.has(v.label)) {
        // El admin creó un paquete NUEVO con el mismo nombre exacto que uno
        // archivado: la base no admite dos con el mismo nombre en un juego,
        // así que se reactiva esa fila con los datos nuevos en vez de
        // duplicarla. Los pedidos viejos no cambian: guardan su propio
        // nombre, precio y costo.
        const { error: restoreError } = await supabaseAdmin
          .from("product_variations")
          .update({ ...row, archived_at: null })
          .eq("id", archivedIdByLabel.get(v.label)!);
        if (restoreError) return NextResponse.json({ error: restoreError.message }, { status: 500 });
      } else if (toInsert.includes(v)) {
        const { error: insError } = await supabaseAdmin
          .from("product_variations")
          .insert({ ...row, product_id: upserted.id });
        if (insError) {
          // Choque contra el constraint único (product_id, label): significa
          // que ya existe una fila con esta etiqueta para este producto —
          // típicamente porque el navegador todavía tenía el id temporal de
          // un paquete que en realidad ya se había guardado antes (el
          // estado del cliente no se había refrescado con el id real). En
          // vez de fallar el guardado entero, se actualiza esa fila
          // existente en lugar de insertar una nueva.
          if (insError.code === "23505") {
            const { error: fallbackError } = await supabaseAdmin
              .from("product_variations")
              .update(row)
              .eq("product_id", upserted.id)
              .eq("label", v.label);
            if (fallbackError) {
              return NextResponse.json({ error: fallbackError.message }, { status: 500 });
            }
          } else {
            return NextResponse.json({ error: insError.message }, { status: 500 });
          }
        }
      }
    }

    // Costos base: se guardan aparte en variation_costs (privada). Se
    // resuelven los ids reales por etiqueta porque los paquetes recién
    // insertados todavía no tenían id definitivo en el cliente.
    const { data: finalVarsRaw } = await supabaseAdmin
      .from("product_variations")
      .select("*")
      .eq("product_id", upserted.id);
    // Los costos de un paquete archivado no se tocan: los pedidos viejos sin
    // foto de costo los siguen usando para calcular la ganancia.
    const finalVars = (finalVarsRaw ?? []).filter(isActiveVariation);
    const idByLabel = new Map(finalVars.map((fv: any) => [String(fv.label).trim().toLowerCase(), fv.id as string]));
    const costUpserts: { variation_id: string; cost_usd: number; updated_at: string }[] = [];
    const costClears: string[] = [];
    for (const v of dedupedVariations) {
      const realId = idByLabel.get(v.label.trim().toLowerCase());
      if (!realId) continue;
      if (typeof v.costUsd === "number" && v.costUsd > 0) {
        costUpserts.push({ variation_id: realId, cost_usd: v.costUsd, updated_at: new Date().toISOString() });
      } else {
        costClears.push(realId);
      }
    }
    if (costUpserts.length > 0) {
      const { error: costError } = await supabaseAdmin.from("variation_costs").upsert(costUpserts, { onConflict: "variation_id" });
      if (costError) costWarning = `No se pudieron guardar los costos: ${costError.message}`;
    }
    if (costClears.length > 0) {
      await supabaseAdmin.from("variation_costs").delete().in("variation_id", costClears);
    }

    for (const id of idsToRemove) {
      const { error: delError } = await supabaseAdmin.from("product_variations").delete().eq("id", id);
      // 23503 = el paquete tiene pedidos (order_items lo referencia): no se
      // borra, se archiva. Desaparece de la tienda y del admin, pero los
      // pedidos viejos conservan su nombre, precio y costo.
      if (delError?.code === "23503") {
        const { error: archiveError } = await supabaseAdmin
          .from("product_variations")
          .update({ archived_at: new Date().toISOString() })
          .eq("id", id);
        if (!archiveError) {
          archivedVariations.push({ product: p.name, id });
          continue;
        }
        skippedDeletions.push({
          product: p.name,
          id,
          reason: `Tiene pedidos y no se pudo archivar (¿ya corriste scripts/paquetes-archivados.sql?): ${archiveError.message}`,
        });
        continue;
      }
      if (delError) {
        // No se pudo borrar (típicamente: tiene pedidos reales asociados).
        // Se deja el paquete en la base en vez de fallar todo el guardado
        // — va a seguir apareciendo en la lista hasta que se le quiten
        // esos pedidos, pero eso es preferible a perder el historial.
        skippedDeletions.push({ product: p.name, id, reason: delError.message });
      }
    }
  }

  return NextResponse.json({
    ok: true,
    ...(costWarning && { costWarning }),
    ...(archivedVariations.length > 0 && { archivedVariations }),
    ...(skippedDeletions.length > 0 && {
      warning: `No se pudieron eliminar ${skippedDeletions.length} paquete(s) porque tienen pedidos asociados.`,
      skippedDeletions,
    }),
  });
}
