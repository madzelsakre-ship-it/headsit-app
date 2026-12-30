
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowUpRight, Bell, ChevronRight, CircleAlert, Package, Radio, ShoppingBag, TrendingUp } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'

const fmt = (value) => Number(value || 0).toLocaleString('fr-FR') + ' F'
const states = {
  en_attente: { label: 'En attente', color: '#D99328', bg: '#FFF5E3' },
  en_attente_dm: { label: 'À confirmer', color: '#D99328', bg: '#FFF5E3' },
  confirmee: { label: 'Confirmées', color: '#566FE0', bg: '#EEF0FF' },
  payee: { label: 'Payées', color: '#18845F', bg: '#EAF6F0' },
  en_cours_livraison: { label: 'En livraison', color: '#795CC8', bg: '#F2EEFF' },
  livree: { label: 'Livrées', color: '#18845F', bg: '#EAF6F0' },
  annulee: { label: 'Annulées', color: '#C65D55', bg: '#FFF0EE' },
}

function Metric({ icon: Icon, label, value, detail, color, background, onClick }) {
  return (
    <button className="dashboard-metric-card" onClick={onClick} style={{ textAlign: 'left', border: '1px solid rgba(220,227,219,.9)', background: 'rgba(255,255,255,.92)', borderRadius: 18, padding: 18, minHeight: 132, cursor: onClick ? 'pointer' : 'default', boxShadow: '0 10px 30px rgba(38,60,48,.055)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span style={{ width: 38, height: 38, borderRadius: 11, background, color, display: 'grid', placeItems: 'center' }}><Icon size={18}/></span>
        {onClick && <ChevronRight size={17} color="#A3A79F"/>}
      </div>
      <div style={{ color: '#7D827A', fontSize: 12, marginTop: 14 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 3 }}>
        <strong style={{ fontSize: 23, lineHeight: 1.2, letterSpacing: '-.03em', color: '#1B241F' }}>{value}</strong>
        <span style={{ color: '#16805D', fontSize: 11, fontWeight: 700 }}>{detail}</span>
      </div>
    </button>
  )
}

function AnimatedMetric({ icon, label, value, detail, color, background, onClick }) {
  const [displayValue, setDisplayValue] = useState(value)

  useEffect(() => {
    if (typeof value !== 'number') {
      setDisplayValue(value)
      return
    }
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      setDisplayValue(value)
      return
    }
    const start = 0
    const duration = 520
    const startedAt = performance.now()
    let frame
    const animate = (now) => {
      const progress = Math.min((now - startedAt) / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplayValue(Math.round(start + (value - start) * eased))
      if (progress < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [value])

  return (
    <Metric
      icon={icon}
      label={label}
      value={displayValue}
      detail={detail}
      color={color}
      background={background}
      onClick={onClick}
    />
  )
}

export default function Dashboard() {
  const { user, boutique } = useAuth()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [commandes, setCommandes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const loadDashboard = async () => {
    if (!boutique?.id) {
      setData(null)
      setCommandes([])
      return
    }
    const today = new Date()
    const todayPrefix = today.toISOString().slice(0, 10)
    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)
    const yesterdayPrefix = yesterday.toISOString().slice(0, 10)

    try {
      const [ordersResult, stockResult, evolutionResult] = await Promise.all([
        supabase
          .from('orders')
          .select('*')
          .eq('shop_id', boutique.id)
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('business_stock')
          .select('quantity,low_stock_threshold')
          .eq('business_id', boutique.id),
        supabase
          .from('orders')
          .select('created_at,total,status')
          .eq('shop_id', boutique.id)
          .neq('status', 'ANNULEE')
          .gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()),
      ])
      if (ordersResult.error) throw ordersResult.error
      if (stockResult.error) throw stockResult.error
      if (evolutionResult.error) throw evolutionResult.error

      const allOrders = ordersResult.data || []
      const todayOrders = allOrders.filter((order) => order.created_at?.slice(0, 10) === todayPrefix && order.status !== 'ANNULEE')
      const yesterdayOrders = allOrders.filter((order) => order.created_at?.slice(0, 10) === yesterdayPrefix && order.status !== 'ANNULEE')
      const statusCounts = allOrders.reduce((result, order) => {
        const key = String(order.status).toLowerCase()
        result[key] = (result[key] || 0) + 1
        return result
      }, {})
      const evolutionMap = new Map()
      for (const order of evolutionResult.data || []) {
        const day = order.created_at.slice(0, 10)
        evolutionMap.set(day, (evolutionMap.get(day) || 0) + Number(order.total || 0))
      }
      const evolution = Array.from({ length: 7 }, (_, index) => {
        const date = new Date(today)
        date.setDate(date.getDate() - (6 - index))
        const day = date.toISOString().slice(0, 10)
        return { jour: day, total: evolutionMap.get(day) || 0 }
      })

      setData({
        ventes_jour: todayOrders.reduce((sum, order) => sum + Number(order.total || 0), 0),
        ventes_hier: yesterdayOrders.reduce((sum, order) => sum + Number(order.total || 0), 0),
        commandes: Object.entries(statusCounts).map(([statut, count]) => ({ statut, count })),
        alertes_stock: (stockResult.data || []).filter((row) => Number(row.quantity) <= Number(row.low_stock_threshold)).length,
        evolution_7j: evolution,
      })
      setCommandes(allOrders.slice(0, 6).map((order) => ({
        ...order,
        client_nom: order.customer_name,
        date: order.created_at,
        live_id: order.live_session_id,
        total: order.total,
        statut: String(order.status).toLowerCase(),
      })))
    } catch (err) {
      setError(err.message || 'Impossible de charger les données du tableau de bord.')
    }
  }

  useEffect(() => {
    setLoading(true)
    loadDashboard().finally(() => setLoading(false))
  }, [boutique?.id])

  if (loading) return (
    <main className="dashboard-page" style={{ minHeight:'100vh', background:'#F6F7F3', padding:'26px 30px 36px' }}>
      <div className="headsit-skeleton" style={{ width:260, height:48, marginBottom:24 }}/>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(4,minmax(0,1fr))', gap:12, marginBottom:16 }}>
        {[0,1,2,3].map((item) => <div key={item} className="headsit-skeleton" style={{ height:132 }}/>)}
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'minmax(0,1.7fr) minmax(270px,.8fr)', gap:16 }}>
        <div className="headsit-skeleton" style={{ height:320 }}/>
        <div className="headsit-skeleton" style={{ height:320 }}/>
      </div>
    </main>
  )

  const total = data?.commandes?.reduce((sum, item) => sum + Number(item.count), 0) || 0
  const pending = data?.commandes?.find((item) => item.statut === 'en_attente')?.count || 0
  const change = data?.ventes_hier > 0 ? Math.round(((data.ventes_jour - data.ventes_hier) / data.ventes_hier) * 100) : 0

  return (
    <main className="dashboard-page" style={{ minHeight: '100vh', background: 'linear-gradient(135deg,#F7F9F5 0%,#F4F7F2 55%,#F9F7F2 100%)', padding: '26px 30px 36px' }}>
      <header className="dashboard-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 24, position:'relative', overflow:'hidden', borderRadius:22, padding:'22px 24px', background:'linear-gradient(120deg,rgba(255,255,255,.96),rgba(241,248,244,.92))', border:'1px solid rgba(220,227,219,.9)', boxShadow:'0 16px 42px rgba(38,60,48,.07)' }}>
        <div>
          <p style={{ color: '#748278', fontSize: 10, letterSpacing: '.14em', marginBottom: 7, fontWeight:800 }}>TABLEAU DE BORD</p>
          <h1 style={{ color: '#1B241F', fontSize: 26, lineHeight: 1.15, letterSpacing: '-.04em' }}>
            Bonjour{user?.nom?.trim() ? `, ${user.nom.trim().split(/\s+/)[0]}` : ''} 👋
          </h1>
          <p style={{ color: '#8D938B', fontSize: 12, marginTop: 5 }}>{boutique?.nom || 'Votre boutique'} · Vue d’ensemble de votre activité</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ position: 'relative' }}>
            <button aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen((open) => !open)} style={{ width: 42, height: 42, borderRadius: 12, border: '1px solid #E7E9E3', background: '#fff', color: '#697069', display: 'grid', placeItems: 'center', position: 'relative' }}>
              <Bell size={18}/>
              {(data?.alertes_stock || 0) > 0 && <span style={{ position:'absolute', top:7, right:7, width:7, height:7, borderRadius:'50%', background:'#C65D55', border:'2px solid #fff' }}/>}
            </button>
            {notificationsOpen && (
              <div style={{ position:'absolute', right:0, top:50, width:280, zIndex:20, background:'#fff', border:'1px solid #E7E9E3', borderRadius:12, boxShadow:'0 16px 40px rgba(27,39,32,.12)', padding:10 }}>
                <div style={{ fontSize:12, fontWeight:800, padding:'4px 6px 8px' }}>Notifications</div>
                {(data?.alertes_stock || 0) > 0
                  ? <button onClick={() => { setNotificationsOpen(false); navigate('/produits') }} style={{ width:'100%', textAlign:'left', border:0, borderRadius:8, background:'#FFF6E8', color:'#7C571C', padding:10, fontSize:11 }}>{data.alertes_stock} produit(s) nécessitent un réapprovisionnement.</button>
                  : <div style={{ color:'#969B93', fontSize:11, padding:'8px 6px' }}>Aucune alerte pour le moment.</div>}
              </div>
            )}
          </div>
          <button onClick={() => navigate('/live')} style={{ height: 42, border: 0, borderRadius: 12, background: '#1D9E75', color: '#fff', padding: '0 16px', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 12 }}><Radio size={16}/> Démarrer un live</button>
        </div>
      </header>

      {error && <div role="alert" style={{ marginBottom: 16, padding: 12, borderRadius: 10, background: '#FFF0EE', color: '#A8443C', fontSize: 13 }}>{error}</div>}

      <section className="dashboard-metrics" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 12, marginBottom: 16 }}>
        <Metric icon={TrendingUp} label="Ventes aujourd’hui" value={fmt(data?.ventes_jour)} detail={`${change >= 0 ? '+' : ''}${change}%`} color="#167B5B" background="#E8F5EF" onClick={() => navigate('/rapports')}/>
        <AnimatedMetric icon={ShoppingBag} label="Commandes" value={total} detail={`${pending} à traiter`} color="#4F65C8" background="#EEF1FF" onClick={() => navigate('/commandes')}/>
        <AnimatedMetric icon={CircleAlert} label="Alertes de stock" value={data?.alertes_stock || 0} detail={(data?.alertes_stock || 0) ? 'À réapprovisionner' : 'Niveau OK'} color="#B66B18" background="#FFF3DE" onClick={() => navigate('/produits')}/>
        <Metric icon={Package} label="Ventes hier" value={fmt(data?.ventes_hier)} detail="Journalier" color="#C65D55" background="#FFF0EE"/>
      </section>

      <section className="dashboard-middle" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.7fr) minmax(270px,.8fr)', gap: 16, marginBottom: 16 }}>
        <article className="dashboard-chart-card" style={{ background: 'rgba(255,255,255,.94)', border: '1px solid rgba(220,227,219,.9)', borderRadius: 18, padding: '18px 20px 12px', minHeight: 320, boxShadow:'0 12px 32px rgba(38,60,48,.05)' }}>
          <h2 style={{ fontSize: 15, color: '#253129' }}>Activité des ventes</h2>
          <p style={{ color: '#9A9E97', fontSize: 11, margin: '3px 0 8px' }}>Évolution sur les 7 derniers jours</p>
          <div style={{ height: 255, position:'relative' }}>
            {(data?.evolution_7j || []).every((item) => Number(item.total) === 0) && (
              <div style={{ position:'absolute', inset:0, zIndex:2, display:'grid', placeItems:'center', color:'#9A9E97', fontSize:12, background:'linear-gradient(to bottom,rgba(255,255,255,.35),rgba(255,255,255,.85))' }}>
                Aucune vente enregistrée sur les 7 derniers jours
              </div>
            )}
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.evolution_7j || []} margin={{ top: 12, right: 8, bottom: 0, left: -18 }}>
                <defs><linearGradient id="salesV14" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1D9E75" stopOpacity={0.2}/><stop offset="100%" stopColor="#1D9E75" stopOpacity={0}/></linearGradient></defs>
                <XAxis dataKey="jour" tick={{ fontSize: 10, fill: '#A1A59E' }} tickLine={false} axisLine={false} tickFormatter={(value) => new Date(value).toLocaleDateString('fr-FR', { weekday: 'short' })}/>
                <YAxis tick={{ fontSize: 10, fill: '#A1A59E' }} tickLine={false} axisLine={false} tickFormatter={(value) => value >= 1000 ? `${Math.round(value / 1000)}k` : value}/>
                <Tooltip formatter={(value) => [fmt(value), 'Ventes']} contentStyle={{ border: '1px solid #ECEDE8', borderRadius: 10, fontSize: 11 }}/>
                <Area type="monotone" dataKey="total" stroke="#1D9E75" strokeWidth={2.5} fill="url(#salesV14)" activeDot={{ r: 5, fill: '#1D9E75', stroke: '#fff', strokeWidth: 3 }}/>
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="dashboard-orders-card" style={{ background: 'rgba(255,255,255,.94)', border: '1px solid rgba(220,227,219,.9)', borderRadius: 18, padding: 18, minHeight: 320, boxShadow:'0 12px 32px rgba(38,60,48,.05)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div><h2 style={{ fontSize: 15, color: '#253129' }}>Commandes</h2><p style={{ color: '#9A9E97', fontSize: 11, marginTop: 3 }}>{total} au total</p></div>
            <button aria-label="Voir les commandes" onClick={() => navigate('/commandes')} style={{ width: 34, height: 34, border: '1px solid #E7E9E3', borderRadius: 9, background: '#FAFAF8', color: '#697069', display: 'grid', placeItems: 'center' }}><ArrowUpRight size={15}/></button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(data?.commandes || []).map((item) => {
              const meta = states[item.statut] || { label: item.statut, color: '#7A8078', bg: '#F2F3F0' }
              const ratio = total ? Math.round(Number(item.count) / total * 100) : 0
              return <div key={item.statut} style={{ padding: '8px 10px', borderRadius: 11, background: '#FBFBF9' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 7 }}><span style={{ color: '#626860', fontSize: 11 }}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: meta.color, marginRight: 8 }}/>{meta.label}</span><strong style={{ fontSize: 12 }}>{item.count}</strong></div>
                <div style={{ height: 4, borderRadius: 99, background: '#ECEEE9', overflow: 'hidden' }}><div style={{ width: `${ratio}%`, height: '100%', background: meta.color }}/></div>
              </div>
            })}
          </div>
        </article>
      </section>

      <section className="dashboard-recent-card" style={{ background: 'rgba(255,255,255,.94)', border: '1px solid rgba(220,227,219,.9)', borderRadius: 18, overflow: 'hidden', boxShadow:'0 12px 32px rgba(38,60,48,.05)' }}>
        <div style={{ minHeight: 58, padding: '10px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #EFF0EC' }}>
          <h2 style={{ fontSize: 15, color: '#253129' }}>Dernières commandes</h2>
          <button onClick={() => navigate('/commandes')} style={{ border: 0, background: 'transparent', color: '#1D8A67', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>Voir tout <ChevronRight size={14}/></button>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr>{['Commande', 'Client', 'Montant', 'Source', 'Statut', 'Date'].map((label) => <th key={label} style={{ textAlign: 'left', color: '#9A9E97', fontSize: 10, padding: '10px 18px', background: '#FBFBF9', borderBottom: '1px solid #EFF0EC' }}>{label}</th>)}</tr></thead>
            <tbody>{commandes.map((order) => {
              const meta = states[order.statut] || { label: order.statut, color: '#7A8078', bg: '#F2F3F0' }
              return <tr key={order.id} style={{ borderBottom: '1px solid #F0F1ED' }}>
                <td style={{ padding: '12px 18px', color: '#5E665F', fontFamily: 'monospace' }}>#{String(order.id).slice(-6).toUpperCase()}</td>
                <td style={{ padding: '12px 18px', color: '#27322B', fontWeight: 700 }}>{order.client_nom || '—'}</td>
                <td style={{ padding: '12px 18px', fontWeight: 800 }}>{fmt(order.total)}</td>
                <td style={{ padding: '12px 18px', color: '#697069' }}>{order.live_id ? 'Live' : 'Boutique'}</td>
                <td style={{ padding: '12px 18px' }}><span style={{ display: 'inline-flex', alignItems: 'center', height: 24, padding: '0 8px', borderRadius: 99, background: meta.bg, color: meta.color, fontSize: 10, fontWeight: 800 }}>{meta.label}</span></td>
                <td style={{ padding: '12px 18px', color: '#8B9088' }}>{new Date(order.date).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}</td>
              </tr>
            })}{commandes.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center', padding: 28, color: '#9A9E97' }}>Aucune commande pour le moment</td></tr>}</tbody>
          </table>
        </div>
      </section>
    </main>
  )
}