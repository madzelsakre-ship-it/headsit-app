create type public.notification_channel as enum ('SMS', 'WHATSAPP');
create type public.notification_status as enum ('QUEUED', 'SENT', 'FAILED', 'CANCELED');

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.businesses(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  channel public.notification_channel not null,
  recipient_phone text not null check (length(trim(recipient_phone)) > 0),
  template_key text not null,
  payload jsonb not null default '{}',
  status public.notification_status not null default 'QUEUED',
  request_key uuid not null default gen_random_uuid(),
  provider_message_id text,
  error_message text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (shop_id, request_key)
);

alter table public.notifications enable row level security;

create policy notifications_read_member
on public.notifications for select to authenticated
using (public.is_business_member(shop_id));

create policy notifications_insert_member
on public.notifications for insert to authenticated
with check (
  public.is_business_member(shop_id)
  and created_by = (select auth.uid())
  and status = 'QUEUED'
);

grant usage on type public.notification_channel to authenticated;
grant usage on type public.notification_status to authenticated;
grant select, insert on public.notifications to authenticated;

create or replace function public.queue_notification(
  p_shop_id uuid,
  p_order_id uuid,
  p_channel public.notification_channel,
  p_recipient_phone text,
  p_template_key text,
  p_payload jsonb default '{}',
  p_request_key uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_business_member(p_shop_id) then
    raise exception 'Accès interdit à cette boutique';
  end if;

  if p_order_id is not null and not exists (
    select 1
    from public.orders
    where id = p_order_id
      and shop_id = p_shop_id
  ) then
    raise exception 'Commande introuvable';
  end if;

  insert into public.notifications (
    shop_id,
    order_id,
    channel,
    recipient_phone,
    template_key,
    payload,
    request_key,
    created_by
  )
  values (
    p_shop_id,
    p_order_id,
    p_channel,
    trim(p_recipient_phone),
    trim(p_template_key),
    coalesce(p_payload, '{}'),
    p_request_key,
    (select auth.uid())
  )
  on conflict (shop_id, request_key) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id
    from public.notifications
    where shop_id = p_shop_id
      and request_key = p_request_key;
  end if;

  return v_id;
end;
$$;

revoke all on function public.queue_notification(
  uuid, uuid, public.notification_channel, text, text, jsonb, uuid
) from public, anon;
grant execute on function public.queue_notification(
  uuid, uuid, public.notification_channel, text, text, jsonb, uuid
) to authenticated;
