create or replace function public.assert_payment_order_access(
  p_shop_id uuid,
  p_order_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_business_member(
    p_shop_id,
    array['OWNER','MANAGER','STAFF']::public.business_role[]
  ) then
    raise exception 'Accès interdit à cette boutique';
  end if;

  if not exists (
    select 1
    from public.orders
    where id = p_order_id
      and shop_id = p_shop_id
  ) then
    raise exception 'Commande introuvable';
  end if;
end;
$$;

revoke all on function public.assert_payment_order_access(uuid, uuid) from public, anon;
grant execute on function public.assert_payment_order_access(uuid, uuid) to authenticated;
