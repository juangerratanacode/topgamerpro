-- Borrado suave de paquetes (product_variations).
--
-- Un paquete que ya se vendió no se puede borrar de verdad (order_items lo
-- referencia). Desde el admin, al "borrarlo", se marca con archived_at y deja
-- de ofrecerse en la tienda y en el admin, pero sigue existiendo para que los
-- pedidos viejos y sus ganancias no cambien.
--
-- Seguro de correr más de una vez. No borra ni modifica datos: la columna
-- nueva arranca vacía (null = paquete activo) en todos los paquetes actuales.

alter table public.product_variations
  add column if not exists archived_at timestamptz;

comment on column public.product_variations.archived_at is
  'Si tiene fecha, el paquete está archivado: no se ofrece en la tienda ni en el admin, pero se conserva por los pedidos que lo referencian.';

-- Índice para leer rápido los paquetes activos de cada juego.
create index if not exists product_variations_active_idx
  on public.product_variations (product_id)
  where archived_at is null;
