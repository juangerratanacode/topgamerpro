// Config general del sitio. Los datos bancarios se configuran por variable
// de entorno.

// Número que recibe los pedidos, el soporte y el contacto por WhatsApp. Se
// define solo acá: es público de todos modos, y la variable
// NEXT_PUBLIC_WHATSAPP_NUMBER que pudiera quedar en Vercel ya no se usa.
export const WHATSAPP_NUMBER = "+584242016935";

export const PAYMENT_INFO = {
  pagoMovil: {
    banco: process.env.PAGO_MOVIL_BANCO || "Banesco (0134)",
    telefono: process.env.PAGO_MOVIL_TELEFONO || "0412-3542332",
    cedula: process.env.PAGO_MOVIL_CEDULA || "V-27894619",
  },
  paypal: {
    correo: process.env.PAYPAL_CORREO || "pagos@novatop.com",
  },
};

// Reglas de validación de campos de juego (mínimo 4 caracteres,
// igual que el "Escudo Anti-Trampas" del snippet original).
export const MIN_FIELD_LENGTH = 4;
