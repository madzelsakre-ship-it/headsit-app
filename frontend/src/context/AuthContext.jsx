import { createContext, useContext, useState, useEffect } from 'react'
import { supabase } from '../services/supabase'
import { configureOfflineSync } from '../offline/offlineSync'
const AuthContext = createContext()
export const useAuth = () => useContext(AuthContext)
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [boutique, setBoutique] = useState(null)
  const [boutiques, setBoutiques] = useState([])
  const [loading, setLoading] = useState(true)

  const requireSupabase = () => {
    if (!supabase) throw new Error('Configuration Supabase manquante')
  }

  const loadShops = async (authUser) => {
    requireSupabase()
    if (!authUser) {
      setUser(null)
      setBoutique(null)
      setBoutiques([])
      return
    }

    let { data: shops, error } = await supabase.rpc('list_my_shops')
    if (error) throw error

    let accessibleShops = shops || []
    if (accessibleShops.length === 0) {
      const shopName = String(authUser.user_metadata?.shop_name || '').trim()
      if (shopName) {
        const { data: shopId, error: shopError } = await supabase.rpc(
          'create_shop_for_current_user',
          { p_name: shopName },
        )
        if (shopError) throw shopError
        if (shopId) {
          await supabase.rpc('switch_preferred_shop', { p_shop_id: shopId })
          const refreshed = await supabase.rpc('list_my_shops')
          if (refreshed.error) throw refreshed.error
          accessibleShops = refreshed.data || []
        }
      }
    }
    setBoutiques(accessibleShops)

    const { data: profile } = await supabase
      .from('profiles')
      .select('display_name,preferred_shop_id,desired_monthly_profit,average_profit_per_product')
      .eq('id', authUser.id)
      .maybeSingle()

    const displayName = profile?.display_name
      || authUser.user_metadata?.display_name
      || authUser.user_metadata?.full_name
      || ''
    setUser({
      id: authUser.id,
      email: authUser.email,
      nom: displayName,
      display_name: displayName,
      desired_monthly_profit: Number(profile?.desired_monthly_profit || 0),
      average_profit_per_product: Number(profile?.average_profit_per_product || 0),
    })

    const selected = accessibleShops.find((shop) => shop.shop_id === profile?.preferred_shop_id)
      || accessibleShops[0]
      || null

    setBoutique(selected ? { id: selected.shop_id, nom: selected.name, role: selected.role, kind: selected.kind } : null)
  }

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }
    let mounted = true
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!mounted) return
      try {
        if (session?.user) {
          await loadShops(session.user)
        }
      } finally {
        setLoading(false)
      }
    })

    const { data: subscription } = supabase.auth.onAuthStateChange(async (_event, session) => {
      setLoading(true)
      try {
        if (session?.user) {
          await loadShops(session.user)
        } else {
          await loadShops(null)
        }
      } finally {
        setLoading(false)
      }
    })

    return () => {
      mounted = false
      subscription.subscription.unsubscribe()
    }
  }, [])
  useEffect(() => {
    configureOfflineSync(null, user?.id, boutique?.id)
  }, [user?.id, boutique?.id])
  const login = async (email, mot_de_passe) => {
    requireSupabase()
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password: mot_de_passe,
    })
    if (error) throw error
    if (data.user) await loadShops(data.user)
    return data
  }
  const register = async (payload) => {
    requireSupabase()
    if (!payload.nom?.trim()) {
      throw new Error('Nom complet requis')
    }
    if (!payload.nom_boutique?.trim()) {
      throw new Error('Nom de boutique requis')
    }
    if (String(payload.mot_de_passe || '').length < 8) {
      throw new Error('Mot de passe minimum 8 caractères')
    }
    const { data, error } = await supabase.auth.signUp({
      email: payload.email,
      password: payload.mot_de_passe,
      options: {
        data: {
          display_name: payload.nom.trim(),
          shop_name: payload.nom_boutique.trim(),
          business_type: payload.business_type || 'SHOP',
          desired_monthly_profit: Number(payload.desired_monthly_profit || 0),
          average_profit_per_product: Number(payload.average_profit_per_product || 0),
        },
      },
    })
    if (error) throw error

    if (!data.session) {
      const { data: loginData, error: loginError } =
        await supabase.auth.signInWithPassword({
          email: payload.email,
          password: payload.mot_de_passe,
        })
      if (loginError) {
        if (String(loginError.message || '').toLowerCase().includes('email not confirmed')) {
          return {
            ...data,
            requires_email_confirmation: true,
          }
        }
        throw loginError
      }
      if (!loginData.session) {
        throw new Error('Le compte a été créé mais aucune session n’est disponible.')
      }
      const { data: shopId, error: shopError } = await supabase.rpc(
        'create_shop_for_current_user',
        { p_name: payload.nom_boutique.trim() },
      )
      if (shopError) throw shopError
      await supabase
        .from('businesses')
        .update({ kind: payload.business_type || 'SHOP' })
        .eq('id', shopId)
      await supabase
        .from('profiles')
        .update({
          desired_monthly_profit: Number(payload.desired_monthly_profit || 0),
          average_profit_per_product: Number(payload.average_profit_per_product || 0),
        })
        .eq('id', loginData.user.id)
      await supabase.rpc('switch_preferred_shop', { p_shop_id: shopId })
      await loadShops(loginData.user)
      return { ...loginData, shop_id: shopId }
    }

    const { data: shopId, error: shopError } = await supabase.rpc(
      'create_shop_for_current_user',
      { p_name: payload.nom_boutique.trim() },
    )
    if (shopError) throw shopError
    await supabase
      .from('businesses')
      .update({ kind: payload.business_type || 'SHOP' })
      .eq('id', shopId)
    await supabase
      .from('profiles')
      .update({
        desired_monthly_profit: Number(payload.desired_monthly_profit || 0),
        average_profit_per_product: Number(payload.average_profit_per_product || 0),
      })
      .eq('id', data.user.id)
    await supabase.rpc('switch_preferred_shop', { p_shop_id: shopId })
    await loadShops(data.user)
    return { ...data, shop_id: shopId }
  }
  const switchShop = async (shopId) => {
    requireSupabase()
    const selected = boutiques.find((shop) => shop.shop_id === shopId)
    if (!selected) throw new Error('Boutique inaccessible')
    const { error } = await supabase.rpc('switch_preferred_shop', { p_shop_id: shopId })
    if (error) throw error
    setBoutique({ id: selected.shop_id, nom: selected.name, role: selected.role, kind: selected.kind })
  }
  const updateProfile = async (displayName, options = {}) => {
    requireSupabase()
    if (!user?.id) throw new Error('Compte non disponible')
    const name = displayName.trim()
    if (!name) throw new Error('Nom complet requis')
    const { error } = await supabase
      .from('profiles')
      .update({
        display_name: name,
        desired_monthly_profit: Number(options.desired_monthly_profit || 0),
        average_profit_per_product: Number(options.average_profit_per_product || 0),
      })
      .eq('id', user.id)
    if (error) throw error
    setUser((current) => current ? {
      ...current,
      nom: name,
      display_name: name,
      desired_monthly_profit: Number(options.desired_monthly_profit || 0),
      average_profit_per_product: Number(options.average_profit_per_product || 0),
    } : current)
  }
  const updateShopName = async (shopName) => {
    requireSupabase()
    if (!boutique?.id) throw new Error('Boutique non disponible')
    const name = shopName.trim()
    if (!name) throw new Error('Nom de boutique requis')
    const { error } = await supabase
      .from('businesses')
      .update({ name })
      .eq('id', boutique.id)
    if (error) throw error
    setBoutique((current) => current ? { ...current, nom: name } : current)
    setBoutiques((current) => current.map((shop) =>
      shop.shop_id === boutique.id ? { ...shop, name } : shop,
    ))
  }
  const updateShopKind = async (kind) => {
    requireSupabase()
    if (!boutique?.id) throw new Error('Boutique non disponible')
    if (!['SHOP','SUPPLIER','RESELLER'].includes(kind)) throw new Error('Type d’activité invalide')
    const { error } = await supabase
      .from('businesses')
      .update({ kind })
      .eq('id', boutique.id)
    if (error) throw error
    setBoutique((current) => current ? { ...current, kind } : current)
    setBoutiques((current) => current.map((shop) =>
      shop.shop_id === boutique.id ? { ...shop, kind } : shop,
    ))
  }
  const logout = async () => {
    requireSupabase()
    const { error } = await supabase.auth.signOut()
    if (error) throw error
    setUser(null)
    setBoutique(null)
    setBoutiques([])
  }
  return <AuthContext.Provider value={{ user, boutique, boutiques, switchShop, updateProfile, updateShopName, updateShopKind, login, register, logout, loading }}>{children}</AuthContext.Provider>
}
