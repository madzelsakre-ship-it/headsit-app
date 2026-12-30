import { createClient } from 'npm:@supabase/supabase-js@2'
import { crypto } from 'https://deno.land/std@0.224.0/crypto/mod.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response('Server configuration missing', { status: 500 })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey)
  const rawBody = await req.text()
  const payload = JSON.parse(rawBody || '{}')
  const provider = (String(payload.metadata?.provider || '').toUpperCase()
    || (new URL(req.url).pathname.includes('/wave') ? 'WAVE'
      : new URL(req.url).pathname.includes('/orange') ? 'ORANGE_MONEY'
        : new URL(req.url).pathname.includes('/mtn') ? 'MTN'
          : (payload.cpm_trans_id ? 'ORANGE_MONEY' : 'WAVE'))) as 'WAVE' | 'ORANGE_MONEY' | 'MTN'

  let eventId: string | null = null
  let providerPaymentId: string | null = null
  let signatureValid = false
  let paymentStatus: 'PAID' | 'FAILED' | 'CANCELED' | 'PENDING' = 'PENDING'
  let shopId: string | null = payload.shop_id || payload.metadata?.shop_id || null
  let orderId: string | null = payload.order_id || payload.client_reference?.split(':')[1] || payload.metadata?.order_id || null

  if (provider === 'WAVE') {
    eventId = payload.id || req.headers.get('x-wave-signature') || null
    providerPaymentId = payload.id || null
    const waveKey = Deno.env.get('WAVE_SECRET_KEY')
    const signature = req.headers.get('x-wave-signature') || ''
    if (waveKey && signature) {
      const encoder = new TextEncoder()
      const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(waveKey),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      )
      const expected = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody))
      const expectedHex = Array.from(new Uint8Array(expected)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
      signatureValid = signature === expectedHex
    }
    if (payload.status === 'succeeded') paymentStatus = 'PAID'
    if (payload.status === 'failed') paymentStatus = 'FAILED'
  } else {
    eventId = payload.cpm_trans_id || payload.transaction_id || payload.id || null
    providerPaymentId = eventId
    const cinetPayKey = Deno.env.get('CINETPAY_API_KEY')
    const cinetPaySiteId = Deno.env.get('CINETPAY_SITE_ID')
    if (cinetPayKey && cinetPaySiteId && eventId) {
      const check = await fetch('https://api-checkout.cinetpay.com/v2/payment/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apikey: cinetPayKey,
          site_id: cinetPaySiteId,
          transaction_id: eventId,
        }),
      })
      const result = await check.json()
      signatureValid = result?.data?.status === 'ACCEPTED'
      paymentStatus = signatureValid ? 'PAID' : 'FAILED'
    }
  }

  if (!eventId || !shopId || !orderId) {
    return new Response('Missing webhook identifiers', { status: 400 })
  }

  const { data: payment } = await supabase
    .from('payments')
    .select('id')
    .eq('shop_id', shopId)
    .eq('order_id', orderId)
    .eq('provider', provider)
    .maybeSingle()

  if (!payment) {
    return new Response('Payment not found', { status: 404 })
  }

  const { data: applied, error } = await supabase.rpc('apply_payment_webhook', {
    p_provider: provider,
    p_event_id: eventId,
    p_shop_id: shopId,
    p_order_id: orderId,
    p_payment_id: payment.id,
    p_signature_valid: signatureValid,
    p_payload: payload,
    p_payment_status: paymentStatus,
    p_provider_payment_id: providerPaymentId,
  })

  if (error) {
    return new Response(error.message, { status: 500 })
  }

  return new Response(JSON.stringify({ received: true, applied }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
