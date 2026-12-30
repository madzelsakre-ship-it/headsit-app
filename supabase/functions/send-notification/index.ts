import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-idempotency-key',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: 'Server configuration missing' }, { status: 500, headers: corsHeaders })
  }

  const body = await req.json()
  const notificationId = body.notification_id as string
  if (!notificationId) return Response.json({ error: 'notification_id required' }, { status: 400, headers: corsHeaders })
  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return Response.json({ error: 'Authentication required' }, { status: 401, headers: corsHeaders })
  const supabase = createClient(supabaseUrl, serviceRoleKey)
  const accessToken = authHeader.replace(/^Bearer\s+/i, '')
  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken)
  if (authError || !authData.user) {
    return Response.json({ error: 'Invalid session' }, { status: 401, headers: corsHeaders })
  }

  const accountSid = Deno.env.get('TWILIO_ACCOUNT_SID')
  const authToken = Deno.env.get('TWILIO_AUTH_TOKEN')
  const smsFrom = Deno.env.get('TWILIO_SMS_FROM')
  const whatsappFrom = Deno.env.get('TWILIO_WHATSAPP_FROM')
  if (!accountSid || !authToken) {
    return Response.json({ error: 'Notification provider is not configured' }, { status: 503, headers: corsHeaders })
  }

  const { data: notification, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('id', notificationId)
    .maybeSingle()

  if (error || !notification) {
    return Response.json({ error: 'Notification not found' }, { status: 404, headers: corsHeaders })
  }
  const { data: membership, error: membershipError } = await supabase
    .from('business_members')
    .select('role,active')
    .eq('business_id', notification.shop_id)
    .eq('user_id', authData.user.id)
    .eq('active', true)
    .maybeSingle()
  if (membershipError || !membership) {
    return Response.json({ error: 'Shop access denied' }, { status: 403, headers: corsHeaders })
  }
  if (notification.status !== 'QUEUED') {
    return Response.json(notification, { status: 200, headers: corsHeaders })
  }

  const message = String(notification.payload?.message || 'Confirmation Headsit')
  const from = notification.channel === 'WHATSAPP'
    ? whatsappFrom
    : smsFrom
  if (!from) {
    return Response.json({ error: 'Channel sender is not configured' }, { status: 503, headers: corsHeaders })
  }

  const recipient = notification.channel === 'WHATSAPP'
    ? `whatsapp:${notification.recipient_phone}`
    : notification.recipient_phone
  const sender = notification.channel === 'WHATSAPP'
    ? `whatsapp:${from}`
    : from

  const form = new URLSearchParams({
    To: recipient,
    From: sender,
    Body: message,
  })
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form,
  })
  const result = await response.json()

  if (!response.ok) {
    await supabase
      .from('notifications')
      .update({ status: 'FAILED', error_message: result.message || 'Provider error' })
      .eq('id', notificationId)
    return Response.json({ error: 'Notification delivery failed' }, { status: 502, headers: corsHeaders })
  }

  await supabase
    .from('notifications')
    .update({
      status: 'SENT',
      provider_message_id: result.sid,
      sent_at: new Date().toISOString(),
      error_message: null,
    })
    .eq('id', notificationId)

  return Response.json({ status: 'SENT', provider_message_id: result.sid }, { status: 200, headers: corsHeaders })
})
