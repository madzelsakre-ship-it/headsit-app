
import { useEffect, useState } from 'react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowUpRight, Bell, ChevronRight, CircleAlert, Package, Radio, ShoppingBag, TrendingUp } from 'lucide-react'
import api from '../services/api'
import { useAuth } from '../context/AuthContext'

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
    <button onClick={onClick} style={{ textAlign: 'left', border: '1px solid #E9ECE6', background: '#fff', borderRadius: 16, padding: 18, minHeight: 132, cursor: onClick ? 'pointer' : 'default', boxShadow: '0 4px 18px rgba(27,39,32,.035)' }}>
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

export default function Dashboard() {
  const { user, boutique } = useAuth()
  const [data, setData] = useState(null)
  const [commandes, setCommandes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [simulation, setSimulation] = useState(null)
  const [simulationLoading, setSimulationLoading] = useState(false)

  const loadDashboard = () => Promise.all([api.get('/dashboard'), api.get('/commandes?limit=6')])
      .then(([dashboard, orders]) => {
        setData(dashboard.data)
        setCommandes(orders.data || [])
      })
      .catch(() => setError('Impossible de charger les données du tableau de bord. Réessayez dans un instant.'))

  useEffect(() => { loadDashboard().finally(() => setLoading(false)) }, [])

  const launchSimulation = async () => {
    setSimulationLoading(true)
    setError('')
    try {
      const { data: result } = await api.post('/demo/simulation')
      setSimulation(result)
      await loadDashboard()
    } catch (err) {
      setError(err.response?.data?.message || 'La simulation ne peut pas être lancée.')
    } finally {
      setSimulationLoading(false)
    }
  }

  if (loading) return <div style={{ padding: 40, color: '#858A83' }}>Chargement du tableau de bord…</div>

  const total = data?.commandes?.reduce((sum, item) => sum + Number(item.count), 0) || 0
  const pending = data?.commandes?.find((item) => item.statut === 'en_attente')?.count || 0
  const change = data?.ventes_hier > 0 ? Math.round(((data.ventes_jour - data.ventes_hier) / data.ventes_hier) * 100) : 0

  return (
    <main className="dashboard-page" style={{ minHeight: '100vh', background: '#F6F7F3', padding: '26px 30px 36px' }}>
      <header className="dashboard-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 24 }}>
        <div>
          <p style={{ color: '#969B93', fontSize: 11, letterSpacing: '.08em', marginBottom: 5 }}>TABLEAU DE BORD</p>
          <h1 style={{ color: '#1B241F', fontSize: 26, lineHeight: 1.15, letterSpacing: '-.04em' }}>Bonjour, {user?.nom?.split(' ')[0] || 'Amina'} 👋</h1>
          <p style={{ color: '#8D938B', fontSize: 12, marginTop: 5 }}>{boutique?.nom || 'Votre boutique'} · Vue d’ensemble de votre activité</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button aria-label="Notifications" style={{ width: 42, height: 42, borderRadius: 12, border: '1px solid #E7E9E3', background: '#fff', color: '#697069', display: 'grid', placeItems: 'center' }}><Bell size={18}/></button>
          <button onClick={() => window.location.href = '/live'} style={{ height: 42, border: 0, borderRadius: 12, background: '#1D9E75', color: '#fff', padding: '0 16px', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 12 }}><Radio size={16}/> Démarrer un live</button>
        </div>
      </header>

      {error && <div role="alert" style={{ marginBottom: 16, padding: 12, borderRadius: 10, background: '#FFF0EE', color: '#A8443C', fontSize: 13 }}>{error}</div>}

      <section className="dashboard-banner" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) minmax(260px,.8fr)', gap: 16, marginBottom: 16, padding: 20, borderRadius: 18, background: 'linear-gradient(120deg,#13221B,#1B3629)', color: '#F5FAF7', boxShadow: '0 12px 32px rgba(19,34,27,.12)' }}>
        <div>
          <div style={{ color: '#8DCAA9', fontSize: 10, letterSpacing: '.1em', fontWeight: 800 }}>SCÉNARIO FICTIF · MODE DÉMO</div>
          <h2 style={{ fontSize: 19, marginTop: 7 }}>Amina Koné, vendeuse à Abidjan</h2>
          <p style={{ color: '#C0D0C5', fontSize: 12, lineHeight: 1.6, maxWidth: 520, marginTop: 6 }}>
            Regardez son parcours : elle reçoit un réassort, prépare une commande pour Fatou, puis suit la vente jusqu’à la livraison. Les données sont fictives et restent dans cette démo.
          </p>
          <button disabled={simulationLoading} onClick={launchSimulation} style={{ marginTop: 13, height: 38, border: 0, borderRadius: 10, background: '#63C495', color: '#10251B', padding: '0 14px', fontWeight: 800, fontSize: 12, opacity: simulationLoading ? .65 : 1 }}>
            {simulationLoading ? 'Simulation en cours…' : simulation ? 'Rejouer la simulation' : 'Voir la simulation'}
          </button>
        </div>
        <div style={{ alignSelf: 'center', display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
          {(simulation?.stock || [{ produit: 'Robe bogolan', code_live: 'B12', quantite: 12 }, { produit: 'Sac en cuir', code_live: 'B13', quantite: 8 }]).map((item) => (
            <div key={item.code_live} style={{ background: 'rgba(255,255,255,.08)', border: '1px solid rgba(255,255,255,.1)', borderRadius: 12, padding: 11 }}>
              <div style={{ color: '#9CC9AD', fontSize: 10, fontWeight: 800 }}>{item.code_live}</div>
              <div style={{ fontSize: 11, marginTop: 4 }}>{item.produit}</div>
              <strong style={{ display: 'block', fontSize: 17, marginTop: 6 }}>{item.quantite} <span style={{ color: '#AFC0B5', fontSize: 10, fontWeight: 500 }}>en stock</span></strong>
            </div>
          ))}
        </div>
        {simulation && <div style={{ gridColumn: '1/-1', borderTop: '1px solid rgba(255,255,255,.13)', paddingTop: 13, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 8 }}>
          {simulation.actions.map((action, index) => <div key={action.titre} style={{ display: 'flex', gap: 9, alignItems: 'flex-start', background: 'rgba(255,255,255,.06)', padding: 10, borderRadius: 10 }}>
            <span style={{ width: 22, height: 22, flex: '0 0 22px', borderRadius: 99, background: '#63C495', color: '#10251B', display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 900 }}>{index + 1}</span>
            <div><strong style={{ display: 'block', fontSize: 11 }}>{action.titre}</strong><span style={{ color: '#B9C9BE', fontSize: 10 }}>{action.detail}</span></div>
          </div>)}
          <div style={{ gridColumn: '1/-1', color: '#8DCAA9', fontSize: 11, fontWeight: 700 }}>Commande #{String(simulation.commande.id).slice(-4).toUpperCase()} · {fmt(simulation.total_ventes)} · commande livrée</div>
        </div>}
      </section>

      <section className="dashboard-metrics" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 12, marginBottom: 16 }}>
        <Metric icon={TrendingUp} label="Ventes aujourd’hui" value={fmt(data?.ventes_jour)} detail={`${change >= 0 ? '+' : ''}${change}%`} color="#167B5B" background="#E8F5EF" onClick={() => window.location.href = '/rapports'}/>
        <Metric icon={ShoppingBag} label="Commandes" value={total} detail={`${pending} à traiter`} color="#4F65C8" background="#EEF1FF" onClick={() => window.location.href = '/commandes'}/>
        <Metric icon={CircleAlert} label="Alertes de stock" value={data?.alertes_stock || 0} detail={(data?.alertes_stock || 0) ? 'À réapprovisionner' : 'Niveau OK'} color="#B66B18" background="#FFF3DE" onClick={() => window.location.href = '/produits'}/>
        <Metric icon={Package} label="Ventes hier" value={fmt(data?.ventes_hier)} detail="Journalier" color="#C65D55" background="#FFF0EE"/>
      </section>

      <section className="dashboard-middle" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.7fr) minmax(270px,.8fr)', gap: 16, marginBottom: 16 }}>
        <article style={{ background: '#fff', border: '1px solid #E9ECE6', borderRadius: 16, padding: '18px 20px 12px', minHeight: 320 }}>
          <h2 style={{ fontSize: 15, color: '#253129' }}>Activité des ventes</h2>
          <p style={{ color: '#9A9E97', fontSize: 11, margin: '3px 0 8px' }}>Évolution sur les 7 derniers jours</p>
          <div style={{ height: 255 }}>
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

        <article style={{ background: '#fff', border: '1px solid #E9ECE6', borderRadius: 16, padding: 18, minHeight: 320 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div><h2 style={{ fontSize: 15, color: '#253129' }}>Commandes</h2><p style={{ color: '#9A9E97', fontSize: 11, marginTop: 3 }}>{total} au total</p></div>
            <button aria-label="Voir les commandes" onClick={() => window.location.href = '/commandes'} style={{ width: 34, height: 34, border: '1px solid #E7E9E3', borderRadius: 9, background: '#FAFAF8', color: '#697069', display: 'grid', placeItems: 'center' }}><ArrowUpRight size={15}/></button>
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

      <section style={{ background: '#fff', border: '1px solid #E9ECE6', borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ minHeight: 58, padding: '10px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #EFF0EC' }}>
          <h2 style={{ fontSize: 15, color: '#253129' }}>Dernières commandes</h2>
          <button onClick={() => window.location.href = '/commandes'} style={{ border: 0, background: 'transparent', color: '#1D8A67', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>Voir tout <ChevronRight size={14}/></button>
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