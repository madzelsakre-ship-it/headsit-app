create extension if not exists pgcrypto;

create type public.business_kind as enum ('SHOP', 'SUPPLIER', 'RESELLER');
create type public.business_role as enum ('OWNER', 'MANAGER', 'STAFF');
create type public.link_status as enum ('PENDING', 'ACTIVE', 'DISABLED');
create type public.allocation_status as enum ('BROUILLON', 'EN_TRANSIT', 'RECU', 'ANNULEE');
create type public.order_status as enum ('EN_ATTENTE', 'PAYEE', 'LIVREE', 'ANNULEE');
create type public.stock_movement_kind as enum (
  'ENTREE', 'SORTIE', 'AJUSTEMENT', 'VENTE', 'RETOUR', 'TRANSFERT_SORTANT', 'TRANSFERT_ENTRANT'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

create or replace function public.create_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger auth_user_profile_created
after insert on auth.users
for each row execute function public.create_profile_for_auth_user();

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  kind public.business_kind not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.business_role not null default 'STAFF',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);

create table public.reseller_links (
  id uuid primary key default gen_random_uuid(),
  supplier_business_id uuid not null references public.businesses(id),
  reseller_business_id uuid not null references public.businesses(id),
  status public.link_status not null default 'PENDING',
  created_by uuid not null references auth.users(id),
  accepted_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (supplier_business_id <> reseller_business_id),
  unique (supplier_business_id, reseller_business_id)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  owner_business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  category text,
  description text,
  photo_urls text[] not null default '{}',
  base_price numeric(12,2) not null default 0 check (base_price >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, owner_business_id)
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null,
  price numeric(12,2) check (price is null or price >= 0),
  created_at timestamptz not null default now(),
  unique (id, product_id)
);

create table public.business_product_listings (
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  sale_price numeric(12,2) not null check (sale_price >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (business_id, product_id)
);

create table public.business_variant_listings (
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid not null,
  sale_price numeric(12,2) not null check (sale_price >= 0),
  active boolean not null default true,
  primary key (business_id, variant_id),
  foreign key (variant_id, product_id) references public.product_variants(id, product_id) on delete cascade
);

create table public.business_code_counters (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  next_value bigint not null default 1 check (next_value > 0)
);

create table public.product_codes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid,
  code text not null,
  created_at timestamptz not null default now(),
  foreign key (variant_id, product_id) references public.product_variants(id, product_id) on delete cascade,
  unique (business_id, code),
  unique nulls not distinct (product_id, variant_id)
);

create table public.business_stock (
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid,
  quantity integer not null default 0 check (quantity >= 0),
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  updated_at timestamptz not null default now(),
  foreign key (variant_id, product_id) references public.product_variants(id, product_id),
  unique nulls not distinct (business_id, product_id, variant_id)
);

create table public.stock_allocations (
  id uuid primary key default gen_random_uuid(),
  supplier_business_id uuid not null references public.businesses(id),
  reseller_business_id uuid not null references public.businesses(id),
  status public.allocation_status not null default 'BROUILLON',
  created_by uuid not null references auth.users(id),
  dispatched_by uuid references auth.users(id),
  received_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  dispatched_at timestamptz,
  received_at timestamptz,
  check (supplier_business_id <> reseller_business_id)
);

create table public.stock_allocation_items (
  id uuid primary key default gen_random_uuid(),
  allocation_id uuid not null references public.stock_allocations(id) on delete cascade,
  product_id uuid not null references public.products(id),
  variant_id uuid,
  quantity integer not null check (quantity > 0),
  foreign key (variant_id, product_id) references public.product_variants(id, product_id),
  unique nulls not distinct (allocation_id, product_id, variant_id)
);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id),
  variant_id uuid,
  kind public.stock_movement_kind not null,
  quantity_delta integer not null check (quantity_delta <> 0),
  allocation_id uuid references public.stock_allocations(id),
  order_id uuid,
  note text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (variant_id, product_id) references public.product_variants(id, product_id)
);

create table public.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0),
  active boolean not null default true,
  unique (business_id, name)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  request_key uuid not null default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  status public.order_status not null default 'EN_ATTENTE',
  customer_name text not null,
  customer_phone text,
  delivery_address text,
  zone_id uuid references public.delivery_zones(id),
  total numeric(12,2) not null default 0 check (total >= 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, request_key)
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  variant_id uuid,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  foreign key (variant_id, product_id) references public.product_variants(id, product_id)
);

create table public.reporting_exports (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  requested_by uuid not null references auth.users(id),
  format text not null check (format in ('CSV', 'XLSX', 'PDF')),
  filters jsonb not null default '{}',
  status text not null default 'EN_ATTENTE' check (status in ('EN_ATTENTE', 'EN_COURS', 'TERMINE', 'ECHEC')),
  result_url text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table public.reporting_screens (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  filters jsonb not null default '{}',
  chart_preferences jsonb not null default '{}',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create index on public.business_members (user_id, active);
create index on public.reseller_links (supplier_business_id, status);
create index on public.reseller_links (reseller_business_id, status);
create index on public.products (owner_business_id, active);
create index on public.business_stock (business_id, quantity);
create index on public.stock_allocations (supplier_business_id, status, created_at desc);
create index on public.stock_allocations (reseller_business_id, status, created_at desc);
create index on public.stock_movements (business_id, created_at desc);
create index on public.orders (business_id, status, created_at desc);
create index on public.reporting_exports (business_id, status, created_at desc);

create or replace function public.is_business_member(
  p_business_id uuid,
  p_roles public.business_role[] default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.business_members m
    where m.business_id = p_business_id
      and m.user_id = (select auth.uid())
      and m.active
      and (p_roles is null or m.role = any(p_roles))
  );
$$;

create or replace function public.can_view_product(p_product_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.products p
    where p.id = p_product_id
      and (
        public.is_business_member(p.owner_business_id)
        or exists (
          select 1
          from public.reseller_links l
          where l.supplier_business_id = p.owner_business_id
            and l.status = 'ACTIVE'
            and public.is_business_member(l.reseller_business_id)
        )
      )
  );
$$;

create or replace function public.assign_product_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business_id uuid;
  v_product_id uuid;
  v_variant_id uuid;
  v_number bigint;
begin
  if tg_table_name = 'products' then
    v_business_id := new.owner_business_id;
    v_product_id := new.id;
    v_variant_id := null;
  else
    select p.owner_business_id into v_business_id
    from public.products p where p.id = new.product_id;
    v_product_id := new.product_id;
    v_variant_id := new.id;
  end if;

  insert into public.business_code_counters (business_id, next_value)
  values (v_business_id, 2)
  on conflict (business_id)
  do update set next_value = public.business_code_counters.next_value + 1
  returning next_value - 1 into v_number;

  insert into public.product_codes (business_id, product_id, variant_id, code)
  values (
    v_business_id,
    v_product_id,
    v_variant_id,
    'P' || lpad(v_number::text, 4, '0')
  );
  if tg_table_name = 'products' then
    insert into public.business_stock (business_id, product_id, quantity)
    values (v_business_id, v_product_id, 0);
    insert into public.business_product_listings (business_id, product_id, sale_price)
    select v_business_id, p.id, p.base_price from public.products p where p.id = v_product_id;
  else
    insert into public.business_stock (business_id, product_id, variant_id, quantity)
    values (v_business_id, v_product_id, v_variant_id, 0);
    insert into public.business_variant_listings (business_id, product_id, variant_id, sale_price)
    select v_business_id, v_product_id, v_variant_id, coalesce(new.price, p.base_price)
    from public.products p where p.id = v_product_id;
  end if;
  return new;
end;
$$;

create trigger products_assign_code
after insert on public.products
for each row execute function public.assign_product_code();

create trigger variants_assign_code
after insert on public.product_variants
for each row execute function public.assign_product_code();

create or replace function public.add_business_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.business_members (business_id, user_id, role)
  values (new.id, new.created_by, 'OWNER');
  return new;
end;
$$;

create trigger businesses_add_owner
after insert on public.businesses
for each row execute function public.add_business_owner();

alter table public.stock_movements
  add constraint stock_movements_order_fk foreign key (order_id) references public.orders(id);

create or replace function public.accept_reseller_link(p_link_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.reseller_links l
  set status = 'ACTIVE', accepted_by = (select auth.uid()), accepted_at = now()
  where l.id = p_link_id
    and l.status = 'PENDING'
    and public.is_business_member(l.reseller_business_id, array['OWNER','MANAGER']::public.business_role[]);
  if not found then raise exception 'Lien introuvable ou accès non autorisé'; end if;
end;
$$;

create or replace function public.adjust_stock(
  p_business_id uuid,
  p_product_id uuid,
  p_variant_id uuid,
  p_delta integer,
  p_note text default null,
  p_low_stock_threshold integer default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quantity integer;
  v_kind public.stock_movement_kind;
begin
  if not public.is_business_member(p_business_id, array['OWNER','MANAGER']::public.business_role[]) then
    raise exception 'Accès interdit à cette boutique';
  end if;
  if p_low_stock_threshold is not null and p_low_stock_threshold < 0 then
    raise exception 'Seuil de stock invalide';
  end if;
  if not exists (
    select 1 from public.business_product_listings l
    where l.business_id = p_business_id and l.product_id = p_product_id and l.active
  ) then raise exception 'Produit non disponible dans cette boutique'; end if;

  if p_delta = 0 then
    if p_low_stock_threshold is null then raise exception 'Aucune modification de stock ou de seuil'; end if;
    update public.business_stock
    set low_stock_threshold = p_low_stock_threshold, updated_at = now()
    where business_id = p_business_id and product_id = p_product_id
      and variant_id is not distinct from p_variant_id
    returning quantity into v_quantity;
    if not found then raise exception 'Stock introuvable'; end if;
    return v_quantity;
  end if;

  if p_delta > 0 then
    insert into public.business_stock (business_id, product_id, variant_id, quantity)
    values (p_business_id, p_product_id, p_variant_id, p_delta)
    on conflict (business_id, product_id, variant_id)
    do update set quantity = public.business_stock.quantity + excluded.quantity,
      low_stock_threshold = coalesce(p_low_stock_threshold, public.business_stock.low_stock_threshold),
      updated_at = now()
    returning quantity into v_quantity;
    v_kind := 'ENTREE';
  else
    update public.business_stock
    set quantity = quantity + p_delta, updated_at = now()
    where business_id = p_business_id
      and product_id = p_product_id
      and variant_id is not distinct from p_variant_id
      and quantity + p_delta >= 0
    returning quantity into v_quantity;
    if not found then raise exception 'Stock insuffisant'; end if;
    if p_low_stock_threshold is not null then
      update public.business_stock set low_stock_threshold = p_low_stock_threshold
      where business_id = p_business_id and product_id = p_product_id
        and variant_id is not distinct from p_variant_id;
    end if;
    v_kind := 'SORTIE';
  end if;

  insert into public.stock_movements
    (business_id, product_id, variant_id, kind, quantity_delta, note, created_by)
  values
    (p_business_id, p_product_id, p_variant_id, v_kind, p_delta, p_note, (select auth.uid()));
  return v_quantity;
end;
$$;

create or replace function public.create_order(
  p_business_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_zone_id uuid,
  p_lines jsonb,
  p_request_key uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_line jsonb;
  v_product_id uuid;
  v_variant_id uuid;
  v_quantity integer;
  v_price numeric(12,2);
  v_available integer;
  v_total numeric(12,2) := 0;
begin
  if not public.is_business_member(p_business_id, array['OWNER','MANAGER','STAFF']::public.business_role[]) then
    raise exception 'Accès interdit à cette boutique';
  end if;
  if p_request_key is null then raise exception 'Clé de requête requise'; end if;
  select id into v_order_id
  from public.orders
  where business_id = p_business_id and request_key = p_request_key;
  if found then return v_order_id; end if;
  if coalesce(trim(p_customer_name), '') = '' then raise exception 'Nom du client requis'; end if;
  if p_lines is null or jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Les articles doivent être transmis sous forme de liste';
  end if;
  if jsonb_array_length(p_lines) = 0 then raise exception 'Au moins un article est requis'; end if;
  if p_zone_id is not null and not exists (
    select 1 from public.delivery_zones z where z.id = p_zone_id and z.business_id = p_business_id and z.active
  ) then raise exception 'Zone de livraison invalide'; end if;

  insert into public.orders (business_id, request_key, customer_name, customer_phone, delivery_address, zone_id, created_by)
  values (p_business_id, p_request_key, trim(p_customer_name), p_customer_phone, p_delivery_address, p_zone_id, (select auth.uid()))
  on conflict (business_id, request_key) do nothing
  returning id into v_order_id;
  if not found then
    select id into v_order_id from public.orders
    where business_id = p_business_id and request_key = p_request_key;
    return v_order_id;
  end if;

  for v_line in
    select value from jsonb_array_elements(p_lines)
    order by value->>'product_id', coalesce(value->>'variant_id', '')
  loop
    v_product_id := (v_line->>'product_id')::uuid;
    v_variant_id := nullif(v_line->>'variant_id', '')::uuid;
    v_quantity := (v_line->>'quantity')::integer;
    if v_quantity is null or v_quantity <= 0 then raise exception 'Quantité invalide'; end if;

    select coalesce(vl.sale_price, l.sale_price)
      into v_price
    from public.business_product_listings l
    join public.products p on p.id = l.product_id and p.active
    left join public.product_variants v on v.id = v_variant_id and v.product_id = p.id
    left join public.business_variant_listings vl
      on vl.business_id = l.business_id and vl.variant_id = v.id and vl.active
    where l.business_id = p_business_id and l.product_id = v_product_id and l.active
      and (v_variant_id is null or v.id is not null)
    for share of l, p;
    if not found then raise exception 'Produit ou variante indisponible'; end if;

    update public.business_stock
    set quantity = quantity - v_quantity, updated_at = now()
    where business_id = p_business_id and product_id = v_product_id
      and variant_id is not distinct from v_variant_id and quantity >= v_quantity
    returning quantity into v_available;
    if not found then raise exception 'Stock insuffisant pour le produit %', v_product_id; end if;

    insert into public.order_items (order_id, product_id, variant_id, quantity, unit_price)
    values (v_order_id, v_product_id, v_variant_id, v_quantity, v_price);
    insert into public.stock_movements
      (business_id, product_id, variant_id, kind, quantity_delta, order_id, created_by)
    values
      (p_business_id, v_product_id, v_variant_id, 'VENTE', -v_quantity, v_order_id, (select auth.uid()));
    v_total := v_total + (v_price * v_quantity);
  end loop;

  update public.orders set total = v_total, updated_at = now() where id = v_order_id;
  return v_order_id;
end;
$$;

create or replace function public.change_order_status(p_order_id uuid, p_new_status public.order_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_item public.order_items%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not public.is_business_member(v_order.business_id, array['OWNER','MANAGER']::public.business_role[]) then
    raise exception 'Commande introuvable ou accès interdit';
  end if;

  if not (
    (v_order.status = 'EN_ATTENTE' and p_new_status in ('PAYEE','ANNULEE'))
    or (v_order.status = 'PAYEE' and p_new_status in ('LIVREE','ANNULEE'))
  ) then raise exception 'Transition de statut invalide'; end if;

  if p_new_status = 'ANNULEE' then
    for v_item in select * from public.order_items where order_id = p_order_id order by product_id, variant_id
    loop
      insert into public.business_stock (business_id, product_id, variant_id, quantity)
      values (v_order.business_id, v_item.product_id, v_item.variant_id, v_item.quantity)
      on conflict (business_id, product_id, variant_id)
      do update set quantity = public.business_stock.quantity + excluded.quantity, updated_at = now();
      insert into public.stock_movements
        (business_id, product_id, variant_id, kind, quantity_delta, order_id, created_by)
      values
        (v_order.business_id, v_item.product_id, v_item.variant_id, 'RETOUR', v_item.quantity, p_order_id, (select auth.uid()));
    end loop;
  end if;

  update public.orders set status = p_new_status, updated_at = now() where id = p_order_id;
end;
$$;

create or replace function public.dispatch_stock_allocation(p_allocation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allocation public.stock_allocations%rowtype;
  v_item public.stock_allocation_items%rowtype;
begin
  select * into v_allocation from public.stock_allocations where id = p_allocation_id for update;
  if not found or v_allocation.status <> 'BROUILLON'
    or not public.is_business_member(v_allocation.supplier_business_id, array['OWNER','MANAGER']::public.business_role[]) then
    raise exception 'Allocation introuvable ou envoi interdit';
  end if;
  if not exists (
    select 1 from public.reseller_links l
    where l.supplier_business_id = v_allocation.supplier_business_id
      and l.reseller_business_id = v_allocation.reseller_business_id and l.status = 'ACTIVE'
  ) then raise exception 'La relation fournisseur-revendeur n’est pas active'; end if;
  if not exists (select 1 from public.stock_allocation_items where allocation_id = p_allocation_id) then
    raise exception 'Le lot ne contient aucun article';
  end if;

  for v_item in select * from public.stock_allocation_items where allocation_id = p_allocation_id order by product_id, variant_id
  loop
    if not exists (
      select 1 from public.products p
      where p.id = v_item.product_id and p.owner_business_id = v_allocation.supplier_business_id
    ) then raise exception 'Le produit ne dépend pas de ce fournisseur'; end if;
    update public.business_stock
    set quantity = quantity - v_item.quantity, updated_at = now()
    where business_id = v_allocation.supplier_business_id and product_id = v_item.product_id
      and variant_id is not distinct from v_item.variant_id and quantity >= v_item.quantity;
    if not found then raise exception 'Stock fournisseur insuffisant'; end if;
    insert into public.stock_movements
      (business_id, product_id, variant_id, kind, quantity_delta, allocation_id, created_by)
    values
      (v_allocation.supplier_business_id, v_item.product_id, v_item.variant_id, 'TRANSFERT_SORTANT', -v_item.quantity, p_allocation_id, (select auth.uid()));
  end loop;

  update public.stock_allocations
  set status = 'EN_TRANSIT', dispatched_by = (select auth.uid()), dispatched_at = now()
  where id = p_allocation_id;
end;
$$;

create or replace function public.receive_stock_allocation(p_allocation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allocation public.stock_allocations%rowtype;
  v_item public.stock_allocation_items%rowtype;
begin
  select * into v_allocation from public.stock_allocations where id = p_allocation_id for update;
  if not found or v_allocation.status <> 'EN_TRANSIT'
    or not public.is_business_member(v_allocation.reseller_business_id, array['OWNER','MANAGER']::public.business_role[]) then
    raise exception 'Lot introuvable ou réception interdite';
  end if;

  for v_item in select * from public.stock_allocation_items where allocation_id = p_allocation_id order by product_id, variant_id
  loop
    insert into public.business_stock (business_id, product_id, variant_id, quantity)
    values (v_allocation.reseller_business_id, v_item.product_id, v_item.variant_id, v_item.quantity)
    on conflict (business_id, product_id, variant_id)
    do update set quantity = public.business_stock.quantity + excluded.quantity, updated_at = now();

    insert into public.business_product_listings (business_id, product_id, sale_price)
    select v_allocation.reseller_business_id, p.id, p.base_price
    from public.products p where p.id = v_item.product_id
    on conflict (business_id, product_id) do nothing;
    if v_item.variant_id is not null then
      insert into public.business_variant_listings (business_id, product_id, variant_id, sale_price)
      select v_allocation.reseller_business_id, v.id, v_item.variant_id, coalesce(v.price, p.base_price)
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.id = v_item.variant_id
      on conflict (business_id, variant_id) do nothing;
    end if;

    insert into public.stock_movements
      (business_id, product_id, variant_id, kind, quantity_delta, allocation_id, created_by)
    values
      (v_allocation.reseller_business_id, v_item.product_id, v_item.variant_id, 'TRANSFERT_ENTRANT', v_item.quantity, p_allocation_id, (select auth.uid()));
  end loop;

  update public.stock_allocations
  set status = 'RECU', received_by = (select auth.uid()), received_at = now()
  where id = p_allocation_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.reseller_links enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.business_product_listings enable row level security;
alter table public.business_variant_listings enable row level security;
alter table public.business_code_counters enable row level security;
alter table public.product_codes enable row level security;
alter table public.business_stock enable row level security;
alter table public.stock_allocations enable row level security;
alter table public.stock_allocation_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.delivery_zones enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.reporting_exports enable row level security;
alter table public.reporting_screens enable row level security;

create policy profiles_read_self on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_self on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy businesses_read_member on public.businesses for select to authenticated using (public.is_business_member(id));
create policy businesses_create_self on public.businesses for insert to authenticated with check (created_by = (select auth.uid()));
create policy businesses_update_manager on public.businesses for update to authenticated using (public.is_business_member(id, array['OWNER','MANAGER']::public.business_role[])) with check (public.is_business_member(id, array['OWNER','MANAGER']::public.business_role[]));
create policy members_read_same_business on public.business_members for select to authenticated using (public.is_business_member(business_id));
create policy members_read_self on public.business_members for select to authenticated using (user_id = (select auth.uid()));
create policy links_read_parties on public.reseller_links for select to authenticated using (public.is_business_member(supplier_business_id) or public.is_business_member(reseller_business_id));
create policy links_create_supplier on public.reseller_links for insert to authenticated with check (
  status = 'PENDING' and accepted_by is null and accepted_at is null
  and created_by = (select auth.uid())
  and public.is_business_member(reseller_links.supplier_business_id, array['OWNER','MANAGER']::public.business_role[])
  and exists (select 1 from public.businesses s where s.id = reseller_links.supplier_business_id and s.kind = 'SUPPLIER')
  and exists (select 1 from public.businesses r where r.id = reseller_links.reseller_business_id and r.kind = 'RESELLER')
);

create policy products_read_owner_and_linked_resellers on public.products for select to authenticated using (public.can_view_product(id));
create policy products_insert_owner on public.products for insert to authenticated with check (public.is_business_member(owner_business_id, array['OWNER','MANAGER']::public.business_role[]));
create policy products_update_owner on public.products for update to authenticated using (public.is_business_member(owner_business_id, array['OWNER','MANAGER']::public.business_role[])) with check (public.is_business_member(owner_business_id, array['OWNER','MANAGER']::public.business_role[]));
create policy products_delete_owner on public.products for delete to authenticated using (public.is_business_member(owner_business_id, array['OWNER','MANAGER']::public.business_role[]));
create policy variants_read_linked_product on public.product_variants for select to authenticated using (public.can_view_product(product_id));
create policy variants_insert_owner on public.product_variants for insert to authenticated with check (exists (select 1 from public.products p where p.id = product_id and public.is_business_member(p.owner_business_id, array['OWNER','MANAGER']::public.business_role[])));
create policy variants_update_owner on public.product_variants for update to authenticated using (exists (select 1 from public.products p where p.id = product_id and public.is_business_member(p.owner_business_id, array['OWNER','MANAGER']::public.business_role[]))) with check (exists (select 1 from public.products p where p.id = product_id and public.is_business_member(p.owner_business_id, array['OWNER','MANAGER']::public.business_role[])));
create policy listings_read_business on public.business_product_listings for select to authenticated using (public.is_business_member(business_id));
create policy listings_create_owner_or_linked on public.business_product_listings for insert to authenticated with check (
  public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[])
  and exists (
    select 1 from public.products p where p.id = product_id
      and (p.owner_business_id = business_id or exists (
        select 1 from public.reseller_links l where l.supplier_business_id = p.owner_business_id
          and l.reseller_business_id = business_id and l.status = 'ACTIVE'
      ))
  )
);
create policy listings_update_business on public.business_product_listings for update to authenticated
using (public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[]))
with check (
  public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[])
  and exists (
    select 1 from public.products p where p.id = product_id
      and (p.owner_business_id = business_id or exists (
        select 1 from public.reseller_links l where l.supplier_business_id = p.owner_business_id
          and l.reseller_business_id = business_id and l.status = 'ACTIVE'
      ))
  )
);
create policy variant_listings_read_business on public.business_variant_listings for select to authenticated using (public.is_business_member(business_id));
create policy variant_listings_create_linked on public.business_variant_listings for insert to authenticated with check (
  public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[])
  and exists (
    select 1 from public.products p where p.id = product_id
      and (p.owner_business_id = business_id or exists (
        select 1 from public.reseller_links l where l.supplier_business_id = p.owner_business_id
          and l.reseller_business_id = business_id and l.status = 'ACTIVE'
      ))
  )
);
create policy variant_listings_update_business on public.business_variant_listings for update to authenticated
using (public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[]))
with check (public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[]));
create policy codes_read_linked_product on public.product_codes for select to authenticated using (public.is_business_member(business_id) or public.can_view_product(product_id));
create policy stock_read_business on public.business_stock for select to authenticated using (public.is_business_member(business_id));
create policy allocations_read_parties on public.stock_allocations for select to authenticated using (public.is_business_member(supplier_business_id) or public.is_business_member(reseller_business_id));
create policy allocations_create_supplier on public.stock_allocations for insert to authenticated with check (
  status = 'BROUILLON' and created_by = (select auth.uid())
  and dispatched_by is null and dispatched_at is null and received_by is null and received_at is null
  and public.is_business_member(supplier_business_id, array['OWNER','MANAGER']::public.business_role[])
  and exists (select 1 from public.businesses b where b.id = supplier_business_id and b.kind = 'SUPPLIER')
  and exists (select 1 from public.businesses b where b.id = reseller_business_id and b.kind = 'RESELLER')
  and exists (select 1 from public.reseller_links l where l.supplier_business_id = supplier_business_id and l.reseller_business_id = reseller_business_id and l.status = 'ACTIVE')
);
create policy allocation_items_read_parties on public.stock_allocation_items for select to authenticated using (exists (select 1 from public.stock_allocations a where a.id = allocation_id and (public.is_business_member(a.supplier_business_id) or public.is_business_member(a.reseller_business_id))));
create policy allocation_items_create_draft_supplier on public.stock_allocation_items for insert to authenticated with check (
  exists (
    select 1 from public.stock_allocations a
    join public.products p on p.id = product_id and p.owner_business_id = a.supplier_business_id
    where a.id = allocation_id and a.status = 'BROUILLON'
      and public.is_business_member(a.supplier_business_id, array['OWNER','MANAGER']::public.business_role[])
  )
);
create policy allocation_items_delete_draft_supplier on public.stock_allocation_items for delete to authenticated using (
  exists (
    select 1 from public.stock_allocations a
    where a.id = allocation_id and a.status = 'BROUILLON'
      and public.is_business_member(a.supplier_business_id, array['OWNER','MANAGER']::public.business_role[])
  )
);
create policy movements_read_business on public.stock_movements for select to authenticated using (public.is_business_member(business_id));
create policy zones_read_business on public.delivery_zones for select to authenticated using (public.is_business_member(business_id));
create policy zones_create_business on public.delivery_zones for insert to authenticated with check (public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[]));
create policy zones_update_business on public.delivery_zones for update to authenticated using (public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[])) with check (public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[]));
create policy orders_read_business on public.orders for select to authenticated using (public.is_business_member(business_id));
create policy order_items_read_business on public.order_items for select to authenticated using (exists (select 1 from public.orders o where o.id = order_id and public.is_business_member(o.business_id)));
create policy exports_read_business on public.reporting_exports for select to authenticated using (public.is_business_member(business_id));
create policy exports_create_business on public.reporting_exports for insert to authenticated with check (public.is_business_member(business_id) and requested_by = (select auth.uid()));
create policy reporting_screens_read_business on public.reporting_screens for select to authenticated using (public.is_business_member(business_id));
create policy reporting_screens_create_business on public.reporting_screens for insert to authenticated with check (public.is_business_member(business_id) and created_by = (select auth.uid()));
create policy reporting_screens_update_business on public.reporting_screens for update to authenticated using (public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[])) with check (public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[]));
create policy reporting_screens_delete_business on public.reporting_screens for delete to authenticated using (public.is_business_member(business_id, array['OWNER','MANAGER']::public.business_role[]));

grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, insert on public.businesses to authenticated;
grant update (name) on public.businesses to authenticated;
grant select on public.business_members to authenticated;
grant select, insert on public.reseller_links to authenticated;
grant select, insert, delete on public.products to authenticated;
grant update (name, category, description, photo_urls, base_price, active) on public.products to authenticated;
grant select, insert on public.product_variants to authenticated;
grant update (name, price) on public.product_variants to authenticated;
grant select, insert on public.business_product_listings to authenticated;
grant update (sale_price, active) on public.business_product_listings to authenticated;
grant select, insert on public.business_variant_listings to authenticated;
grant update (sale_price, active) on public.business_variant_listings to authenticated;
grant select on public.product_codes, public.business_stock, public.stock_allocations, public.stock_allocation_items, public.stock_movements to authenticated;
grant insert on public.stock_allocations, public.stock_allocation_items to authenticated;
grant delete on public.stock_allocation_items to authenticated;
grant select, insert on public.delivery_zones to authenticated;
grant update (name, delivery_fee, active) on public.delivery_zones to authenticated;
grant select on public.orders, public.order_items to authenticated;
grant select on public.reporting_exports to authenticated;
grant insert (business_id, requested_by, format, filters) on public.reporting_exports to authenticated;
grant select, insert, delete on public.reporting_screens to authenticated;
grant update (name, filters, chart_preferences) on public.reporting_screens to authenticated;
grant execute on function public.is_business_member(uuid, public.business_role[]) to authenticated;
grant execute on function public.can_view_product(uuid) to authenticated;
grant execute on function public.accept_reseller_link(uuid) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, uuid, integer, text, integer) to authenticated;
grant execute on function public.create_order(uuid, text, text, text, uuid, jsonb, uuid) to authenticated;
grant execute on function public.change_order_status(uuid, public.order_status) to authenticated;
grant execute on function public.dispatch_stock_allocation(uuid) to authenticated;
grant execute on function public.receive_stock_allocation(uuid) to authenticated;
revoke all on function public.create_profile_for_auth_user() from public, anon, authenticated;
revoke all on function public.assign_product_code() from public, anon, authenticated;
revoke all on function public.add_business_owner() from public, anon, authenticated;
revoke all on function public.is_business_member(uuid, public.business_role[]) from public, anon;
revoke all on function public.can_view_product(uuid) from public, anon;
revoke all on function public.accept_reseller_link(uuid) from public, anon;
revoke all on function public.adjust_stock(uuid, uuid, uuid, integer, text, integer) from public, anon;
revoke all on function public.create_order(uuid, text, text, text, uuid, jsonb, uuid) from public, anon;
revoke all on function public.change_order_status(uuid, public.order_status) from public, anon;
revoke all on function public.dispatch_stock_allocation(uuid) from public, anon;
revoke all on function public.receive_stock_allocation(uuid) from public, anon;

create or replace view public.reporting_daily_sales
with (security_invoker = true)
as
select
  o.business_id,
  date_trunc('day', o.created_at)::date as sale_day,
  count(*) filter (where o.status <> 'ANNULEE') as order_count,
  coalesce(sum(o.total) filter (where o.status <> 'ANNULEE'), 0)::numeric(12,2) as revenue
from public.orders o
group by o.business_id, date_trunc('day', o.created_at)::date;

grant select on public.reporting_daily_sales to authenticated;
