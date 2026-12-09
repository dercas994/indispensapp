-- =====================================================================
--  Indispensapp — schema del database (Supabase / Postgres)
--  La dispensa per sbadati distrattoni.
--  Applicato come migrazione "base"; le modifiche successive vanno in fondo.
-- =====================================================================

-- ---------------------------------------------------------------------
--  Profili e amministratore
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null default '' check (char_length(display_name) <= 40),
  current_hub   uuid,
  created_at    timestamptz not null default now()
);

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create or replace function public.is_app_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where user_id = auth.uid())
$$;

-- ---------------------------------------------------------------------
--  Inviti all'app: ci si registra solo con un codice dell'amministratore.
--  Eccezione: il primissimo account creato diventa amministratore.
-- ---------------------------------------------------------------------
create table if not exists public.app_invites (
  code        text primary key,
  note        text not null default '' check (char_length(note) <= 80),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  used_by     uuid,  -- niente FK: viene scritto prima che l'utente esista
  used_email  text,
  used_at     timestamptz
);

create or replace function public.random_code(n int)
returns text language plpgsql volatile set search_path = public as $$
declare alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; v text := ''; i int;
begin
  for i in 1..n loop v := v || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
  return v;
end $$;

create or replace function public.create_app_invite(p_note text default '')
returns public.app_invites language plpgsql security definer set search_path = public as $$
declare r app_invites; v_code text;
begin
  if not is_app_admin() then raise exception 'Solo l''amministratore può creare inviti'; end if;
  loop
    v_code := random_code(8);
    v_code := substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4);
    exit when not exists (select 1 from app_invites where app_invites.code = v_code);
  end loop;
  insert into app_invites (code, note, created_by) values (v_code, coalesce(left(p_note, 80), ''), auth.uid()) returning * into r;
  return r;
end $$;

create or replace function public.delete_app_invite(p_code text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_app_admin() then raise exception 'Solo l''amministratore può farlo'; end if;
  delete from app_invites where code = upper(trim(p_code)) and used_at is null;
end $$;

-- controllo prima della registrazione (solo sì/no)
create or replace function public.check_app_invite(p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from auth.users)
      or exists (select 1 from app_invites where code = upper(trim(p_code)) and used_at is null);
$$;

-- il vero blocco: senza un codice valido l'account non viene creato
create or replace function public.require_app_invite()
returns trigger language plpgsql security definer set search_path = public, auth as $$
declare c text := upper(trim(coalesce(new.raw_user_meta_data->>'invite', '')));
begin
  if not exists (select 1 from auth.users) then
    return new; -- primo account: diventa amministratore (vedi handle_new_user)
  end if;
  update public.app_invites set used_by = new.id, used_email = new.email, used_at = now()
   where code = c and used_at is null;
  if not found then raise exception 'INVITO_NON_VALIDO'; end if;
  return new;
end $$;
drop trigger if exists require_app_invite on auth.users;
create trigger require_app_invite before insert on auth.users
  for each row execute function public.require_app_invite();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name)
  values (new.id, left(coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1)), 40))
  on conflict (id) do nothing;
  if not exists (select 1 from app_admins) then
    insert into app_admins (user_id) values (new.id);
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
--  Hub familiari: una dispensa condivisa, si entra con un codice
-- ---------------------------------------------------------------------
create table if not exists public.hubs (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 40),
  emoji       text not null default '🏠' check (char_length(emoji) <= 8),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  join_code   text not null unique,
  created_at  timestamptz not null default now()
);

create table if not exists public.hub_members (
  hub_id     uuid not null references public.hubs(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'membro' check (role in ('proprietario', 'membro')),
  joined_at  timestamptz not null default now(),
  primary key (hub_id, user_id)
);
create index if not exists hub_members_user on public.hub_members(user_id);

alter table public.profiles drop constraint if exists profiles_current_hub_fkey;
alter table public.profiles add constraint profiles_current_hub_fkey
  foreign key (current_hub) references public.hubs(id) on delete set null;

create or replace function public.is_hub_member(p_hub uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from hub_members where hub_id = p_hub and user_id = auth.uid())
$$;

create or replace function public.create_hub(p_name text, p_emoji text default '🏠')
returns public.hubs language plpgsql security definer set search_path = public as $$
declare h hubs; v_code text;
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  loop
    v_code := random_code(6);
    exit when not exists (select 1 from hubs where join_code = v_code);
  end loop;
  insert into hubs (name, emoji, owner_id, join_code)
  values (left(trim(p_name), 40), left(coalesce(nullif(p_emoji, ''), '🏠'), 8), auth.uid(), v_code) returning * into h;
  insert into hub_members (hub_id, user_id, role) values (h.id, auth.uid(), 'proprietario');
  update profiles set current_hub = h.id where id = auth.uid();
  return h;
end $$;

create or replace function public.join_hub(p_code text)
returns public.hubs language plpgsql security definer set search_path = public as $$
declare h hubs;
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  select * into h from hubs where join_code = upper(replace(trim(p_code), '-', ''));
  if not found then raise exception 'CODICE_HUB_NON_VALIDO'; end if;
  insert into hub_members (hub_id, user_id) values (h.id, auth.uid()) on conflict do nothing;
  update profiles set current_hub = h.id where id = auth.uid();
  return h;
end $$;

create or replace function public.leave_hub(p_hub uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from hubs where id = p_hub and owner_id = auth.uid()) then
    raise exception 'Sei il proprietario: puoi eliminare l''hub, non uscirne';
  end if;
  delete from hub_members where hub_id = p_hub and user_id = auth.uid();
  update profiles set current_hub = null where id = auth.uid() and current_hub = p_hub;
end $$;

create or replace function public.regenerate_hub_code(p_hub uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if not exists (select 1 from hubs where id = p_hub and owner_id = auth.uid()) then
    raise exception 'Solo il proprietario può farlo';
  end if;
  loop
    v_code := random_code(6);
    exit when not exists (select 1 from hubs where join_code = v_code);
  end loop;
  update hubs set join_code = v_code where id = p_hub;
  return v_code;
end $$;

create or replace function public.remove_hub_member(p_hub uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from hubs where id = p_hub and owner_id = auth.uid()) then
    raise exception 'Solo il proprietario può farlo';
  end if;
  if p_user = auth.uid() then raise exception 'Non puoi rimuovere te stesso'; end if;
  delete from hub_members where hub_id = p_hub and user_id = p_user;
  update profiles set current_hub = null where id = p_user and current_hub = p_hub;
end $$;

-- ---------------------------------------------------------------------
--  Prodotti in casa
-- ---------------------------------------------------------------------
create table if not exists public.products (
  id             uuid primary key default gen_random_uuid(),
  hub_id         uuid not null references public.hubs(id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 80),
  brand          text not null default '' check (char_length(brand) <= 60),
  size           text not null default '' check (char_length(size) <= 30),  -- es. "500 g", "1 L"
  category       text not null default 'altro' check (char_length(category) <= 30),
  barcode        text check (char_length(barcode) <= 20),
  quantity       numeric not null default 1 check (quantity >= 0),
  location       text not null default 'dispensa' check (location in ('frigo', 'dispensa', 'freezer')),
  expires_on     date,
  expiry_source  text check (expiry_source in ('letta', 'stimata', 'manuale')),
  opened_on      date,
  thumb_path     text,
  notes          text not null default '' check (char_length(notes) <= 200),
  status         text not null default 'attivo' check (status in ('attivo', 'consumato', 'buttato')),
  added_by       uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  closed_at      timestamptz
);
create index if not exists products_hub_active on public.products(hub_id, expires_on) where status = 'attivo';

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.status <> 'attivo' and old.status = 'attivo' then new.closed_at := now(); end if;
  return new;
end $$;
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
--  Sessioni spesa: foto a raffica → elaborazione in cloud → revisione
-- ---------------------------------------------------------------------
create table if not exists public.shopping_sessions (
  id          uuid primary key default gen_random_uuid(),
  hub_id      uuid not null references public.hubs(id) on delete cascade,
  created_by  uuid not null references auth.users(id) on delete cascade,
  kind        text not null default 'singoli' check (kind in ('singoli', 'cumulativa')),
  status      text not null default 'raccolta'
              check (status in ('raccolta', 'in_coda', 'elaborazione', 'in_pausa', 'da_rivedere', 'completata', 'annullata', 'errore')),
  note        text not null default '',
  resume_at   timestamptz,            -- quando riprovare se le quote Gemini sono finite
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists shopping_sessions_hub on public.shopping_sessions(hub_id, created_at desc);

create table if not exists public.session_photos (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.shopping_sessions(id) on delete cascade,
  path        text not null,          -- nel bucket "scansioni": <hub>/<sessione>/<file>.jpg
  processed   boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists session_photos_session on public.session_photos(session_id);

create table if not exists public.session_items (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references public.shopping_sessions(id) on delete cascade,
  name           text not null default '',
  brand          text not null default '',
  size           text not null default '',
  category       text not null default 'altro',
  barcode        text,
  quantity       numeric not null default 1,
  location       text not null default 'dispensa' check (location in ('frigo', 'dispensa', 'freezer')),
  expires_on     date,
  expiry_source  text check (expiry_source in ('letta', 'stimata', 'manuale')),
  confidence     text not null default 'media' check (confidence in ('alta', 'media', 'bassa')),
  ai_note        text not null default '',
  photo_ids      uuid[] not null default '{}',
  thumb_path     text,
  discarded      boolean not null default false,
  created_at     timestamptz not null default now()
);
create index if not exists session_items_session on public.session_items(session_id);

-- Conferma della revisione: le voci tenute diventano prodotti, la sessione si chiude
create or replace function public.confirm_session(p_session uuid)
returns int language plpgsql security definer set search_path = public as $$
declare s shopping_sessions; n int;
begin
  select * into s from shopping_sessions where id = p_session;
  if not found or not is_hub_member(s.hub_id) then raise exception 'Sessione non trovata'; end if;
  if s.status <> 'da_rivedere' and s.status <> 'in_pausa' then raise exception 'La sessione non è pronta'; end if;
  insert into products (hub_id, name, brand, size, category, barcode, quantity, location, expires_on, expiry_source, thumb_path, added_by)
  select s.hub_id, left(coalesce(nullif(trim(i.name), ''), 'Prodotto misterioso'), 80), left(i.brand, 60), left(i.size, 30), left(i.category, 30),
         left(i.barcode, 20), greatest(i.quantity, 0), i.location, i.expires_on, i.expiry_source, i.thumb_path, auth.uid()
    from session_items i where i.session_id = p_session and not i.discarded;
  get diagnostics n = row_count;
  update shopping_sessions set status = 'completata', updated_at = now() where id = p_session;
  return n;
end $$;

-- ---------------------------------------------------------------------
--  Chiave Gemini personale, cifrata nel Vault.
--  L'app può salvarla, sostituirla o cancellarla ma non rileggerla:
--  la legge solo la Edge Function (service role).
-- ---------------------------------------------------------------------
create table if not exists public.user_ai_keys (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  secret_id   uuid not null,
  hint        text not null default '',  -- ultime 4 cifre, per riconoscerla
  updated_at  timestamptz not null default now()
);

create or replace function public.set_gemini_key(p_key text)
returns text language plpgsql security definer set search_path = public, vault as $$
declare k text := regexp_replace(coalesce(p_key, ''), '\s', '', 'g'); sid uuid; h text;
begin
  if auth.uid() is null then raise exception 'Serve l''accesso'; end if;
  -- formati Google: "AIza..." (classico) e "AQ.xxx" (nuovo); ammessi lettere, cifre, _ - .
  if char_length(k) < 20 or char_length(k) > 300 or k !~ '^[A-Za-z0-9_.\-]+$' then
    raise exception 'CHIAVE_NON_VALIDA';
  end if;
  h := '…' || right(k, 4);
  select secret_id into sid from user_ai_keys where user_id = auth.uid();
  if sid is null then
    sid := vault.create_secret(k, 'gemini_' || auth.uid()::text, 'Chiave Gemini di un utente Indispensapp');
    insert into user_ai_keys (user_id, secret_id, hint) values (auth.uid(), sid, h);
  else
    perform vault.update_secret(sid, k);
    update user_ai_keys set hint = h, updated_at = now() where user_id = auth.uid();
  end if;
  delete from ai_quota_exhausted where user_id = auth.uid();
  return h;
end $$;

create or replace function public.delete_gemini_key()
returns void language plpgsql security definer set search_path = public, vault as $$
declare sid uuid;
begin
  select secret_id into sid from user_ai_keys where user_id = auth.uid();
  if sid is not null then
    delete from vault.secrets where id = sid;
    delete from user_ai_keys where user_id = auth.uid();
  end if;
end $$;

create or replace function public.gemini_key_hint()
returns text language sql stable security definer set search_path = public as $$
  select hint from user_ai_keys where user_id = auth.uid()
$$;

-- solo per la Edge Function
create or replace function public.read_gemini_key(p_user uuid)
returns text language sql stable security definer set search_path = public, vault as $$
  select s.decrypted_secret from user_ai_keys k join vault.decrypted_secrets s on s.id = k.secret_id where k.user_id = p_user
$$;

-- ---------------------------------------------------------------------
--  Modelli Gemini in cascata (configurabili senza ripubblicare l'app)
-- ---------------------------------------------------------------------
create table if not exists public.ai_models (
  model    text primary key,
  rank     int not null,             -- ordine di prova: prima i numeri bassi
  tier     text not null default 'leggero' check (tier in ('leggero', 'pro')),
  enabled  boolean not null default true
);

create table if not exists public.ai_quota_exhausted (
  user_id  uuid not null references auth.users(id) on delete cascade,
  model    text not null,
  until    timestamptz not null,
  primary key (user_id, model)
);

-- ---------------------------------------------------------------------
--  Notifiche: dispositivi registrati (web push e Android)
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('web', 'fcm')),
  endpoint    text not null unique,
  p256dh      text,
  auth        text,
  label       text not null default '',
  created_at  timestamptz not null default now()
);

-- =====================================================================
--  Sicurezza (RLS)
-- =====================================================================
alter table public.profiles            enable row level security;
alter table public.app_admins          enable row level security;
alter table public.app_invites         enable row level security;
alter table public.hubs                enable row level security;
alter table public.hub_members         enable row level security;
alter table public.products            enable row level security;
alter table public.shopping_sessions   enable row level security;
alter table public.session_photos      enable row level security;
alter table public.session_items       enable row level security;
alter table public.user_ai_keys        enable row level security;
alter table public.ai_models           enable row level security;
alter table public.ai_quota_exhausted  enable row level security;
alter table public.push_subscriptions  enable row level security;

revoke all on all tables in schema public from anon;

-- profili: vedo il mio e quelli di chi è nei miei hub; modifico solo il mio
drop policy if exists "profili leggo" on public.profiles;
create policy "profili leggo" on public.profiles for select to authenticated using (
  id = (select auth.uid()) or exists (
    select 1 from hub_members a join hub_members b on a.hub_id = b.hub_id
     where a.user_id = (select auth.uid()) and b.user_id = profiles.id));
drop policy if exists "profili modifico" on public.profiles;
create policy "profili modifico" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "admin leggo" on public.app_admins;
create policy "admin leggo" on public.app_admins for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "inviti admin" on public.app_invites;
create policy "inviti admin" on public.app_invites for select to authenticated using ((select is_app_admin()));

-- hub: li vedo se ne faccio parte; il proprietario può rinominarli o eliminarli
drop policy if exists "hub leggo" on public.hubs;
create policy "hub leggo" on public.hubs for select to authenticated using ((select is_hub_member(id)));
drop policy if exists "hub modifico" on public.hubs;
create policy "hub modifico" on public.hubs for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "hub elimino" on public.hubs;
create policy "hub elimino" on public.hubs for delete to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "membri leggo" on public.hub_members;
create policy "membri leggo" on public.hub_members for select to authenticated using ((select is_hub_member(hub_id)));

-- prodotti, sessioni, foto e voci: tutto ciò che sta nei miei hub
drop policy if exists "prodotti hub" on public.products;
create policy "prodotti hub" on public.products for all to authenticated
  using ((select is_hub_member(hub_id))) with check ((select is_hub_member(hub_id)));

drop policy if exists "sessioni hub" on public.shopping_sessions;
create policy "sessioni hub" on public.shopping_sessions for all to authenticated
  using ((select is_hub_member(hub_id))) with check ((select is_hub_member(hub_id)) and created_by = (select auth.uid()));

drop policy if exists "foto hub" on public.session_photos;
create policy "foto hub" on public.session_photos for all to authenticated
  using (exists (select 1 from shopping_sessions s where s.id = session_id and is_hub_member(s.hub_id)))
  with check (exists (select 1 from shopping_sessions s where s.id = session_id and is_hub_member(s.hub_id)));

drop policy if exists "voci hub" on public.session_items;
create policy "voci hub" on public.session_items for all to authenticated
  using (exists (select 1 from shopping_sessions s where s.id = session_id and is_hub_member(s.hub_id)))
  with check (exists (select 1 from shopping_sessions s where s.id = session_id and is_hub_member(s.hub_id)));

-- chiavi: vedo solo che esiste la mia (il segreto resta nel Vault)
drop policy if exists "chiave mia" on public.user_ai_keys;
create policy "chiave mia" on public.user_ai_keys for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.user_ai_keys from authenticated;

drop policy if exists "modelli leggo" on public.ai_models;
create policy "modelli leggo" on public.ai_models for select to authenticated using (true);
revoke insert, update, delete on public.ai_models from authenticated;

drop policy if exists "quote mie" on public.ai_quota_exhausted;
create policy "quote mie" on public.ai_quota_exhausted for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.ai_quota_exhausted from authenticated;

drop policy if exists "dispositivi miei" on public.push_subscriptions;
create policy "dispositivi miei" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- funzioni: chi può chiamarle
revoke execute on all functions in schema public from public, anon;
grant execute on function public.check_app_invite(text) to anon, authenticated;
grant execute on function public.is_app_admin() to authenticated;
grant execute on function public.is_hub_member(uuid) to authenticated;
grant execute on function public.create_app_invite(text) to authenticated;
grant execute on function public.delete_app_invite(text) to authenticated;
grant execute on function public.create_hub(text, text) to authenticated;
grant execute on function public.join_hub(text) to authenticated;
grant execute on function public.leave_hub(uuid) to authenticated;
grant execute on function public.regenerate_hub_code(uuid) to authenticated;
grant execute on function public.remove_hub_member(uuid, uuid) to authenticated;
grant execute on function public.confirm_session(uuid) to authenticated;
grant execute on function public.set_gemini_key(text) to authenticated;
grant execute on function public.delete_gemini_key() to authenticated;
grant execute on function public.gemini_key_hint() to authenticated;
revoke execute on function public.read_gemini_key(uuid) from authenticated;
grant execute on function public.read_gemini_key(uuid) to service_role;

-- =====================================================================
--  Archiviazione: foto temporanee della spesa e miniature dei prodotti
--  Percorso: <hub_id>/<...>; accesso solo ai membri dell'hub
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('scansioni', 'scansioni', false, 3145728, array['image/jpeg', 'image/webp']),
       ('miniature', 'miniature', false, 102400, array['image/jpeg', 'image/webp'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "foto spesa hub" on storage.objects;
create policy "foto spesa hub" on storage.objects for all to authenticated
  using (bucket_id in ('scansioni', 'miniature') and public.is_hub_member(((storage.foldername(name))[1])::uuid))
  with check (bucket_id in ('scansioni', 'miniature') and public.is_hub_member(((storage.foldername(name))[1])::uuid));

-- =====================================================================
--  Tempo reale: la revisione si aggiorna da sola quando arrivano i risultati
-- =====================================================================
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'shopping_sessions') then
    alter publication supabase_realtime add table public.shopping_sessions, public.session_items, public.products;
  end if;
end $$;

-- Modelli iniziali: prima i leggeri (rank basso), i "pro" solo per i casi difficili.
-- Un modello che Google ha ritirato viene saltato in automatico dalla Edge Function.
insert into public.ai_models (model, rank, tier) values
  ('gemini-flash-latest',       10, 'leggero'),
  ('gemini-2.5-flash',          20, 'leggero'),
  ('gemini-flash-lite-latest',  30, 'leggero'),
  ('gemini-2.5-flash-lite',     40, 'leggero'),
  ('gemini-pro-latest',         10, 'pro'),
  ('gemini-2.5-pro',            20, 'pro')
on conflict (model) do nothing;

-- Le funzioni dei trigger non si chiamano dall'esterno
revoke execute on function public.handle_new_user() from authenticated, anon, public;
revoke execute on function public.require_app_invite() from authenticated, anon, public;
revoke execute on function public.random_code(int) from authenticated, anon, public;

-- =====================================================================
--  Scansione della spesa (Edge Function "elabora-spesa")
-- =====================================================================
create extension if not exists pg_net;
create extension if not exists pg_cron;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'indispensapp_cron') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'indispensapp_cron', 'Segreto per le chiamate pianificate di Indispensapp');
  end if;
end $$;

create or replace function public.cron_secret()
returns text language sql stable security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'indispensapp_cron'
$$;
revoke all on function public.cron_secret() from public, anon, authenticated;
grant execute on function public.cron_secret() to service_role;

create or replace function public.claim_session(p_session uuid)
returns setof public.shopping_sessions language sql security definer set search_path = public as $$
  update shopping_sessions set status = 'elaborazione', updated_at = now()
   where id = p_session and (
         status = 'in_coda'
      or (status = 'in_pausa' and coalesce(resume_at, now()) <= now())
      or (status = 'elaborazione' and updated_at < now() - interval '4 minutes'))
  returning *
$$;
revoke all on function public.claim_session(uuid) from public, anon, authenticated;
grant execute on function public.claim_session(uuid) to service_role;

alter table public.session_photos add column if not exists thumb_path text;
alter table public.shopping_sessions add column if not exists error text;
alter table public.shopping_sessions add column if not exists model_used text;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'session_photos') then
    alter publication supabase_realtime add table public.session_photos;
  end if;
end $$;

-- ogni 10 minuti: riprende sessioni in pausa o bloccate e fa pulizia
select cron.unschedule('indispensapp-spesa') where exists (select 1 from cron.job where jobname = 'indispensapp-spesa');
select cron.schedule('indispensapp-spesa', '*/10 * * * *', $cron$
  select net.http_post(
    url := 'https://gagrsdcoeyqatfvbozed.supabase.co/functions/v1/elabora-spesa',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.cron_secret()),
    body := '{"action":"cron"}'::jsonb,
    timeout_milliseconds := 5000)
$cron$);

-- chiave Gemini: accetta anche il formato nuovo "AQ.…" (già aggiornato sopra)
alter table public.app_invites drop constraint if exists app_invites_used_by_fkey;

-- =====================================================================
--  Notifiche push (Edge Function "push")
-- =====================================================================
create table if not exists public.push_private (
  key   text primary key,
  value text not null
);
alter table public.push_private enable row level security;
revoke all on public.push_private from anon, authenticated;

alter table public.profiles add column if not exists notify_hour int not null default 9 check (notify_hour between 0 and 23);
alter table public.profiles add column if not exists notify_expiry boolean not null default true;
alter table public.profiles add column if not exists last_expiry_notice date;

-- avviso scadenze: ogni ora (la funzione manda solo a chi ha scelto quell'ora, ora di Roma)
select cron.unschedule('indispensapp-scadenze') where exists (select 1 from cron.job where jobname = 'indispensapp-scadenze');
select cron.schedule('indispensapp-scadenze', '2 * * * *', $cron$
  select net.http_post(
    url := 'https://gagrsdcoeyqatfvbozed.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', public.cron_secret()),
    body := '{"action":"scadenze"}'::jsonb,
    timeout_milliseconds := 5000)
$cron$);

-- =====================================================================
--  Consumo parziale, buttato, freezer e statistiche
-- =====================================================================
alter table public.products add column if not exists frozen_on date;
alter table public.products add column if not exists freezer_tip text not null default '';

create table if not exists public.product_events (
  id          uuid primary key default gen_random_uuid(),
  hub_id      uuid not null references public.hubs(id) on delete cascade,
  product_id  uuid references public.products(id) on delete set null,
  name        text not null,
  category    text not null default 'altro',
  kind        text not null check (kind in ('consumato', 'buttato', 'congelato', 'scongelato')),
  amount      numeric not null default 0,
  prev        jsonb,               -- stato precedente, per annullare
  by_user     uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists product_events_hub on public.product_events(hub_id, created_at desc);
alter table public.product_events enable row level security;
drop policy if exists "eventi hub" on public.product_events;
create policy "eventi hub" on public.product_events for select to authenticated using ((select is_hub_member(hub_id)));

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
  insert into product_events (hub_id, product_id, name, category, kind, amount, prev, by_user)
  values (p.hub_id, p.id, p.name, p.category, p_kind, amt, jsonb_build_object('quantity', p.quantity, 'status', p.status), auth.uid())
  returning id into ev;
  if left_qty <= 0.001 then
    update products set quantity = 0, status = p_kind where id = p.id;
  else
    update products set quantity = left_qty, opened_on = coalesce(opened_on, current_date) where id = p.id;
  end if;
  return ev;
end $$;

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
      expires_on = case when e.prev ? 'expires_on' then (e.prev->>'expires_on')::date else expires_on end,
      expiry_source = case when e.prev ? 'expiry_source' then e.prev->>'expiry_source' else expiry_source end,
      frozen_on = case when e.prev ? 'frozen_on' then (e.prev->>'frozen_on')::date else frozen_on end
    where id = e.product_id;
  end if;
  delete from product_events where id = p_event;
end $$;

create or replace function public.freeze_product(p_product uuid, p_until date, p_tip text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare p products; ev uuid;
begin
  select * into p from products where id = p_product for update;
  if not found or not is_hub_member(p.hub_id) then raise exception 'Prodotto non trovato'; end if;
  insert into product_events (hub_id, product_id, name, category, kind, amount, prev, by_user)
  values (p.hub_id, p.id, p.name, p.category, 'congelato', p.quantity,
          jsonb_build_object('location', p.location, 'expires_on', p.expires_on, 'expiry_source', p.expiry_source, 'frozen_on', p.frozen_on), auth.uid())
  returning id into ev;
  update products set location = 'freezer', frozen_on = current_date, expires_on = p_until,
         expiry_source = 'stimata', freezer_tip = left(coalesce(p_tip, ''), 200)
   where id = p.id;
  return ev;
end $$;

create or replace function public.thaw_product(p_product uuid, p_days int default 2)
returns uuid language plpgsql security definer set search_path = public as $$
declare p products; ev uuid;
begin
  select * into p from products where id = p_product for update;
  if not found or not is_hub_member(p.hub_id) then raise exception 'Prodotto non trovato'; end if;
  insert into product_events (hub_id, product_id, name, category, kind, amount, prev, by_user)
  values (p.hub_id, p.id, p.name, p.category, 'scongelato', p.quantity,
          jsonb_build_object('location', p.location, 'expires_on', p.expires_on, 'expiry_source', p.expiry_source, 'frozen_on', p.frozen_on), auth.uid())
  returning id into ev;
  update products set location = 'frigo', frozen_on = null, expires_on = current_date + greatest(0, least(p_days, 7)), expiry_source = 'stimata'
   where id = p.id;
  return ev;
end $$;

grant execute on function public.use_product(uuid, text, numeric) to authenticated;
grant execute on function public.undo_event(uuid) to authenticated;
grant execute on function public.freeze_product(uuid, date, text) to authenticated;
grant execute on function public.thaw_product(uuid, int) to authenticated;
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

-- =====================================================================
--  Prezzi per prodotto preciso (nome + marca + formato) e banca prezzi condivisa
--  (vedi migrazione "prezzi_collettivi": price_key, price_observations anonime,
--   price_catalog leggibile da tutti, trigger record_price su products)
-- =====================================================================

-- scatto guidato: ogni foto sa a quale confezione appartiene e se è il fronte o la data
alter table public.session_photos add column if not exists item_no int;
alter table public.session_photos add column if not exists role text check (role in ('fronte', 'data', 'extra'));

-- 2026-12-09: modelli aggiornati (i 2.5 non sono più disponibili per le nuove chiavi; Gemini 3 flash spesso sovraccarico)
-- leggero: gemini-3.5-flash-lite (5), gemini-flash-lite-latest (10), gemini-flash-latest (30); pro: gemini-3.5-flash (10)

-- riepilogo del lunedì (attivo di default per tutti)
alter table public.profiles add column if not exists notify_weekly boolean not null default true;
alter table public.profiles add column if not exists last_weekly_notice date;
-- (cron "indispensapp-spesa" portato a ogni 3 minuti per riprendere prima le spese in pausa)
