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

export async function listShopProducts(shopId) {
  if (!supabase || !shopId) return []
  const [listings, stocks, codes] = await Promise.all([
    supabase.from('business_product_listings').select('product_id,sale_price,active,products(*)').eq('business_id', shopId).eq('active', true),
    supabase.from('business_stock').select('product_id,variant_id,quantity,low_stock_threshold').eq('business_id', shopId),
    supabase.from('product_codes').select('product_id,variant_id,code').eq('business_id', shopId),
  ])
  if (listings.error) throw listings.error
  if (stocks.error) throw stocks.error
  if (codes.error) throw codes.error
  const stockMap = new Map((stocks.data || []).map((row) => [`${row.product_id}:${row.variant_id || ''}`, row]))
  const codeMap = new Map((codes.data || []).map((row) => [`${row.product_id}:${row.variant_id || ''}`, row.code]))
  return (listings.data || []).map((row) => {
    const product = row.products
    const key = `${row.product_id}:`
    const stock = stockMap.get(key)
    return {
      id: row.product_id,
      nom: product?.name || '',
      prix: row.sale_price,
      stock_total: stock?.quantity || 0,
      stock_alerte: stock?.low_stock_threshold || 5,
      code_live: codeMap.get(key) || '',
      categorie: product?.category || '',
      photos: product?.photo_urls || [],
      actif: row.active,
    }
  })
}

export async function createShopProduct({
  shopId,
  name,
  price,
  initialStock,
  alertThreshold,
  category,
  photoUrl,
}) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { data: product, error: productError } = await supabase
    .from('products')
    .insert({
      owner_business_id: shopId,
      name,
      category: category || null,
      base_price: price,
      photo_urls: photoUrl ? [photoUrl] : [],
    })
    .select()
    .single()
  if (productError) throw productError

  const { error: listingError } = await supabase
    .from('business_product_listings')
    .insert({
      business_id: shopId,
      product_id: product.id,
      sale_price: price,
      active: true,
    })
  if (listingError) throw listingError

  if (initialStock > 0) {
    const { error: stockError } = await supabase.rpc('adjust_stock', {
      p_business_id: shopId,
      p_product_id: product.id,
      p_variant_id: null,
      p_delta: initialStock,
      p_note: 'Stock initial',
      p_low_stock_threshold: alertThreshold,
    })
    if (stockError) throw stockError
  }
  return product
}

export async function updateShopProduct({
  shopId,
  productId,
  name,
  price,
  stock,
  alertThreshold,
  category,
  photoUrl,
}) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { error: productError } = await supabase
    .from('products')
    .update({
      name,
      category: category || null,
      base_price: price,
      photo_urls: photoUrl ? [photoUrl] : [],
    })
    .eq('id', productId)
  if (productError) throw productError

  const { error: listingError } = await supabase
    .from('business_product_listings')
    .update({ sale_price: price, active: true })
    .eq('business_id', shopId)
    .eq('product_id', productId)
  if (listingError) throw listingError

  const { data: currentStock } = await supabase
    .from('business_stock')
    .select('quantity')
    .eq('business_id', shopId)
    .eq('product_id', productId)
    .is('variant_id', null)
    .maybeSingle()
  const current = currentStock?.quantity || 0
  const delta = stock - current
  if (delta !== 0) {
    const { error: stockError } = await supabase.rpc('adjust_stock', {
      p_business_id: shopId,
      p_product_id: productId,
      p_variant_id: null,
      p_delta: delta,
      p_note: 'Ajustement depuis la fiche produit',
      p_low_stock_threshold: alertThreshold,
    })
    if (stockError) throw stockError
  }
}

export async function adjustShopStock({ shopId, productId, delta, note, alertThreshold }) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { data, error } = await supabase.rpc('adjust_stock', {
    p_business_id: shopId,
    p_product_id: productId,
    p_variant_id: null,
    p_delta: delta,
    p_note: note,
    p_low_stock_threshold: alertThreshold,
  })
  if (error) throw error
  return data
}

export async function listShopStockMovements(shopId, productId) {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('stock_movements')
    .select('*')
    .eq('business_id', shopId)
    .eq('product_id', productId)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  return data || []
}

export async function deleteShopProduct(shopId, productId) {
  if (!supabase) throw new Error('Configuration Supabase manquante')
  const { error } = await supabase
    .from('products')
    .update({ active: false })
    .eq('owner_business_id', shopId)
    .eq('id', productId)
  if (error) throw error
}
