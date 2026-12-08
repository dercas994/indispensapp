-- =====================================================================
--  Memoria dei prodotti, lista della spesa, prezzi e scontrini
-- =====================================================================
alter table public.products add column if not exists price numeric check (price is null or price >= 0);
alter table public.session_items add column if not exists price numeric;
alter table public.product_events add column if not exists price numeric;
alter table public.session_photos add column if not exists is_receipt boolean not null default false;

-- Memoria: cosa si compra di solito in questa casa e quanto dura davvero
create table if not exists public.product_memory (
  hub_id        uuid not null references public.hubs(id) on delete cascade,
  key           text not null,             -- nome + marca normalizzati
  name          text not null,
  brand         text not null default '',
  size          text not null default '',
  category      text not null default 'altro',
  location      text not null default 'dispensa',
  thumb_path    text,
  typical_days  int,                       -- dall'acquisto alla scadenza (date lette)
  open_days     int,                       -- quanto dura una volta aperto
  last_price    numeric,
  times         int not null default 1,
  updated_at    timestamptz not null default now(),
  primary key (hub_id, key)
);
alter table public.product_memory enable row level security;
create policy "memoria hub" on public.product_memory for select to authenticated using ((select is_hub_member(hub_id)));

create or replace function public.memory_key(p_name text, p_brand text)
returns text language sql immutable set search_path = public as $$
  select lower(regexp_replace(trim(coalesce(p_name, '')) || '|' || trim(coalesce(p_brand, '')), '\s+', ' ', 'g'))
$$;

create or replace function public.remember_product()
returns trigger language plpgsql security definer set search_path = public as $$
declare d int;
begin
  d := case when new.expiry_source = 'letta' and new.expires_on is not null then new.expires_on - new.created_at::date end;
  if d is not null and d < 0 then d := null; end if;
  insert into product_memory as m (hub_id, key, name, brand, size, category, location, thumb_path, typical_days, last_price)
  values (new.hub_id, memory_key(new.name, new.brand), new.name, new.brand, new.size, new.category, new.location, new.thumb_path, d, new.price)
  on conflict (hub_id, key) do update set
    name = excluded.name, size = coalesce(nullif(excluded.size, ''), m.size), category = excluded.category,
    location = case when new.frozen_on is null then excluded.location else m.location end,
    thumb_path = coalesce(excluded.thumb_path, m.thumb_path),
    typical_days = case when excluded.typical_days is null then m.typical_days
                        when m.typical_days is null then excluded.typical_days
                        else round((m.typical_days * least(m.times, 5) + excluded.typical_days) / (least(m.times, 5) + 1.0)) end,
    last_price = coalesce(excluded.last_price, m.last_price),
    times = m.times + 1, updated_at = now();
  return new;
end $$;
create trigger products_remember after insert on public.products
  for each row execute function public.remember_product();

-- Lista della spesa condivisa dell'hub
create table if not exists public.shopping_list (
  id          uuid primary key default gen_random_uuid(),
  hub_id      uuid not null references public.hubs(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  category    text not null default 'altro',
  qty         text not null default '' check (char_length(qty) <= 20),
  checked     boolean not null default false,
  added_by    uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  checked_at  timestamptz
);
create index if not exists shopping_list_hub on public.shopping_list(hub_id, checked, created_at);
alter table public.shopping_list enable row level security;
create policy "lista hub" on public.shopping_list for all to authenticated
  using ((select is_hub_member(hub_id))) with check ((select is_hub_member(hub_id)));

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shopping_list') then
    alter publication supabase_realtime add table public.shopping_list;
  end if;
end $$;

-- Usato/buttato: ora ricorda anche il prezzo (per gli euro sprecati)
create or replace function public.use_product(p_product uuid, p_kind text, p_amount numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare p products; amt numeric; left_qty numeric; ev uuid;
begin
  if p_kind not in ('consumato', 'buttato') then raise exception 'Tipo non valido'; end if;
  select * into p from products where id = p_product for update;
  if not found or not is_hub_member(p.hub_id) then raise exception 'Prodotto non trovato'; end if;
  if p.status <> 'attivo' then raise exception 'Prodotto già chiuso'; end if;
  amt := least(coalesce(p_amount, p.quantity), p.quantity);
  if amt <= 0 then raise exception 'Quantità non valida'; end if;
  left_qty := round(p.quantity - amt, 3);
  insert into product_events (hub_id, product_id, name, category, kind, amount, price, prev, by_user)
  values (p.hub_id, p.id, p.name, p.category, p_kind, amt, p.price,
          jsonb_build_object('quantity', p.quantity, 'status', p.status, 'opened_on', p.opened_on), auth.uid())
  returning id into ev;
  if left_qty <= 0.001 then
    update products set quantity = 0, status = p_kind where id = p.id;
  else
    update products set quantity = left_qty, opened_on = coalesce(opened_on, current_date) where id = p.id;
  end if;
  return ev;
end $$;

-- Annulla: ripristina anche "aperto il"
create or replace function public.undo_event(p_event uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e product_events;
begin
  select * into e from product_events where id = p_event;
  if not found or not is_hub_member(e.hub_id) then raise exception 'Niente da annullare'; end if;
  if e.product_id is not null and e.prev is not null then
    update products set
      quantity = coalesce((e.prev->>'quantity')::numeric, quantity),
      status = coalesce(e.prev->>'status', status),
      location = coalesce(e.prev->>'location', location),
      opened_on = case when e.prev ? 'opened_on' then (e.prev->>'opened_on')::date else opened_on end,
      expires_on = case when e.prev ? 'expires_on' then (e.prev->>'expires_on')::date else expires_on end,
      expiry_source = case when e.prev ? 'expiry_source' then e.prev->>'expiry_source' else expiry_source end,
      frozen_on = case when e.prev ? 'frozen_on' then (e.prev->>'frozen_on')::date else frozen_on end
    where id = e.product_id;
  end if;
  delete from product_events where id = p_event;
end $$;

-- Conferma della spesa: porta anche il prezzo e spunta dalla lista quello che hai comprato
create or replace function public.confirm_session(p_session uuid)
returns int language plpgsql security definer set search_path = public as $$
declare s shopping_sessions; n int;
begin
  select * into s from shopping_sessions where id = p_session;
  if not found or not is_hub_member(s.hub_id) then raise exception 'Sessione non trovata'; end if;
  if s.status <> 'da_rivedere' and s.status <> 'in_pausa' then raise exception 'La sessione non è pronta'; end if;
  insert into products (hub_id, name, brand, size, category, barcode, quantity, location, expires_on, expiry_source, thumb_path, price, added_by)
  select s.hub_id, left(coalesce(nullif(trim(i.name), ''), 'Prodotto misterioso'), 80), left(i.brand, 60), left(i.size, 30), left(i.category, 30),
         left(i.barcode, 20), greatest(i.quantity, 0), i.location, i.expires_on, i.expiry_source, i.thumb_path, i.price, auth.uid()
    from session_items i where i.session_id = p_session and not i.discarded;
  get diagnostics n = row_count;
  update shopping_list l set checked = true, checked_at = now()
   where l.hub_id = s.hub_id and not l.checked and exists (
     select 1 from session_items i where i.session_id = p_session and not i.discarded and char_length(trim(l.name)) >= 3
       and (lower(i.name) like '%' || lower(trim(l.name)) || '%' or lower(trim(l.name)) like '%' || lower(i.name) || '%'));
  update shopping_sessions set status = 'completata', updated_at = now() where id = p_session;
  return n;
end $$;

grant execute on function public.memory_key(text, text) to authenticated;
