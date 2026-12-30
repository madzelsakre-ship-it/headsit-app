create type public.live_session_status as enum ('OUVERT', 'FERME', 'ANNULE');
create type public.payment_status as enum ('CREATED', 'PENDING', 'PAID', 'FAILED', 'CANCELED', 'REFUNDED');
create type public.payment_provider as enum ('WAVE', 'ORANGE_MONEY', 'MTN');

-- Compatibility view for the Headsit "shop" terminology.
-- The existing tenant table remains `public.businesses` until all callers migrate.
create or replace view public.shops with (security_invoker=true) as
select
  id,
  name,
  kind,
  created_by,
  created_at
from public.businesses;

create table public.live_sessions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.businesses(id) on delete restrict,
  title text,
  tiktok_external_id text,
  status public.live_session_status not null default 'OUVERT',
  opened_by uuid not null references auth.users(id),
  closed_by uuid references auth.users(id),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  total_orders integer not null default 0 check (total_orders >= 0),
  total_sales numeric(12,2) not null default 0 check (total_sales >= 0),
  close_summary jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, tiktok_external_id)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.businesses(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  provider public.payment_provider not null,
  provider_payment_id text,
  status public.payment_status not null default 'CREATED',
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null default 'XOF',
  checkout_url text,
  request_key uuid not null default gen_random_uuid(),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, order_id, request_key),
  unique (provider, provider_payment_id)
);

create table public.payment_webhooks (
  id uuid primary key default gen_random_uuid(),
  provider public.payment_provider not null,
  event_id text not null,
  shop_id uuid references public.businesses(id) on delete restrict,
  order_id uuid references public.orders(id) on delete restrict,
  payment_id uuid references public.payments(id) on delete restrict,
  status text not null default 'RECEIVED',
  signature_valid boolean not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text,
  unique (provider, event_id)
);

alter table public.orders
  add column live_session_id uuid references public.live_sessions(id) on delete restrict,
  add column shop_id uuid;

update public.orders
set shop_id = business_id
where shop_id is null;

alter table public.orders
  alter column shop_id set not null,
  add constraint orders_shop_session_consistency
    foreign key (shop_id) references public.businesses(id) on delete restrict;

alter table public.stock_movements
  add column live_session_id uuid references public.live_sessions(id) on delete restrict;

create index live_sessions_shop_status_opened_idx
  on public.live_sessions (shop_id, status, opened_at desc);
create index payments_shop_order_idx
  on public.payments (shop_id, order_id);
create index payment_webhooks_shop_received_idx
  on public.payment_webhooks (shop_id, received_at desc);
create index orders_shop_live_session_idx
  on public.orders (shop_id, live_session_id, created_at desc);
create index stock_movements_live_session_idx
  on public.stock_movements (live_session_id, created_at desc);

create or replace function public.validate_live_session_links()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.shop_id is null then
    new.shop_id := new.business_id;
  end if;
  if new.shop_id <> new.business_id then
    raise exception 'shop_id must match business_id';
  end if;

  if new.live_session_id is not null then
    if not exists (
      select 1
      from public.live_sessions l
      where l.id = new.live_session_id
        and l.shop_id = new.shop_id
    ) then
      raise exception 'live_session_id does not belong to shop';
    end if;
  end if;
  return new;
end;
$$;

create trigger orders_validate_live_session_links
before insert or update of business_id, shop_id, live_session_id
on public.orders
for each row execute function public.validate_live_session_links();

create or replace function public.validate_stock_movement_live_session()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.live_session_id is not null then
    if not exists (
      select 1
      from public.live_sessions l
      where l.id = new.live_session_id
        and l.shop_id = new.business_id
    ) then
      raise exception 'live_session_id does not belong to shop';
    end if;
  end if;
  return new;
end;
$$;

create trigger stock_movements_validate_live_session
before insert or update of business_id, live_session_id
on public.stock_movements
for each row execute function public.validate_stock_movement_live_session();

create or replace function public.validate_live_session_lifecycle()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.opened_by := (select auth.uid());
    new.closed_by := null;
    new.closed_at := null;
    new.total_orders := 0;
    new.total_sales := 0;
    new.close_summary := '{}';
    if new.status <> 'OUVERT' then
      raise exception 'a new live session must be open';
    end if;
    return new;
  end if;

  if new.shop_id <> old.shop_id or new.opened_by <> old.opened_by or new.opened_at <> old.opened_at then
    raise exception 'immutable live session fields cannot change';
  end if;

  if old.status = 'FERME' and new.status <> 'FERME' then
    raise exception 'a closed live session cannot reopen';
  end if;
  if old.status = 'ANNULE' and new.status <> 'ANNULE' then
    raise exception 'a canceled live session cannot change';
  end if;

  if new.status = 'FERME' and old.status = 'OUVERT' then
    new.closed_by := (select auth.uid());
    new.closed_at := coalesce(new.closed_at, now());
  elsif new.status = 'ANNULE' and old.status = 'OUVERT' then
    new.closed_by := (select auth.uid());
    new.closed_at := coalesce(new.closed_at, now());
  elsif new.status = 'OUVERT' then
    new.closed_by := null;
    new.closed_at := null;
  end if;
  return new;
end;
$$;

create trigger live_sessions_validate_lifecycle
before insert or update on public.live_sessions
for each row execute function public.validate_live_session_lifecycle();

create or replace function public.open_live_session(
  p_shop_id uuid,
  p_title text default null,
  p_tiktok_external_id text default null
)
returns public.live_sessions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_session public.live_sessions%rowtype;
begin
  if not public.is_business_member(
    p_shop_id,
    array['OWNER','MANAGER']::public.business_role[]
  ) then
    raise exception 'only an owner or manager can open a live session';
  end if;

  insert into public.live_sessions (
    shop_id,
    title,
    tiktok_external_id,
    opened_by,
    status
  )
  values (
    p_shop_id,
    nullif(trim(coalesce(p_title, '')), ''),
    nullif(trim(coalesce(p_tiktok_external_id, '')), ''),
    (select auth.uid()),
    'OUVERT'
  )
  returning * into v_session;

  return v_session;
end;
$$;

create or replace function public.close_live_session(
  p_live_session_id uuid,
  p_close_summary jsonb default '{}'
)
returns public.live_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.live_sessions%rowtype;
  v_total_orders integer;
  v_total_sales numeric(12,2);
begin
  select *
  into v_session
  from public.live_sessions
  where id = p_live_session_id
  for update;

  if v_session.id is null then
    raise exception 'live session not found';
  end if;
  if not public.is_business_member(
    v_session.shop_id,
    array['OWNER','MANAGER']::public.business_role[]
  ) then
    raise exception 'only an owner or manager can close a live session';
  end if;
  if v_session.status <> 'OUVERT' then
    raise exception 'live session is not open';
  end if;

  select count(*), coalesce(sum(total), 0)
  into v_total_orders, v_total_sales
  from public.orders
  where live_session_id = p_live_session_id
    and shop_id = v_session.shop_id
    and status <> 'ANNULEE';

  update public.live_sessions
  set
    status = 'FERME',
    closed_by = (select auth.uid()),
    closed_at = now(),
    total_orders = v_total_orders,
    total_sales = v_total_sales,
    close_summary = coalesce(p_close_summary, '{}'),
    updated_at = now()
  where id = p_live_session_id
  returning * into v_session;

  return v_session;
end;
$$;

alter table public.live_sessions enable row level security;
alter table public.payments enable row level security;
alter table public.payment_webhooks enable row level security;

create policy live_sessions_read_member
on public.live_sessions for select to authenticated
using (public.is_business_member(shop_id));

create policy live_sessions_insert_member
on public.live_sessions for insert to authenticated
with check (
  public.is_business_member(
    shop_id,
    array['OWNER','MANAGER']::public.business_role[]
  )
  and opened_by = (select auth.uid())
  and status = 'OUVERT'
);

create policy live_sessions_update_member
on public.live_sessions for update to authenticated
using (
  public.is_business_member(
    shop_id,
    array['OWNER','MANAGER']::public.business_role[]
  )
)
with check (
  public.is_business_member(
    shop_id,
    array['OWNER','MANAGER']::public.business_role[]
  )
);

create policy payments_read_member
on public.payments for select to authenticated
using (public.is_business_member(shop_id));

create policy payments_update_manager
on public.payments for update to authenticated
using (public.is_business_member(shop_id, array['OWNER','MANAGER']::public.business_role[]))
with check (public.is_business_member(shop_id, array['OWNER','MANAGER']::public.business_role[]));

grant usage on type public.live_session_status to authenticated;
grant usage on type public.payment_status to authenticated;
grant usage on type public.payment_provider to authenticated;
grant select on public.shops to authenticated;
grant select on public.live_sessions to authenticated;
grant insert (shop_id, title, tiktok_external_id, status) on public.live_sessions to authenticated;
grant update (title, tiktok_external_id, status, closed_at, close_summary, updated_at) on public.live_sessions to authenticated;
grant select on public.payments to authenticated;
grant update (status, checkout_url, provider_payment_id, updated_at) on public.payments to authenticated;
grant execute on function public.open_live_session(uuid, text, text) to authenticated;
grant execute on function public.close_live_session(uuid, jsonb) to authenticated;
