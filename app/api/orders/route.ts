import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getMaintenance } from "@/lib/maintenance.server";
import { requireAdmin } from "@/lib/adminAuth";
import { sendOrderStatusEmail } from "@/lib/orderEmail";
import { sendTelegramOrderNotification } from "@/lib/telegramNotify";
import { updateOrderStatus } from "@/lib/orderStatus";
import { getNetPointsBalance, maxRedeemablePoints, pointsToUsd, POINTS_REDEMPTION_STEP } from "@/lib/loyalty";
import { getCartTotalForMethod } from "@/lib/pricing";
import { isActiveVariation } from "@/lib/productUtils";
import { verifyTurnstileToken } from "@/lib/verifyTurnstile";
import { unverifiedOrderLimitExceeded } from "@/lib/unverifiedOrderLimit";
import type { CartItem, CustomerInfo, Currency, PaymentMethodId } from "@/lib/types";

export const dynamic = "force-dynamic";
// Por defecto Vercel corta la función a los 10s — menos de lo que puede
// tardar en el peor caso (Turnstile + Auth + subir el comprobante + varias
// consultas a la base). Sin esto, el límite de 20s de Promise.race de acá
// abajo nunca llegaría a dispararse: Vercel mataría la función antes.
export const maxDuration = 25;

interface CreateOrderBody {
  customer: CustomerInfo;
  items: CartItem[];
  currency: Currency;
  payment: { method: PaymentMethodId; reference: string; receiptDataUrl?: string | null };
  totalUsd: number;
  totalConverted?: number;
  pointsRedeemed?: number;
  turnstileToken?: string;
  // El cliente marcó "Confirmo que mi cuenta de eFootball está vinculada a
  // un Konami ID" (obligatorio si algún paquete es de un producto con
  // requires_konami_id).
  konamiConfirmed?: boolean;
}

// Crea un pedido nuevo: sube el comprobante (si vino) a Storage y guarda
// la orden + sus líneas en Supabase.
//
// Ninguna de las llamadas de acá abajo (verificar el token de sesión con
// Supabase Auth, el captcha con Cloudflare, subir la foto, insertar en la
// base) tiene límite de tiempo propio — si cualquiera de esos servicios
// externos se cuelga, ANTES la función entera se quedaba esperando sin
// límite y el navegador del cliente nunca recibía nada (ni error ni
// éxito), sin importar su conexión: la pestaña de WhatsApp se quedaba
// pegada en "Confirmando tu pedido..." para siempre. Con Promise.race
// acá se garantiza una respuesta dentro de 20s pase lo que pase.
export async function POST(req: NextRequest) {
  // Con el sitio en mantenimiento no se aceptan pedidos nuevos (aunque
  // alguien tenga el checkout abierto de antes).
  // Si la consulta falla, getMaintenance devuelve "apagado" y el pedido sigue.
  const maintenance = await getMaintenance().catch(() => null);
  if (maintenance?.enabled) {
    return NextResponse.json(
      { error: "Estamos en mantenimiento. Intenta de nuevo más tarde." },
      { status: 503 }
    );
  }
  try {
    return await Promise.race([
      handleCreateOrder(req),
      new Promise<NextResponse>((resolve) =>
        setTimeout(
          () =>
            resolve(
              NextResponse.json(
                { error: "El pedido está tardando demasiado en procesarse. Intenta de nuevo." },
                { status: 504 }
              )
            ),
          20000
        )
      ),
    ]);
  } catch (err) {
    console.error("Error inesperado creando el pedido:", err);
    return NextResponse.json({ error: "No se pudo crear el pedido. Intenta de nuevo." }, { status: 500 });
  }
}

// Sube el comprobante (si vino) a Storage — separado de handleCreateOrder
// para poder arrancarlo en paralelo con la validación de precios y de
// sesión, en vez de esperar a que esas dos terminen primero.
async function uploadReceipt(
  receiptDataUrl: string | null | undefined
): Promise<{ receiptUrl: string | null; receiptShortUrl: string | null }> {
  if (!supabaseAdmin || !receiptDataUrl) return { receiptUrl: null, receiptShortUrl: null };

  const match = receiptDataUrl.match(/^data:(.+);base64,(.+)$/);
  if (!match) return { receiptUrl: null, receiptShortUrl: null };

  const [, mime, base64] = match;
  const ext = mime.split("/")[1] || "png";
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const buffer = Buffer.from(base64, "base64");
  const { error: uploadError } = await supabaseAdmin.storage
    .from("receipts")
    .upload(path, buffer, { contentType: mime, upsert: false, cacheControl: "31536000" });

  if (uploadError) return { receiptUrl: null, receiptShortUrl: null };

  const { data: publicUrl } = supabaseAdmin.storage.from("receipts").getPublicUrl(path);
  return {
    receiptUrl: publicUrl.publicUrl,
    // Link con marca propia para el mensaje de WhatsApp — evita mostrarle
    // al cliente el dominio técnico de Supabase en el chat.
    receiptShortUrl: `https://www.topgamerpro.com/api/r/${path}`,
  };
}

async function handleCreateOrder(req: NextRequest): Promise<NextResponse> {
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase no configurado" }, { status: 500 });

  const body = (await req.json()) as CreateOrderBody;
  const { customer, items, currency, payment, totalConverted: clientTotalConverted } = body;

  if (!Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ error: "El carrito está vacío." }, { status: 400 });
  }

  // Antes esto y las dos llamadas de más abajo (validar la sesión, subir
  // el comprobante) se esperaban una por una aunque ninguna depende del
  // resultado de la otra — cada round-trip a Supabase se sumaba al
  // siguiente en vez de correr al mismo tiempo, y eso era justo lo que
  // hacía que el salto a WhatsApp se sintiera lento incluso cuando todo
  // funcionaba bien. Ahora corren en paralelo.
  const variationIds = [...new Set(items.map((i) => i.variationId).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  const authHeader = req.headers.get("authorization");
  const authToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  const remoteIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;

  // Un invitado cuya verificación de Cloudflare nunca cargó puede pedir igual
  // (no se pierde la venta), pero con límite de pedidos. Va ANTES de subir
  // el comprobante para que un bot frenado no llene el Storage.
  const unverifiedGuest = !authToken && !body.turnstileToken;
  if (unverifiedGuest && process.env.TURNSTILE_SECRET_KEY) {
    const limited = await unverifiedOrderLimitExceeded(supabaseAdmin, {
      ip: remoteIp,
      email: customer.email,
      phone: customer.phone,
    });
    if (limited) {
      return NextResponse.json(
        { error: "Recibimos varios pedidos seguidos. Espera unos minutos e intenta de nuevo." },
        { status: 429 }
      );
    }
  }

  const [variationsResult, userResult, receiptResult] = await Promise.all([
    supabaseAdmin
      .from("product_variations")
      // "*" (y no una lista de columnas) para leer archived_at sin romper el
      // checkout si todavía no se corrió scripts/paquetes-archivados.sql.
      .select("*, products(requires_konami_id)")
      .in("id", variationIds.length > 0 ? variationIds : ["00000000-0000-0000-0000-000000000000"]),
    authToken ? supabaseAdmin.auth.getUser(authToken) : Promise.resolve(null),
    uploadReceipt(payment.receiptDataUrl),
  ]);

  const { data: realVariations, error: variationsError } = variationsResult;
  // Si el cliente tiene sesión iniciada, el front manda el access token en
  // el header Authorization — lo verificamos acá (nunca confiamos en un
  // user_id que venga en el body) para vincular el pedido a su cuenta y
  // que sume puntos e historial en /mi-cuenta. Si no hay token, o no es
  // válido, el pedido sigue como invitado (user_id null) sin romper el
  // checkout.
  const userId: string | null = userResult?.data.user?.id ?? null;
  const { receiptUrl, receiptShortUrl } = receiptResult;

  // Nunca se confía en item.unitPriceUsd/unitPriceUsdPaypal ni en el total
  // que manda el navegador — hasta acá se podía crear un pedido con
  // cualquier precio inventado (ej. $0.01) que después alguien con acceso
  // de admin (o, antes de este mismo commit, cualquier cuenta registrada)
  // podía autoconfirmar. Se recalcula todo desde los precios reales
  // guardados en product_variations, y solo se acepta el pedido si CADA
  // línea corresponde a un paquete real que sigue existiendo.
  if (variationsError) {
    return NextResponse.json({ error: variationsError.message }, { status: 500 });
  }

  // Un paquete archivado ya no se vende: se trata igual que uno que no
  // existe y el pedido se rechaza más abajo con "ya no está disponible".
  const activeVariations = (realVariations ?? []).filter(isActiveVariation);
  const realPriceById = new Map(
    activeVariations.map((v) => [
      v.id,
      { unitPriceUsd: Number(v.price_usd), unitPriceUsdPaypal: v.price_usd_paypal != null ? Number(v.price_usd_paypal) : undefined },
    ])
  );

  // La casilla de Konami ID se valida aquí también, para que no se pueda
  // saltar mandando el pedido directo a la API.
  const needsKonami = activeVariations.some((v: any) => {
    const product = Array.isArray(v.products) ? v.products[0] : v.products;
    return product?.requires_konami_id === true;
  });
  if (needsKonami && body.konamiConfirmed !== true) {
    return NextResponse.json(
      {
        error:
          "Para recargar eFootball debes confirmar que tu cuenta está vinculada a un Konami ID. Marca la casilla antes de confirmar el pedido.",
        code: "konami_required",
      },
      { status: 400 }
    );
  }

  const verifiedItems: CartItem[] = [];
  for (const item of items) {
    const real = realPriceById.get(item.variationId);
    if (!real) {
      return NextResponse.json(
        { error: "Uno de los paquetes de tu carrito ya no está disponible. Actualiza la página e intenta de nuevo." },
        { status: 400 }
      );
    }
    verifiedItems.push({ ...item, unitPriceUsd: real.unitPriceUsd, unitPriceUsdPaypal: real.unitPriceUsdPaypal });
  }

  const totalUsd = getCartTotalForMethod(verifiedItems, payment.method);
  // El total ya convertido a la moneda que eligió el cliente (Bs., etc.) es
  // solo para mostrar en el correo/WhatsApp — se reconstruye a partir de la
  // tasa implícita que mandó el navegador (totalConverted/totalUsd del
  // body), aplicada sobre el total YA verificado, en vez de usar el monto
  // convertido tal cual vino (que estaba atado al precio no verificado).
  const impliedRate =
    body.totalUsd > 0 && clientTotalConverted != null ? clientTotalConverted / body.totalUsd : null;
  const totalConverted = impliedRate != null ? totalUsd * impliedRate : undefined;

  // Anti-abuso: a un cliente con sesión no se le vuelve a pedir Turnstile
  // (ya lo resolvió una vez al crear la cuenta) — solo a invitados, que son
  // los que podrían spamear /api/orders sin fricción alguna. Los que vienen
  // sin token ya pasaron por el límite de más arriba.
  if (!userId && !unverifiedGuest && process.env.TURNSTILE_SECRET_KEY) {
    const verification = await verifyTurnstileToken(body.turnstileToken, remoteIp);
    if (!verification.success) {
      return NextResponse.json({ error: verification.error }, { status: 400 });
    }
  }

  // Canje de puntos: nunca se confía en el descuento que calculó el
  // navegador. `totalUsd`/`totalConverted` que llegan en el body son el
  // SUBTOTAL sin descontar — acá se recalcula el balance real del usuario
  // (mismo cálculo que /api/mi-cuenta/orders) y se valida que el canje
  // pedido sea legítimo antes de restar nada. Sin sesión, o sin puntos
  // pedidos, no hay descuento.
  const requestedPoints = body.pointsRedeemed ?? 0;
  let pointsRedeemed = 0;
  if (requestedPoints > 0) {
    if (!userId) {
      return NextResponse.json(
        { error: "Necesitas iniciar sesión para usar puntos." },
        { status: 401 }
      );
    }
    if (requestedPoints % POINTS_REDEMPTION_STEP !== 0) {
      return NextResponse.json(
        { error: `Los puntos se canjean en múltiplos de ${POINTS_REDEMPTION_STEP}.` },
        { status: 400 }
      );
    }
    const balance = await getNetPointsBalance(supabaseAdmin, userId);
    const maxAllowed = maxRedeemablePoints(totalUsd, balance.net);
    if (requestedPoints > maxAllowed) {
      return NextResponse.json(
        { error: "No tienes suficientes puntos disponibles para ese descuento." },
        { status: 400 }
      );
    }
    pointsRedeemed = requestedPoints;
  }

  const discountUsd = pointsToUsd(pointsRedeemed);
  const finalTotalUsd = Math.max(0, totalUsd - discountUsd);
  const discountRatio = totalUsd > 0 ? finalTotalUsd / totalUsd : 1;
  const finalTotalConverted =
    totalConverted != null ? totalConverted * discountRatio : undefined;

  const { data: order, error: orderError } = await supabaseAdmin
    .from("orders")
    .insert({
      customer_first_name: customer.firstName,
      customer_last_name: customer.lastName,
      customer_email: customer.email,
      customer_phone: customer.phone,
      user_id: userId,
      currency,
      payment_method: payment.method,
      payment_reference: payment.reference,
      receipt_url: receiptUrl,
      status: "pendiente",
      total_usd: finalTotalUsd,
      total_converted: finalTotalConverted ?? null,
    })
    .select()
    .single();

  if (orderError || !order) {
    return NextResponse.json({ error: orderError?.message ?? "Error creando la orden" }, { status: 500 });
  }

  const itemRows = verifiedItems.map((item) => ({
    order_id: order.id,
    product_id: /^[0-9a-f-]{36}$/i.test(item.productId) ? item.productId : null,
    product_slug: item.productSlug,
    product_name: item.productName,
    variation_id: /^[0-9a-f-]{36}$/i.test(item.variationId) ? item.variationId : null,
    variation_label: item.variationLabel,
    unit_price_usd: item.unitPriceUsd,
    unit_price_usd_paypal: item.unitPriceUsdPaypal ?? null,
    quantity: item.quantity,
    game_fields: item.gameFields,
    reloadly_product_id: item.reloadlyProductId ?? null,
  }));

  if (itemRows.length > 0) {
    const { data: insertedItems, error: itemsError } = await supabaseAdmin
      .from("order_items")
      .insert(itemRows)
      .select("id, variation_id");
    if (itemsError) {
      return NextResponse.json({ error: itemsError.message }, { status: 500 });
    }

    // Foto del costo base al momento de la venta (para calcular ganancia
    // real aunque después cambie el costo del paquete). Va en una tabla
    // privada aparte; un fallo acá nunca debe romper el checkout.
    try {
      const vIds = Array.from(new Set(itemRows.map((r) => r.variation_id).filter(Boolean))) as string[];
      if (vIds.length > 0 && insertedItems) {
        const { data: costs } = await supabaseAdmin
          .from("variation_costs")
          .select("variation_id, cost_usd")
          .in("variation_id", vIds);
        const costByVariation = new Map((costs ?? []).map((c: any) => [c.variation_id as string, Number(c.cost_usd)]));
        const snapshots = insertedItems
          .filter((it: any) => it.variation_id && costByVariation.has(it.variation_id))
          .map((it: any) => ({ order_item_id: it.id, cost_usd: costByVariation.get(it.variation_id) }));
        if (snapshots.length > 0) await supabaseAdmin.from("order_item_costs").insert(snapshots);
      }
    } catch (err) {
      console.error("No se pudo guardar el costo del pedido:", err);
    }
  }

  // El canje se registra recién ACÁ, con la orden ya creada — si algo
  // falla antes de este punto, no queremos puntos gastados sin un pedido
  // real detrás. Un fallo acá tampoco debe romper la respuesta del
  // checkout: en el peor caso el cliente obtuvo el descuento sin que
  // quede el registro, algo a revisar manualmente, pero no bloquear la venta.
  if (userId && pointsRedeemed > 0) {
    const { error: redemptionError } = await supabaseAdmin.from("loyalty_redemptions").insert({
      user_id: userId,
      points_used: pointsRedeemed,
      usd_value: discountUsd,
      order_id: order.id,
    });
    if (redemptionError) {
      console.error("Error registrando el canje de puntos:", redemptionError);
    }
  }

  // El pedido ya quedó guardado — el correo y el aviso de Telegram son un
  // extra sobre la confirmación por WhatsApp, así que un fallo acá no debe
  // tumbar la respuesta ni hacer que el cliente vea un error de checkout.
  //
  // Antes esto se esperaba (await) ANTES de responder — el checkout abre
  // una pestaña en blanco que recién redirige a WhatsApp cuando esta
  // respuesta llega, así que cada segundo que tardaban Resend/Telegram en
  // contestar era un segundo de pantalla en blanco para el cliente en su
  // celular. waitUntil() le dice a Vercel "seguí corriendo esto en
  // segundo plano" sin bloquear la respuesta — el cliente ve WhatsApp casi
  // al instante, y el correo/aviso igual se terminan de mandar.
  const emailParams = {
    customer,
    items: verifiedItems,
    method: payment.method,
    orderId: order.id,
    totalUsd: finalTotalUsd,
    currency,
    totalConverted: finalTotalConverted ?? finalTotalUsd,
    createdAt: new Date(order.created_at ?? Date.now()),
  };
  waitUntil(
    Promise.all([
      sendOrderStatusEmail("recibido", emailParams),
      sendTelegramOrderNotification({
        customer,
        items: verifiedItems,
        method: payment.method,
        reference: payment.reference,
        orderId: order.id,
        totalUsd: finalTotalUsd,
        currency,
        totalConverted: finalTotalConverted ?? finalTotalUsd,
        receiptUrl,
      }),
    ])
  );

  return NextResponse.json({ orderId: order.id, status: order.status, receiptUrl, receiptShortUrl });
}

// Lista de pedidos para el panel admin (con sus líneas).
export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: "No autorizado" }, { status: auth.status });
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase no configurado" }, { status: 500 });

  const { data, error } = await supabaseAdmin
    .from("orders")
    .select("*, order_items(*, order_item_costs(cost_usd))")
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Costo actual por paquete: respaldo para pedidos viejos que no tienen la
  // foto del costo al momento de la venta.
  const { data: costRows } = await supabaseAdmin.from("variation_costs").select("variation_id, cost_usd");
  const currentCost = new Map((costRows ?? []).map((c: any) => [c.variation_id as string, Number(c.cost_usd)]));

  const orders = (data ?? []).map((o: any) => ({
    id: o.id,
    createdAt: o.created_at,
    customer: {
      firstName: o.customer_first_name,
      lastName: o.customer_last_name,
      email: o.customer_email,
      phone: o.customer_phone,
    },
    items: (o.order_items ?? []).map((it: any) => ({
      cartItemId: it.id,
      productId: it.product_id,
      productSlug: it.product_slug,
      productName: it.product_name,
      variationId: it.variation_id,
      variationLabel: it.variation_label,
      unitPriceUsd: Number(it.unit_price_usd),
      unitPriceUsdPaypal: it.unit_price_usd_paypal != null ? Number(it.unit_price_usd_paypal) : undefined,
      quantity: it.quantity,
      gameFields: it.game_fields ?? [],
      reloadlyProductId: it.reloadly_product_id,
      costUsd: (() => {
        const snap = Array.isArray(it.order_item_costs) ? it.order_item_costs[0] : it.order_item_costs;
        if (snap?.cost_usd != null) return Number(snap.cost_usd);
        return it.variation_id ? currentCost.get(it.variation_id) : undefined;
      })(),
      // "editada": el costo guardado de esta línea no coincide con el costo
      // actual del catálogo (lo cambió el admin desde Pedidos → Editar).
      costEdited: (() => {
        const snap = Array.isArray(it.order_item_costs) ? it.order_item_costs[0] : it.order_item_costs;
        if (snap?.cost_usd == null) return false;
        const cat = it.variation_id ? currentCost.get(it.variation_id) : undefined;
        return cat == null || Math.abs(cat - Number(snap.cost_usd)) > 0.000001;
      })(),
    })),
    currency: o.currency,
    payment: {
      method: o.payment_method,
      reference: o.payment_reference,
      receiptDataUrl: o.receipt_url,
    },
    totalUsd: Number(o.total_usd),
    // Total en la moneda del pedido (Bs. en Pago Móvil) calculado al crearlo,
    // con la tasa de ese momento. null en pedidos muy viejos que no lo guardaban.
    totalConverted: o.total_converted != null ? Number(o.total_converted) : null,
    status: o.status,
  }));

  return NextResponse.json({ orders });
}

// Cambiar el estado de un pedido (confirmar / rechazar / volver a pendiente).
// Al confirmar o rechazar, le avisamos al cliente por correo — igual que la
// confirmación de recepción, un fallo acá nunca debe romper el cambio de
// estado en sí.
export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: "No autorizado" }, { status: auth.status });

  const { id, status } = (await req.json()) as { id: string; status: string };
  const result = await updateOrderStatus(id, status);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 });

  return NextResponse.json({ ok: true });
}
