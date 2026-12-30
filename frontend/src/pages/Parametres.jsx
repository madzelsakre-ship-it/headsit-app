import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import Button from '../components/ui/Button'

export default function Parametres() {
  const { user, boutique, updateProfile, updateShopName, logout } = useAuth()
  const [displayName, setDisplayName] = useState('')
  const [shopName, setShopName] = useState('')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    setDisplayName(user?.nom || '')
  }, [user?.nom])

  useEffect(() => {
    setShopName(boutique?.nom || '')
  }, [boutique?.nom])

  const saveProfile = async (event) => {
    event.preventDefault()
    setSaving(true)
    setFeedback('')
    try {
      await updateProfile(displayName)
      setFeedback('Profil enregistré.')
    } catch (err) {
      setFeedback(err.message || 'Impossible d’enregistrer le profil.')
    } finally {
      setSaving(false)
    }
  }

  const saveShop = async (event) => {
    event.preventDefault()
    setSaving(true)
    setFeedback('')
    try {
      await updateShopName(shopName)
      setFeedback('Boutique enregistrée.')
    } catch (err) {
      setFeedback(err.message || 'Impossible d’enregistrer la boutique.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="headsit-page headsit-settings-page" style={{ padding:'28px 32px', maxWidth:760 }}>
      <header style={{ marginBottom:24 }}>
        <h1 style={{ fontSize:22, fontWeight:700 }}>Paramètres</h1>
        <p style={{ color:'var(--muted)', fontSize:13, marginTop:4 }}>Gérez votre profil et votre boutique.</p>
      </header>

      {feedback && (
        <div role="status" style={{ marginBottom:16, padding:'10px 12px', borderRadius:9, background:'#EAF6F0', color:'#167B5B', fontSize:12 }}>
          {feedback}
        </div>
      )}

      <section style={{ background:'var(--surface)', border:'1px solid var(--border)', borderRadius:'var(--radius)', padding:20, marginBottom:16 }}>
        <h2 style={{ fontSize:15, marginBottom:14 }}>Compte</h2>
        <form onSubmit={saveProfile}>
          <label style={{ display:'block', fontSize:12, fontWeight:600, marginBottom:6 }}>Nom complet</label>
          <input
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            required
            style={{ display:'block', width:'100%', marginBottom:12 }}
          />
          <label style={{ display:'block', fontSize:12, fontWeight:600, marginBottom:6 }}>Email</label>
          <input value={user?.email || ''} readOnly style={{ display:'block', width:'100%', marginBottom:14, color:'var(--muted)' }} />
          <Button type="submit" variant="primary" disabled={saving}>Enregistrer le profil</Button>
        </form>
      </section>

      <section style={{ background:'var(--surface)', border:'1px solid var(--border)', borderRadius:'var(--radius)', padding:20, marginBottom:16 }}>
        <h2 style={{ fontSize:15, marginBottom:14 }}>Boutique active</h2>
        <form onSubmit={saveShop}>
          <label style={{ display:'block', fontSize:12, fontWeight:600, marginBottom:6 }}>Nom de la boutique</label>
          <input
            value={shopName}
            onChange={(event) => setShopName(event.target.value)}
            required
            style={{ display:'block', width:'100%', marginBottom:12 }}
          />
          <div style={{ fontSize:12, color:'var(--muted)', marginBottom:14 }}>
            Rôle actif : <strong>{boutique?.role || '—'}</strong>
          </div>
          <Button type="submit" variant="primary" disabled={saving}>Enregistrer la boutique</Button>
        </form>
      </section>

      <section style={{ border:'1px solid #FECACA', borderRadius:'var(--radius)', padding:20 }}>
        <h2 style={{ fontSize:15, marginBottom:8 }}>Session</h2>
        <p style={{ color:'var(--muted)', fontSize:12, marginBottom:14 }}>Fermer la session sur cet appareil.</p>
        <Button onClick={logout}>Se déconnecter</Button>
      </section>
    </div>
  )
}
