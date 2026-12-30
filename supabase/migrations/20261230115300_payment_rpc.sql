create or replace function public.apply_payment_webhook(
  p_provider public.payment_provider,
  p_event_id text,
  p_shop_id uuid,
  p_order_id uuid,
  p_payment_id uuid,
  p_signature_valid boolean,
  p_payload jsonb,
  p_payment_status public.payment_status,
  p_provider_payment_id text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_webhook_id uuid;
  v_payment public.payments%rowtype;
begin
  if coalesce(trim(p_event_id), '') = '' then
    raise exception 'Webhook event_id requis';
  end if;

  insert into public.payment_webhooks (
    provider,
    event_id,
    shop_id,
    order_id,
    payment_id,
    status,
    signature_valid,
    payload,
    processed_at
  )
  values (
    p_provider,
    p_event_id,
    p_shop_id,
    p_order_id,
    p_payment_id,
    'RECEIVED',
    p_signature_valid,
    p_payload,
    null
  )
  on conflict (provider, event_id) do nothing
  returning id into v_webhook_id;

  if v_webhook_id is null then
    return false;
  end if;

  if not p_signature_valid then
    update public.payment_webhooks
    set status = 'ECHEC',
        processing_error = 'Signature invalide',
        processed_at = now()
    where id = v_webhook_id;
    return false;
  end if;

  select *
  into v_payment
  from public.payments
  where id = p_payment_id
    and shop_id = p_shop_id
    and order_id = p_order_id
  for update;

  if v_payment.id is null then
    update public.payment_webhooks
    set status = 'ECHEC',
        processing_error = 'Paiement introuvable',
        processed_at = now()
    where id = v_webhook_id;
    return false;
  end if;

  update public.payments
  set
    status = p_payment_status,
    provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
    updated_at = now()
  where id = v_payment.id;

  if p_payment_status = 'PAID' then
    update public.orders
    set status = 'PAYEE',
        updated_at = now()
    where id = p_order_id
      and shop_id = p_shop_id
      and status = 'EN_ATTENTE';
  end if;

  update public.payment_webhooks
  set status = 'APPLIED',
      processed_at = now(),
      processing_error = null
  where id = v_webhook_id;

  return true;
end;
$$;

revoke all on function public.apply_payment_webhook(
  public.payment_provider,
  text,
  uuid,
  uuid,
  uuid,
  boolean,
  jsonb,
  public.payment_status,
  text
) from public, anon, authenticated;
