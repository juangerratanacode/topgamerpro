import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAdmin } from "@/lib/adminAuth";
import { WHATSAPP_NUMBER } from "@/lib/constants";

export const dynamic = "force-dynamic";

export interface PaymentSettings {
  pagoMovil: { banco: string; telefono: string; cedula: string; enabled: boolean };
  paypal: { correo: string; paypalMeUser: string; enabled: boolean };
  binance: { correoOId: string; nombre: string; enabled: boolean };
  whatsapp: { pedidos: string };
}

// Acepta "+58 424-201.69.35", "0424...", etc. Devuelve "+<código><número>"
// o null si no parece un número internacional válido.
function normalizeWhatsApp(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  // Número venezolano escrito como 0424... -> 58424...
  if (digits.length === 11 && digits.startsWith("0")) digits = "58" + digits.slice(1);
  if (digits.length < 10 || digits.length > 15) return null;
  return "+" + digits;
}

export async function GET() {
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase no configurado" }, { status: 500 });

  const { data, error } = await supabaseAdmin.from("payment_settings").select("*").eq("id", 1).single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // "enabled" es un campo nuevo — cualquier fila guardada antes de que
  // existiera no lo tiene, y de no default-earlo a true, un método ya
  // configurado y funcionando desaparecería del checkout con el próximo
  // deploy sin que el admin tocara nada.
  const settings: PaymentSettings = {
    pagoMovil: {
      banco: data.pago_movil?.banco ?? "",
      telefono: data.pago_movil?.telefono ?? "",
      cedula: data.pago_movil?.cedula ?? "",
      enabled: data.pago_movil?.enabled ?? true,
    },
    paypal: {
      correo: data.paypal?.correo ?? "",
      paypalMeUser: data.paypal?.paypalMeUser ?? "",
      enabled: data.paypal?.enabled ?? true,
    },
    // El registro puede traer la forma vieja ({ cuenta }) de antes de que
    // se agregaran estos campos — normalizamos acá para que nunca lleguen
    // "undefined" al checkout si el admin todavía no guardó nada nuevo.
    binance: {
      correoOId: data.binance?.correoOId ?? "",
      nombre: data.binance?.nombre ?? "",
      enabled: data.binance?.enabled ?? true,
    },
    // Si la columna todavía no existe o está vacía, se usa el número fijo.
    whatsapp: { pedidos: data.whatsapp_orders || WHATSAPP_NUMBER },
  };

  // Antes la tasa VES vivía solo en localStorage del navegador de quien la
  // configuraba — cada visitante veía un valor distinto (el default
  // hardcodeado en el código) según si había pasado por el admin o no.
  // Ahora es una fila más de esta misma tabla, así que un solo valor rige
  // para todo el mundo.
  const exchangeRates: Record<string, number> = data.exchange_rates ?? { VES: 130 };

  return NextResponse.json({ settings, exchangeRates });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (!auth.ok) return NextResponse.json({ error: "No autorizado" }, { status: auth.status });
  if (!supabaseAdmin) return NextResponse.json({ error: "Supabase no configurado" }, { status: 500 });

  const { settings, exchangeRates } = (await req.json()) as {
    settings?: PaymentSettings;
    exchangeRates?: Record<string, number>;
  };
  if (!settings && !exchangeRates) {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (settings) {
    patch.pago_movil = settings.pagoMovil;
    patch.paypal = settings.paypal;
    patch.binance = settings.binance;
    if (settings.whatsapp) {
      const numero = normalizeWhatsApp(settings.whatsapp.pedidos ?? "");
      if (!numero) {
        return NextResponse.json(
          { error: "El número de WhatsApp no es válido. Escríbelo con código de país, ej: +58 424 2016935" },
          { status: 400 }
        );
      }
      patch.whatsapp_orders = numero;
    }
  }
  if (exchangeRates) {
    patch.exchange_rates = exchangeRates;
  }

  const { error } = await supabaseAdmin.from("payment_settings").update(patch).eq("id", 1);

  if (error) {
    const missingColumn = error.message.includes("whatsapp_orders");
    return NextResponse.json(
      {
        error: missingColumn
          ? "Falta correr scripts/whatsapp-pedidos.sql en Supabase para poder guardar el número de WhatsApp."
          : error.message,
      },
      { status: 500 }
    );
  }
  return NextResponse.json({ ok: true });
}
