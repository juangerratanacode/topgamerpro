-- Costos base y ganancia. Correr UNA vez en Supabase > SQL Editor.
-- Tablas privadas (RLS activo y SIN políticas): solo las lee el servidor con
-- la service role. Así el costo de cada paquete nunca queda expuesto en la
-- tienda pública.

create table if not exists variation_costs (
  variation_id uuid primary key references product_variations(id) on delete cascade,
  cost_usd numeric not null check (cost_usd >= 0),
  updated_at timestamptz not null default now()
);
alter table variation_costs enable row level security;

create table if not exists order_item_costs (
  order_item_id uuid primary key references order_items(id) on delete cascade,
  cost_usd numeric not null check (cost_usd >= 0)
);
alter table order_item_costs enable row level security;
