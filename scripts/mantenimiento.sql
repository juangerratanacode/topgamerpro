-- Modo mantenimiento. Correr UNA vez en Supabase > SQL Editor.
-- Se puede volver a correr sin problema (no borra el estado guardado).
create table if not exists public.site_settings (
  id int primary key default 1 check (id = 1),
  maintenance_enabled boolean not null default false,
  maintenance_message text,
  maintenance_eta text,
  updated_at timestamptz not null default now()
);
insert into public.site_settings (id) values (1) on conflict (id) do nothing;

alter table public.site_settings enable row level security;

-- Lectura pública: solo dice si el sitio está en mantenimiento y el mensaje
-- que ve el visitante (nada sensible). El middleware la lee con la anon key.
drop policy if exists "site_settings lectura publica" on public.site_settings;
create policy "site_settings lectura publica" on public.site_settings
  for select to anon, authenticated using (true);

-- Escritura solo con service role (que se salta RLS): no hay políticas de
-- insert/update/delete y además se quitan los permisos a anon/authenticated.
revoke insert, update, delete, truncate on public.site_settings from anon, authenticated;
grant select on public.site_settings to anon, authenticated;
