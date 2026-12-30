import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { LayoutDashboard, Package, ShoppingCart, Radio, BarChart2, Settings, LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'
import { syncOfflineMutations } from '../../offline/offlineSync'
const nav = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/produits', icon: Package, label: 'Produits' },
  { to: '/commandes', icon: ShoppingCart, label: 'Commandes' },
  { to: '/live', icon: Radio, label: 'Live' },
  { to: '/rapports', icon: BarChart2, label: 'Rapports' },
  { to: '/parametres', icon: Settings, label: 'Paramètres' },
]
export default function Layout() {
  const { boutique, boutiques, switchShop, logout } = useAuth()
  const [offlineStatus, setOfflineStatus] = useState({ status: navigator.onLine ? 'synced' : 'offline', pending: 0 })
  const [installPrompt, setInstallPrompt] = useState(null)
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    const updateConnection = () => setOfflineStatus((current) => ({
      ...current,
      status: navigator.onLine ? 'synced' : 'offline',
    }))
    const updateSync = (event) => setOfflineStatus(event.detail)
    window.addEventListener('online', updateConnection)
    window.addEventListener('offline', updateConnection)
    window.addEventListener('headsit-offline-sync', updateSync)
    const handleInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    const handleInstalled = () => {
      setInstalled(true)
      setInstallPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)
    if (navigator.onLine) syncOfflineMutations().catch(() => {})
    return () => {
      window.removeEventListener('online', updateConnection)
      window.removeEventListener('offline', updateConnection)
      window.removeEventListener('headsit-offline-sync', updateSync)
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])
  const installApp = async () => {
    if (!installPrompt) return
    installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }
  return (
    <div style={{ display:'flex', minHeight:'100vh' }}>
      <aside className="headsit-sidebar" style={{ width:220, background:'var(--surface)', borderRight:'1px solid var(--border)', display:'flex', flexDirection:'column', padding:'20px 0', position:'fixed', top:0, left:0, bottom:0, zIndex:100 }}>
        <div className="headsit-brand" style={{ padding:'0 20px 20px', borderBottom:'1px solid var(--border)', marginBottom:12 }}>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <div style={{ width:38, height:38, borderRadius:12, background:'linear-gradient(135deg,#65A99C,#2F7D6D)', boxShadow:'0 8px 18px rgba(63,138,130,.22)', display:'flex', alignItems:'center', justifyContent:'center', color:'#fff', fontWeight:800, fontSize:16 }}>H</div>
            <div>
              <div style={{ fontWeight:600, fontSize:14 }}>Headsit</div>
              {boutiques?.length > 1 ? (
                <select
                  aria-label="Boutique active"
                  value={boutique?.id || ''}
                  onChange={(event) => switchShop(event.target.value).catch(() => {})}
                  style={{ marginTop:3, maxWidth:145, fontSize:11, padding:'4px 6px', border:'1px solid var(--border)', borderRadius:6, background:'var(--surface)', color:'var(--text)' }}
                >
                  {boutiques.map((shop) => (
                    <option key={shop.shop_id} value={shop.shop_id}>{shop.name}</option>
                  ))}
                </select>
              ) : (
                <div style={{ fontSize:11, color:'var(--muted)' }}>{boutique?.nom || 'Ma boutique'}</div>
              )}
            </div>
          </div>
          <div style={{ marginTop:10, fontSize:10, color:offlineStatus.status === 'offline' ? 'var(--danger)' : 'var(--muted)' }}>
            {offlineStatus.status === 'offline'
              ? 'Hors-ligne'
              : offlineStatus.pending > 0
                ? `${offlineStatus.pending} modification(s) en attente`
                : 'Synchronisé'}
          </div>
          {installPrompt && (
            <button type="button" onClick={installApp} style={{ width:'100%', marginTop:10, padding:'8px 10px', border:'1px solid rgba(106,166,160,.24)', borderRadius:9, background:'var(--accent-light)', color:'var(--accent-dark)', fontSize:11, fontWeight:700 }}>
              Installer l’application
            </button>
          )}
        </div>
        <nav style={{ flex:1, padding:'0 10px' }}>
          {nav.map(({ to, icon: Icon, label }) => (
            <NavLink key={to} to={to} end={to==='/'}
              style={({ isActive }) => ({ display:'flex', alignItems:'center', gap:10, padding:'9px 12px', borderRadius:8, marginBottom:2, color: isActive ? 'var(--accent)' : 'var(--muted)', background: isActive ? 'var(--accent-light)' : 'transparent', fontWeight: isActive ? 500 : 400, transition:'all .15s', textDecoration:'none' })}>
              <Icon size={18}/><span style={{ fontSize:13 }}>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="headsit-logout" style={{ padding:'12px 10px', borderTop:'1px solid var(--border)' }}>
          <button onClick={logout} style={{ display:'flex', alignItems:'center', gap:10, padding:'9px 12px', borderRadius:8, width:'100%', background:'none', border:'none', color:'var(--muted)', fontSize:13, cursor:'pointer' }}>
            <LogOut size={18}/> Déconnexion
          </button>
        </div>
      </aside>
      <main className="headsit-main" style={{ marginLeft:220, flex:1, minHeight:'100vh' }}><Outlet/></main>
    </div>
  )
}
