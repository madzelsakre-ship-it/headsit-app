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
