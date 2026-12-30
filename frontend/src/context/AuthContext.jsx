import { createContext, useContext, useState, useEffect } from 'react'
import api from '../services/api'
const AuthContext = createContext()
export const useAuth = () => useContext(AuthContext)
export function AuthProvider({ children }) {
  const [user, setUser] = useState({ id: 'demo', nom: 'Amina Koné', email: 'amina@demo.headsit.local' })
  const [boutique, setBoutique] = useState({ id: 'demo', nom: 'Boutique Amina' })
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const u = localStorage.getItem('headsit_user')
    const b = localStorage.getItem('headsit_boutique')
    if (u && b) {
      setUser(JSON.parse(u)); setBoutique(JSON.parse(b))
    } else {
      setUser({ id: 'demo', nom: 'Amina Koné', email: 'amina@demo.headsit.local' })
      setBoutique({ id: 'demo', nom: 'Boutique Amina' })
    }
    setLoading(false)
  }, [])
  const login = async (email, mot_de_passe) => {
    const { data } = await api.post('/auth/login', { email, mot_de_passe })
    localStorage.setItem('headsit_token', data.token)
    localStorage.setItem('headsit_user', JSON.stringify(data.user))
    localStorage.setItem('headsit_boutique', JSON.stringify(data.boutique))
    setUser(data.user); setBoutique(data.boutique); return data
  }
  const register = async (payload) => {
    const { data } = await api.post('/auth/register', payload)
    localStorage.setItem('headsit_token', data.token)
    localStorage.setItem('headsit_user', JSON.stringify(data.user))
    localStorage.setItem('headsit_boutique', JSON.stringify(data.boutique))
    setUser(data.user); setBoutique(data.boutique); return data
  }
  const logout = () => {
    localStorage.removeItem('headsit_token')
    localStorage.removeItem('headsit_user')
    localStorage.removeItem('headsit_boutique')
    setUser({ id: 'demo', nom: 'Amina Koné', email: 'amina@demo.headsit.local' })
    setBoutique({ id: 'demo', nom: 'Boutique Amina' })
  }
  return <AuthContext.Provider value={{ user, boutique, login, register, logout, loading }}>{children}</AuthContext.Provider>
}
