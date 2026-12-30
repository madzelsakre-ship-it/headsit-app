import { createContext, useContext, useState, useEffect } from 'react'
import { supabase } from '../services/supabase'
import api from '../services/api'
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

    const { data: shops, error } = await supabase.rpc('list_my_shops')
    if (error) throw error

    const accessibleShops = shops || []
    setBoutiques(accessibleShops)

    const { data: profile } = await supabase
      .from('profiles')
      .select('preferred_shop_id')
      .eq('id', authUser.id)
      .maybeSingle()

    const selected = accessibleShops.find((shop) => shop.shop_id === profile?.preferred_shop_id)
      || accessibleShops[0]
      || null

    setBoutique(selected ? { id: selected.shop_id, nom: selected.name, role: selected.role } : null)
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
          setUser({ id: session.user.id, email: session.user.email })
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
          setUser({ id: session.user.id, email: session.user.email })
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
    configureOfflineSync(api, user?.id, boutique?.id)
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
    if (!payload.nom_boutique?.trim()) {
      throw new Error('Nom de boutique requis')
    }
    const { data, error } = await supabase.auth.signUp({
      email: payload.email,
      password: payload.mot_de_passe,
      options: {
        data: { display_name: payload.nom.trim() },
      },
    })
    if (error) throw error

    if (data.user && data.session) {
      const { data: shop, error: shopError } = await supabase
        .from('businesses')
        .insert({
          name: payload.nom_boutique.trim(),
          kind: 'SHOP',
          created_by: data.user.id,
        })
        .select()
        .single()
      if (shopError) throw shopError
      await supabase.rpc('switch_preferred_shop', { p_shop_id: shop.id })
      await loadShops(data.user)
    }

    return data
  }
  const switchShop = async (shopId) => {
    requireSupabase()
    const selected = boutiques.find((shop) => shop.shop_id === shopId)
    if (!selected) throw new Error('Boutique inaccessible')
    const { error } = await supabase.rpc('switch_preferred_shop', { p_shop_id: shopId })
    if (error) throw error
    setBoutique({ id: selected.shop_id, nom: selected.name, role: selected.role })
  }
  const logout = async () => {
    requireSupabase()
    const { error } = await supabase.auth.signOut()
    if (error) throw error
    setUser(null)
    setBoutique(null)
    setBoutiques([])
  }
  return <AuthContext.Provider value={{ user, boutique, boutiques, switchShop, login, register, logout, loading }}>{children}</AuthContext.Provider>
}
