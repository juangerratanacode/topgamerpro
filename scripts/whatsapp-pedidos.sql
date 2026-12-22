-- Número de WhatsApp que recibe las comandas, editable desde
-- Panel admin > Métodos de Pago. Correr UNA vez en Supabase > SQL Editor.
-- Si queda vacío, el checkout usa el número fijo de lib/constants.ts.
alter table public.payment_settings add column if not exists whatsapp_orders text;
