import { createClient } from 'npm:@supabase/supabase-js@2'
import ExcelJS from 'npm:exceljs@4.4.0'
import PDFDocument from 'npm:pdfkit@0.17.2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: 'Server configuration missing' }, { status: 500, headers: corsHeaders })
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return Response.json({ error: 'Authentication required' }, { status: 401, headers: corsHeaders })

  const body = await req.json()
  const shopId = body.shop_id as string
  const format = String(body.format || '').toUpperCase()
  const liveSessionId = body.live_session_id as string | null
  const debut = body.debut as string | undefined
  const fin = body.fin as string | undefined
  if (!shopId || !['PDF', 'XLSX'].includes(format)) {
    return Response.json({ error: 'shop_id and format required' }, { status: 400, headers: corsHeaders })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey)
  const token = authHeader.replace(/^Bearer\s+/i, '')
  const { data: authData, error: authError } = await supabase.auth.getUser(token)
  if (authError || !authData.user) {
    return Response.json({ error: 'Invalid session' }, { status: 401, headers: corsHeaders })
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

  let query = supabase
    .from('orders')
    .select('id,customer_name,customer_phone,status,total,created_at,live_session_id,order_items(quantity,unit_price,products(name))')
    .eq('shop_id', shopId)
    .neq('status', 'ANNULEE')
    .order('created_at', { ascending: false })

  if (liveSessionId) query = query.eq('live_session_id', liveSessionId)
  if (debut) query = query.gte('created_at', `${debut}T00:00:00.000Z`)
  if (fin) query = query.lte('created_at', `${fin}T23:59:59.999Z`)

  const { data: orders, error: ordersError } = await query
  if (ordersError) {
    return Response.json({ error: ordersError.message }, { status: 500, headers: corsHeaders })
  }

  const rows = (orders || []).map((order: any) => ({
    id: order.id,
    date: new Date(order.created_at).toISOString(),
    client: order.customer_name,
    telephone: order.customer_phone || '',
    statut: order.status,
    live_session_id: order.live_session_id || '',
    total: Number(order.total || 0),
  }))

  if (format === 'XLSX') {
    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'Headsit'
    const sheet = workbook.addWorksheet('Commandes')
    sheet.columns = [
      { header: 'Commande', key: 'id', width: 38 },
      { header: 'Date', key: 'date', width: 24 },
      { header: 'Client', key: 'client', width: 24 },
      { header: 'Téléphone', key: 'telephone', width: 20 },
      { header: 'Statut', key: 'statut', width: 16 },
      { header: 'Session Live', key: 'live_session_id', width: 38 },
      { header: 'Total XOF', key: 'total', width: 16 },
    ]
    sheet.addRows(rows)
    const buffer = await workbook.xlsx.writeBuffer()
    return new Response(buffer, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="headsit-report-${debut || 'all'}-${fin || 'all'}.xlsx"`,
      },
    })
  }

  const chunks: Uint8Array[] = []
  const doc = new PDFDocument({ margin: 40 })
  doc.on('data', (chunk: Uint8Array) => chunks.push(chunk))
  const completed = new Promise<Uint8Array>((resolve) => {
    doc.on('end', () => {
      const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
      const output = new Uint8Array(length)
      let offset = 0
      for (const chunk of chunks) {
        output.set(chunk, offset)
        offset += chunk.length
      }
      resolve(output)
    })
  })

  doc.fontSize(16).text('Rapport Headsit')
  doc.moveDown()
  doc.fontSize(10).text(`Boutique: ${shopId}`)
  doc.text(`Période: ${debut || 'Toutes'} → ${fin || 'Toutes'}`)
  doc.text(`Session Live: ${liveSessionId || 'Toutes'}`)
  doc.moveDown()
  for (const row of rows) {
    doc.text(`#${row.id.slice(-8).toUpperCase()} - ${row.client} - ${row.status} - ${row.total.toLocaleString('fr-FR')} XOF`)
  }
  doc.end()
  const pdf = await completed

  return new Response(pdf, {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="headsit-report-${debut || 'all'}-${fin || 'all'}.pdf"`,
    },
  })
})
