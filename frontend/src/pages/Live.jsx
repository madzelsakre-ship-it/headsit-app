import { useEffect, useMemo, useState } from 'react'
import { History, Package, Plus, Radio, RefreshCw, ShoppingBag, Square } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'
import {
  closeLiveSession,
  getOpenLiveSession,
  listLiveSessions,
  listShopProducts,
  openLiveSession,
} from '../services/supabaseData'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'

const fmt = (value) => Number(value || 0).toLocaleString('fr-FR') + ' F'

export default function Live() {
  const { boutique } = useAuth()
  const [live, setLive] = useState(null)
  const [history, setHistory] = useState([])
  const [products, setProducts] = useState([])
  const [orders, setOrders] = useState([])
  const [view, setView] = useState('live')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [ending, setEnding] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [productId, setProductId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [now, setNow] = useState(Date.now())

  const loadOrders = async (session) => {
    if (!session || !boutique?.id) {
      setOrders([])
      return
    }
    const { data, error: orderError } = await supabase
      .from('orders')
      .select('id,customer_name,customer_phone,status,total,created_at,order_items(quantity,unit_price,products(name))')
      .eq('shop_id', boutique.id)
      .eq('live_session_id', session.id)
      .order('created_at', { ascending: false })
    if (orderError) throw orderError
    setOrders(data || [])
  }

  const load = async () => {
    if (!boutique?.id) {
      setLive(null)
      setHistory([])
      setProducts([])
      setOrders([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const [openSession, sessions, catalog] = await Promise.all([
        getOpenLiveSession(boutique.id),
        listLiveSessions(boutique.id),
        listShopProducts(boutique.id),
      ])
      setLive(openSession)
      setHistory(sessions.filter((session) => session.status === 'FERME'))
      setProducts(catalog)
      if (openSession) await loadOrders(openSession)
      else setOrders([])
    } catch (loadError) {
      setError(loadError.message || 'Impossible de charger le suivi Live.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [boutique?.id])
  useEffect(() => {
    if (!live) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [live?.id])

  const elapsed = live ? Math.max(0, Math.floor((now - new Date(live.opened_at).getTime()) / 1000)) : 0
  const duration = `${String(Math.floor(elapsed / 3600)).padStart(2, '0')}:${String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`
  const totalSales = useMemo(() => orders.reduce((sum, order) => sum + Number(order.total || 0), 0), [orders])
  const activeProduct = products.find((product) => product.id === productId)

  const startLive = async () => {
    setSaving(true)
    setError('')
    try {
      const session = await openLiveSession(boutique.id, 'Live TikTok', null)
      setLive(session)
      setOrders([])
      setFeedback('Session Live ouverte. Les commandes peuvent être saisies depuis Headsit.')
    } catch (startError) {
      setError(startError.message || 'Impossible de démarrer le Live.')
    } finally {
      setSaving(false)
    }
  }

  const addOrder = async (event) => {
    event.preventDefault()
    if (!live || !boutique?.id) return
    if (!customerName.trim()) {
      setError('Saisis le nom du client.')
      return
    }
    if (!activeProduct || Number(quantity) < 1 || !Number.isInteger(Number(quantity))) {
      setError('Choisis un produit et une quantité valide.')
      return
    }
    if (Number(quantity) > Number(activeProduct.stock_total)) {
      setError(`Stock insuffisant. Disponible : ${activeProduct.stock_total}.`)
      return
    }

    setSaving(true)
    setError('')
    try {
      const { error: createError } = await supabase.rpc('create_live_order', {
        p_business_id: boutique.id,
        p_live_session_id: live.id,
        p_customer_name: customerName.trim(),
        p_customer_phone: customerPhone.trim() || null,
        p_delivery_address: null,
        p_zone_id: null,
        p_lines: [{ product_id: activeProduct.id, quantity: Number(quantity) }],
        p_request_key: crypto.randomUUID(),
      })
      if (createError) throw createError
      setCustomerName('')
      setCustomerPhone('')
      setQuantity(1)
      setFeedback('Commande Live enregistrée et stock mis à jour.')
      await Promise.all([loadOrders(live), listShopProducts(boutique.id).then(setProducts)])
    } catch (createError) {
      setError(createError.message || 'Impossible d’enregistrer la commande Live.')
    } finally {
      setSaving(false)
    }
  }

  const finishLive = async () => {
    if (!live) return
    setEnding(true)
    setError('')
    try {
      const result = await closeLiveSession(live.id, { source: 'tiktok_manuel' })
      setLive(null)
      setOrders([])
      setFeedback(`Live terminé · ${result.total_orders || 0} commandes · ${fmt(result.total_sales)} de ventes.`)
      await load()
    } catch (closeError) {
      setError(closeError.message || 'Impossible de terminer le Live.')
    } finally {
      setEnding(false)
    }
  }

  return (
    <main className="headsit-page headsit-live-page" style={{ padding: '28px 32px' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>Mode Live</h1>
          <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 3 }}>Suivi d’une session et saisie des commandes en direct</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={() => setView('live')} variant={view === 'live' ? 'primary' : 'default'}>Live</Button>
          <Button onClick={() => setView('history')} variant={view === 'history' ? 'primary' : 'default'}>Historique</Button>
          <Button onClick={load} aria-label="Actualiser le suivi"><RefreshCw size={14} /> Actualiser</Button>
        </div>
      </header>

      {error && <div role="alert" style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 9, background: '#FFF0EE', color: '#A8443C', fontSize: 12 }}>{error}</div>}
      {feedback && <div role="status" style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 9, background: '#EAF6F0', color: '#167B5B', fontSize: 12 }}>{feedback}</div>}

      {loading ? <div className="headsit-skeleton" style={{ height: 240 }} /> : view === 'history' ? (
        <section style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, overflowX: 'auto' }}>
          <h2 style={{ padding: '15px 18px', fontSize: 15, borderBottom: '1px solid var(--border)' }}>Historique des lives</h2>
          <table style={{ width: '100%', minWidth: 560, borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr style={{ background: 'var(--bg)' }}>{['Session', 'Ouverture', 'Durée', 'Commandes', 'Ventes'].map((label) => <th key={label} style={{ textAlign: 'left', padding: '10px 14px', color: 'var(--muted)' }}>{label}</th>)}</tr></thead>
            <tbody>
              {history.map((session) => {
                const minutes = session.closed_at ? Math.max(0, Math.round((new Date(session.closed_at) - new Date(session.opened_at)) / 60000)) : 0
                return <tr key={session.id} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ padding: '12px 14px' }}><Badge label={session.title || 'Live TikTok'} color="blue" /></td>
                  <td style={{ padding: '12px 14px' }}>{new Date(session.opened_at).toLocaleString('fr-FR')}</td>
                  <td style={{ padding: '12px 14px' }}>{minutes} min</td>
                  <td style={{ padding: '12px 14px', fontWeight: 700 }}>{session.total_orders || 0}</td>
                  <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--accent-dark)' }}>{fmt(session.total_sales)}</td>
                </tr>
              })}
              {!history.length && <tr><td colSpan={5} style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>Aucun Live terminé.</td></tr>}
            </tbody>
          </table>
        </section>
      ) : !live ? (
        <section style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 18, padding: '34px 24px', textAlign: 'center' }}>
          <span style={{ width: 58, height: 58, display: 'inline-grid', placeItems: 'center', borderRadius: 18, background: 'var(--accent-light)', color: 'var(--accent-dark)', marginBottom: 14 }}><Radio size={26} /></span>
          <h2 style={{ fontSize: 18, marginBottom: 8 }}>Ouvrir une session Live</h2>
          <p style={{ maxWidth: 520, margin: '0 auto 18px', color: 'var(--muted)', fontSize: 13, lineHeight: 1.6 }}>
            La connexion automatique aux commentaires TikTok n’est pas configurée. Tu peux ouvrir une session et enregistrer les commandes manuellement ; le stock et le bilan seront mis à jour dans Headsit.
          </p>
          <Button variant="primary" onClick={startLive} disabled={saving}><Radio size={15} /> {saving ? 'Ouverture…' : 'Démarrer le suivi Live'}</Button>
        </section>
      ) : (
        <>
          <section style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '12px 16px', marginBottom: 14, background: '#EAF6F0', border: '1px solid #C9E9D7', borderRadius: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span style={{ width: 9, height: 9, borderRadius: '50%', background: '#16805D' }} /><strong style={{ color: '#176B50', fontSize: 13 }}>Session Live ouverte</strong><span style={{ color: '#557064', fontFamily: 'monospace', fontSize: 13 }}>{duration}</span></div>
            <Button variant="danger" onClick={finishLive} disabled={ending}><Square size={14} /> {ending ? 'Clôture…' : 'Terminer le Live'}</Button>
          </section>

          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginBottom: 14 }}>
            {[
              { label: 'Commandes', value: orders.length, icon: ShoppingBag },
              { label: 'Ventes', value: fmt(totalSales), icon: Package },
              { label: 'Produits au catalogue', value: products.length, icon: Radio },
            ].map(({ label, value, icon: Icon }) => <article key={label} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><div><div style={{ color: 'var(--muted)', fontSize: 11 }}>{label}</div><strong style={{ display: 'block', marginTop: 3, fontSize: 20 }}>{value}</strong></div><Icon size={19} color="var(--accent-dark)" /></article>)}
          </section>

          <section style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, .85fr) minmax(0, 1.5fr)', gap: 14, alignItems: 'start' }}>
            <form onSubmit={addOrder} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: 18 }}>
              <h2 style={{ fontSize: 15, marginBottom: 5 }}>Ajouter une commande</h2>
              <p style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 15 }}>La commande est vérifiée par Supabase et le stock est déduit atomiquement.</p>
              <label>Nom du client<input required value={customerName} onChange={(event) => setCustomerName(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 5 }} /></label>
              <label style={{ marginTop: 12 }}>Téléphone (facultatif)<input type="tel" value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 5 }} /></label>
              <label style={{ marginTop: 12 }}>Produit<select required value={productId} onChange={(event) => setProductId(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 5 }}><option value="">Choisir un produit</option>{products.map((product) => <option key={product.id} value={product.id} disabled={Number(product.stock_total) <= 0}>{product.nom} · {product.stock_total} en stock</option>)}</select></label>
              <label style={{ marginTop: 12 }}>Quantité<input type="number" min="1" step="1" max={activeProduct?.stock_total || undefined} value={quantity} onChange={(event) => setQuantity(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 5 }} /></label>
              {activeProduct && <div style={{ marginTop: 12, padding: 10, borderRadius: 9, background: 'var(--bg)', fontSize: 12, display: 'flex', justifyContent: 'space-between' }}><span>{fmt(Number(activeProduct.prix) * Number(quantity || 0))}</span><span style={{ color: 'var(--muted)' }}>Stock : {activeProduct.stock_total}</span></div>}
              <Button type="submit" variant="primary" disabled={saving || !products.length} style={{ width: '100%', justifyContent: 'center', marginTop: 14 }}><Plus size={14} /> {saving ? 'Enregistrement…' : 'Enregistrer la commande'}</Button>
              {!products.length && <p style={{ marginTop: 10, color: 'var(--muted)', fontSize: 11 }}>Ajoute d’abord un produit avec du stock.</p>}
            </form>

            <section style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, overflow: 'hidden' }}>
              <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><h2 style={{ fontSize: 15 }}>Commandes de cette session</h2><Badge label={`${orders.length}`} color="blue" /></div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', minWidth: 520, borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead><tr style={{ background: 'var(--bg)' }}>{['Client', 'Articles', 'Montant', 'Statut'].map((label) => <th key={label} style={{ textAlign: 'left', padding: '10px 12px', color: 'var(--muted)' }}>{label}</th>)}</tr></thead>
                  <tbody>{orders.map((order) => <tr key={order.id} style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '11px 12px', fontWeight: 600 }}>{order.customer_name}<span style={{ display: 'block', color: 'var(--muted)', fontSize: 10 }}>{order.customer_phone || new Date(order.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span></td>
                    <td style={{ padding: '11px 12px', color: 'var(--muted)' }}>{(order.order_items || []).map((line) => `${line.products?.name || 'Produit'} × ${line.quantity}`).join(', ')}</td>
                    <td style={{ padding: '11px 12px', fontWeight: 700, color: 'var(--accent-dark)' }}>{fmt(order.total)}</td>
                    <td style={{ padding: '11px 12px' }}><Badge label={String(order.status).replaceAll('_', ' ')} color={order.status === 'ANNULEE' ? 'coral' : order.status === 'LIVREE' ? 'green' : 'blue'} /></td>
                  </tr>)}
                    {!orders.length && <tr><td colSpan={4} style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>Aucune commande enregistrée pour ce Live.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </section>
        </>
      )}
    </main>
  )
}