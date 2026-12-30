import { supabase } from './supabase'

export async function getOpenLiveSession(shopId) {
  if (!supabase || !shopId) return null
  const { data, error } = await supabase
    .from('live_sessions')
    .select('*')
    .eq('shop_id', shopId)
    .eq('status', 'OUVERT')
    .order('opened_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function openLiveSession(shopId, title, tiktokExternalId) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { data, error } = await supabase.rpc('open_live_session', {
    p_shop_id: shopId,
    p_title: title || null,
    p_tiktok_external_id: tiktokExternalId || null,
  })
  if (error) throw error
  return data
}

export async function closeLiveSession(liveSessionId, closeSummary = {}) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { data, error } = await supabase.rpc('close_live_session', {
    p_live_session_id: liveSessionId,
    p_close_summary: closeSummary,
  })
  if (error) throw error
  return data
}

export async function listLiveSessions(shopId) {
  if (!supabase || !shopId) return []
  const { data, error } = await supabase
    .from('live_sessions')
    .select('*')
    .eq('shop_id', shopId)
    .order('opened_at', { ascending: false })
    .limit(20)
  if (error) throw error
  return data || []
}

export async function initiateMobileMoneyPayment({
  shopId,
  orderId,
  provider,
  idempotencyKey,
  notifyUrl,
  returnUrl,
  successUrl,
  errorUrl,
}) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { data, error } = await supabase.functions.invoke('initiate-payment', {
    headers: { 'X-Idempotency-Key': idempotencyKey },
    body: {
      shop_id: shopId,
      order_id: orderId,
      provider,
      idempotency_key: idempotencyKey,
      notify_url: notifyUrl,
      return_url: returnUrl,
      success_url: successUrl,
      error_url: errorUrl,
    },
  })
  if (error) throw error
  return data
}

export async function exportHeadsitReport({
  shopId,
  format,
  liveSessionId,
  debut,
  fin,
}) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { data, error } = await supabase.functions.invoke('export-report', {
    body: {
      shop_id: shopId,
      format,
      live_session_id: liveSessionId || null,
      debut,
      fin,
    },
  })
  if (error) throw error
  return data
}

export async function queueHeadsitNotification({
  shopId,
  orderId,
  channel,
  recipientPhone,
  templateKey,
  payload,
  requestKey,
}) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { data, error } = await supabase.rpc('queue_notification', {
    p_shop_id: shopId,
    p_order_id: orderId,
    p_channel: channel,
    p_recipient_phone: recipientPhone,
    p_template_key: templateKey,
    p_payload: payload,
    p_request_key: requestKey,
  })
  if (error) throw error
  return data
}

export async function sendHeadsitNotification(notificationId) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { data, error } = await supabase.functions.invoke('send-notification', {
    body: { notification_id: notificationId },
  })
  if (error) throw error
  return data
}
