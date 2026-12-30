import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-idempotency-key',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: 'Supabase server configuration missing' }, { status: 500, headers: corsHeaders })
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return Response.json({ error: 'Authentication required' }, { status: 401, headers: corsHeaders })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey)
  const accessToken = authHeader.replace(/^Bearer\s+/i, '')
  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken)
  if (authError || !authData.user) {
    return Response.json({ error: 'Invalid session' }, { status: 401, headers: corsHeaders })
  }
  const body = await req.json()
  const shopId = body.shop_id as string
  const orderId = body.order_id as string
  const provider = String(body.provider || '').toUpperCase()
  const idempotencyKey = req.headers.get('X-Idempotency-Key') || body.idempotency_key

  if (!shopId || !orderId || !['WAVE', 'ORANGE_MONEY', 'MTN'].includes(provider) || !idempotencyKey) {
    return Response.json({ error: 'shop_id, order_id, provider and idempotency_key required' }, { status: 400, headers: corsHeaders })
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
    return Response.json({ error: 'Invalid idempotency_key UUID' }, { status: 400, headers: corsHeaders })
  }

  const { data: membership, error: membershipError } = await supabase
    .from('business_members')
    .select('role,active')
    .eq('business_id', shopId)
    .eq('user_id', authData.user.id)
    .eq('active', true)
    .maybeSingle()

  if (membershipError || !membership) {
    return Response.json({ error: 'Shop access denied' }, { status: 403, headers: corsHeaders })
  }

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select('id, shop_id, business_id, total, status')
    .eq('id', orderId)
    .eq('shop_id', shopId)
    .single()

  if (orderError || !order) {
    return Response.json({ error: 'Order not found' }, { status: 404, headers: corsHeaders })
  }

  const { data: existing } = await supabase
    .from('payments')
    .select('*')
    .eq('shop_id', shopId)
    .eq('order_id', orderId)
    .eq('request_key', idempotencyKey)
    .maybeSingle()

  if (existing) {
    return Response.json(existing, { status: 200, headers: corsHeaders })
  }

  const cinetPayKey = Deno.env.get('CINETPAY_API_KEY')
  const cinetPaySiteId = Deno.env.get('CINETPAY_SITE_ID')
  const waveKey = Deno.env.get('WAVE_SECRET_KEY')

  let externalPaymentId: string | null = null
  let checkoutUrl: string | null = null

  if (provider === 'WAVE') {
    if (!waveKey) {
      return Response.json({ error: 'Wave is not configured' }, { status: 503, headers: corsHeaders })
    }
    const response = await fetch('https://api.wave.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${waveKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: Math.round(Number(order.total)).toString(),
        currency: 'XOF',
        error_url: body.error_url || null,
        success_url: body.success_url || null,
        client_reference: `${shopId}:${orderId}`,
      }),
    })
    const wave = await response.json()
    if (!response.ok || !wave.wave_launch_url) {
      return Response.json({ error: 'Wave initiation failed' }, { status: 502, headers: corsHeaders })
    }
    externalPaymentId = wave.id
    checkoutUrl = wave.wave_launch_url
  } else {
    if (!cinetPayKey || !cinetPaySiteId) {
      return Response.json({ error: 'Mobile Money aggregator is not configured' }, { status: 503, headers: corsHeaders })
    }
    const externalId = `HEADSIT_${orderId}_${crypto.randomUUID()}`
    const response = await fetch('https://api-checkout.cinetpay.com/v2/payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apikey: cinetPayKey,
        site_id: cinetPaySiteId,
        transaction_id: externalId,
        amount: Math.round(Number(order.total)),
        currency: 'XOF',
        description: `Commande Headsit ${orderId.slice(-6)}`,
        channels: provider === 'ORANGE_MONEY' ? 'ORANGE_MONEY' : 'MTN_MOMO',
        lang: 'fr',
        metadata: JSON.stringify({ shop_id: shopId, order_id: orderId, provider }),
        notify_url: body.notify_url,
        return_url: body.return_url,
      }),
    })
    const cinetPay = await response.json()
    if (!response.ok || cinetPay.code !== '201') {
      return Response.json({ error: 'Payment provider initiation failed' }, { status: 502, headers: corsHeaders })
    }
    externalPaymentId = externalId
    checkoutUrl = cinetPay.data?.payment_url
  }

  const { data: payment, error: paymentError } = await supabase
    .from('payments')
    .insert({
      shop_id: shopId,
      order_id: orderId,
      provider,
      provider_payment_id: externalPaymentId,
      status: 'PENDING',
      amount: order.total,
      currency: 'XOF',
      checkout_url: checkoutUrl,
      request_key: idempotencyKey,
    })
    .select()
    .single()

  if (paymentError) {
    return Response.json({ error: paymentError.message }, { status: 409, headers: corsHeaders })
  }

  return Response.json(payment, { status: 201, headers: corsHeaders })
})
