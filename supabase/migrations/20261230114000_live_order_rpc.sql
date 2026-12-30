create or replace function public.create_live_order(
  p_business_id uuid,
  p_live_session_id uuid,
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
begin
  if not public.is_business_member(
    p_business_id,
    array['OWNER','MANAGER','STAFF']::public.business_role[]
  ) then
    raise exception 'Accès interdit à cette boutique';
  end if;

  if not exists (
    select 1
    from public.live_sessions
    where id = p_live_session_id
      and shop_id = p_business_id
      and status = 'OUVERT'
  ) then
    raise exception 'Session Live TikTok ouverte introuvable';
  end if;

  v_order_id := public.create_order(
    p_business_id,
    p_customer_name,
    p_customer_phone,
    p_delivery_address,
    p_zone_id,
    p_lines,
    p_request_key
  );

  update public.orders
  set live_session_id = p_live_session_id,
      shop_id = p_business_id,
      updated_at = now()
  where id = v_order_id
    and business_id = p_business_id;

  update public.stock_movements
  set live_session_id = p_live_session_id
  where order_id = v_order_id
    and business_id = p_business_id;

  return v_order_id;
end;
$$;

grant execute on function public.create_live_order(
  uuid, uuid, text, text, text, uuid, jsonb, uuid
) to authenticated;

revoke all on function public.create_live_order(
  uuid, uuid, text, text, text, uuid, jsonb, uuid
) from public, anon;
