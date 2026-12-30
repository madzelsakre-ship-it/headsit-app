import { useEffect, useMemo, useState } from 'react'
import { Minus, Plus, ShoppingCart, X } from 'lucide-react'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../services/supabase'
import { getOpenLiveSession, initiateMobileMoneyPayment, queueHeadsitNotification, sendHeadsitNotification } from '../services/supabaseData'

const fmt = (n) => Number(n || 0).toLocaleString('fr-FR') + ' F'
const statusColor = { en_attente:'amber', en_attente_dm:'amber', confirmee:'blue', payee:'blue', en_cours_livraison:'blue', livree:'green', annulee:'coral' }
const statusLabel = { en_attente:'En attente', en_attente_dm:'À confirmer', confirmee:'Confirmée', payee:'Payée', en_cours_livraison:'En livraison', livree:'Livrée', annulee:'Annulée' }
const statusList = Object.keys(statusLabel)
const nextStatuses = {
  en_attente:['confirmee','payee','annulee'],
  en_attente_dm:['confirmee','payee','annulee'],
  confirmee:['en_cours_livraison','livree','annulee'],
  payee:['livree','annulee'],
  en_cours_livraison:['livree','annulee'],
  livree:[],
  annulee:[],
}

export default function Commandes() {
  const { boutique } = useAuth()
  const [commandes, setCommandes] = useState([])
  const [produits, setProduits] = useState([])
  const [filtre, setFiltre] = useState('')
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState(false)
  const [saving, setSaving] = useState(false)
  const [client, setClient] = useState({ nom:'', telephone:'', zone:'', adresse:'' })
  const [requestKey, setRequestKey] = useState('')
  const [produitId, setProduitId] = useState('')
  const [quantite, setQuantite] = useState(1)
  const [lignes, setLignes] = useState([])
  const [feedback, setFeedback] = useState('')
  const [paymentOrder, setPaymentOrder] = useState(null)
  const [paymentProvider, setPaymentProvider] = useState('WAVE')

  const load = async (status = filtre) => {
    setLoading(true)
    try {
      if (!boutique?.id) {
        setCommandes([])
        return
      }
      let query = supabase
        .from('orders')
        .select('*, order_items(*, products(name))')
        .eq('shop_id', boutique.id)
        .order('created_at', { ascending: false })
      if (status) {
        const statusMap = {
          en_attente: 'EN_ATTENTE',
          payee: 'PAYEE',
          livree: 'LIVREE',
          annulee: 'ANNULEE',
        }
        if (statusMap[status]) query = query.eq('status', statusMap[status])
      }
      const { data, error } = await query
      if (error) throw error
      setCommandes((data || []).map((order) => ({
        ...order,
        id: order.id,
        date: order.created_at,
        client_nom: order.customer_name,
        client_tel: order.customer_phone,
        adresse: order.delivery_address,
        zone: '',
        statut: String(order.status).toLowerCase(),
        lignes: (order.order_items || []).map((line) => ({
          produit: line.products?.name,
          quantite: line.quantity,
          prix_unitaire: line.unit_price,
        })),
      })))
    } catch {
      setFeedback('Impossible de charger les commandes.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!boutique?.id) return
    Promise.all([
      supabase.from('business_product_listings').select('product_id,sale_price,active,products(*)').eq('business_id', boutique.id).eq('active', true),
      supabase.from('business_stock').select('product_id,quantity,low_stock_threshold').eq('business_id', boutique.id),
      supabase.from('product_codes').select('product_id,code').eq('business_id', boutique.id),
    ]).then(([listingResult, stockResult, codeResult]) => {
      if (listingResult.error) throw listingResult.error
      const stocks = new Map((stockResult.data || []).map((row) => [row.product_id, row]))
      const codes = new Map((codeResult.data || []).map((row) => [row.product_id, row.code]))
      const active = (listingResult.data || [])
        .filter((row) => row.products)
        .map((row) => ({
          id: row.product_id,
          nom: row.products.name,
          prix: row.sale_price,
          stock_total: stocks.get(row.product_id)?.quantity || 0,
          stock_alerte: stocks.get(row.product_id)?.low_stock_threshold || 5,
          code_live: codes.get(row.product_id) || '',
        }))
      setProduits(active)
      if (active.length) setProduitId(active[0].id)
    }).catch((err) => setFeedback(err.message || 'Impossible de charger le catalogue.'))
    load('')
  }, [boutique?.id])

  const total = useMemo(() => lignes.reduce((sum, line) => sum + Number(line.prix_unitaire) * Number(line.quantite), 0), [lignes])

  const addLine = () => {
    const product = produits.find((item) => item.id === produitId)
    if (!product || Number(quantite) < 1 || !Number.isInteger(Number(quantite))) return
    const existingQuantity = lignes.filter((line) => line.produit_id === produitId).reduce((sum, line) => sum + Number(line.quantite), 0)
    if (existingQuantity + Number(quantite) > Number(product.stock_total)) {
      setFeedback(`Stock disponible pour ${product.nom} : ${product.stock_total}.`)
      return
    }
    setLignes((current) => {
      const found = current.find((line) => line.produit_id === produitId)
      if (found) return current.map((line) => line.produit_id === produitId ? {...line, quantite:line.quantite + Number(quantite)} : line)
      return [...current, { produit_id:product.id, produit:product.nom, prix_unitaire:Number(product.prix), quantite:Number(quantite) }]
    })
    setFeedback('')
  }

  const createOrder = async (event) => {
    event.preventDefault()
    if (!lignes.length) return setFeedback('Ajoutez au moins un article.')
    if (!boutique?.id) return setFeedback('Sélectionnez une boutique.')
    setSaving(true)
    try {
      const liveSession = await getOpenLiveSession(boutique.id)
      if (!liveSession) {
        setFeedback('Ouvrez une session Live TikTok avant de créer une commande.')
        return
      }
      const { error } = await supabase.rpc('create_live_order', {
        p_business_id: boutique.id,
        p_live_session_id: liveSession.id,
        p_customer_name: client.nom.trim(),
        p_customer_phone: client.telephone || null,
        p_delivery_address: client.adresse || null,
        p_zone_id: null,
        p_lines: lignes.map((line) => ({
          product_id: line.produit_id,
          quantity: Number(line.quantite),
        })),
        p_request_key: requestKey,
      })
      if (error) throw error
      setClient({nom:'',telephone:'',zone:'',adresse:''})
      setRequestKey('')
      setLignes([])
      setModal(false)
      setFeedback('Commande créée et stock mis à jour.')
      await load(filtre)
    } catch (err) {
      setFeedback(err.response?.data?.message || 'La commande n’a pas pu être créée.')
    } finally {
      setSaving(false)
    }
  }

  const changerStatut = async (order, statut) => {
    try {
      const statusMap = {
        en_attente: 'EN_ATTENTE',
        payee: 'PAYEE',
        livree: 'LIVREE',
        annulee: 'ANNULEE',
      }
      const { error } = await supabase.rpc('change_order_status', {
        p_order_id: order.id,
        p_new_status: statusMap[statut],
      })
      if (error) throw error
      if (navigator.vibrate) navigator.vibrate(20)
      setFeedback(`Commande ${String(order.id).slice(-4).toUpperCase()} : ${statusLabel[statut]}.`)
      await load(filtre)
    } catch (err) {
      setFeedback(err.response?.data?.message || 'Changement de statut impossible.')
    }
  }

  const initierPaiement = async (order) => {
    if (!boutique?.id) return
    setPaymentOrder(order)
  }

  const confirmerPaiement = async () => {
    if (!boutique?.id || !paymentOrder) return
    try {
      setFeedback('Initialisation du paiement…')
      const origin = window.location.origin
      const payment = await initiateMobileMoneyPayment({
        shopId: boutique.id,
        orderId: paymentOrder.id,
        provider: paymentProvider,
        idempotencyKey: crypto.randomUUID(),
        notifyUrl: `${origin}/functions/v1/payment-webhook`,
        returnUrl: `${origin}/commandes?paiement=success`,
        successUrl: `${origin}/commandes?paiement=success&cmd=${paymentOrder.id}`,
        errorUrl: `${origin}/commandes?paiement=echec`,
      })
      setPaymentOrder(null)
      if (payment?.checkout_url) window.location.assign(payment.checkout_url)
      else setFeedback('Lien de paiement indisponible.')
    } catch (err) {
      setFeedback(err.message || 'Initialisation du paiement impossible.')
    }
  }

  const notifierClient = async (order, channel) => {
    if (!boutique?.id || !order.client_tel) {
      setFeedback('Téléphone du client requis.')
      return
    }
    try {
      setFeedback('Envoi de la notification…')
      const notificationId = await queueHeadsitNotification({
        shopId: boutique.id,
        orderId: order.id,
        channel,
        recipientPhone: order.client_tel,
        templateKey: 'ORDER_CONFIRMATION',
        payload: { message: `Headsit: votre commande ${String(order.id).slice(-6).toUpperCase()} est enregistrée. Merci.` },
        requestKey: crypto.randomUUID(),
      })
      await sendHeadsitNotification(notificationId)
      setFeedback(`Notification ${channel === 'WHATSAPP' ? 'WhatsApp' : 'SMS'} envoyée.`)
    } catch (err) {
      setFeedback(err.message || 'Notification impossible.')
    }
  }

  const openNewOrder = () => {
    setClient({nom:'',telephone:'',zone:'',adresse:''})
    setRequestKey(crypto.randomUUID())
    setLignes([])
    setFeedback('')
    setModal(true)
  }

  return (
    <div className="headsit-page headsit-orders-page" style={{padding:'28px 32px'}}>
      <header style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:14,marginBottom:20}}>
        <div><h1 style={{fontSize:22,fontWeight:700}}>Commandes</h1><p style={{color:'var(--muted)',fontSize:12,marginTop:3}}>{commandes.length} commandes{filtre?' dans cette vue':''}</p></div>
        <Button variant="primary" onClick={openNewOrder}><Plus size={15}/> Nouvelle commande</Button>
      </header>
      {feedback&&<div role="status" style={{marginBottom:14,padding:'9px 12px',borderRadius:9,background:feedback.includes('impossible')||feedback.includes('disponible')||feedback.includes('insuffisant')?'#FFF0EE':'#EAF6F0',color:feedback.includes('impossible')||feedback.includes('disponible')||feedback.includes('insuffisant')?'#A8443C':'#167B5B',fontSize:12}}>{feedback}</div>}

      <div style={{display:'flex',gap:7,overflowX:'auto',paddingBottom:10,marginBottom:8}}>
        <button onClick={()=>{setFiltre('');load('')}} style={{whiteSpace:'nowrap',padding:'7px 13px',borderRadius:20,fontSize:11,border:'1px solid',background:filtre===''?'var(--accent-light)':'transparent',borderColor:filtre===''?'var(--accent)':'var(--border)',color:filtre===''?'var(--accent-dark)':'var(--muted)'}}>Toutes</button>
        {statusList.map((status)=><button key={status} onClick={()=>{setFiltre(status);load(status)}} style={{whiteSpace:'nowrap',padding:'7px 13px',borderRadius:20,fontSize:11,border:'1px solid',background:filtre===status?'var(--accent-light)':'transparent',borderColor:filtre===status?'var(--accent)':'var(--border)',color:filtre===status?'var(--accent-dark)':'var(--muted)'}}>{statusLabel[status]}</button>)}
      </div>

      <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:'var(--radius)',overflowX:'auto'}}>
        {loading?<p style={{padding:24,color:'var(--muted)'}}>Chargement…</p>:<table style={{width:'100%',minWidth:880,borderCollapse:'collapse',fontSize:12}}>
          <thead><tr style={{background:'var(--bg)'}}>{['Commande','Client','Zone','Articles','Total','Statut','Prochaine action'].map(label=><th key={label} style={{padding:'10px 14px',textAlign:'left',fontSize:10,color:'var(--muted)',fontWeight:600,borderBottom:'1px solid var(--border)'}}>{label}</th>)}</tr></thead>
          <tbody>{commandes.map((order)=><tr key={order.id} style={{borderBottom:'1px solid var(--border)'}}>
            <td style={{padding:'12px 14px',fontFamily:'monospace',color:'var(--muted)'}}>#{String(order.id).slice(-5).toUpperCase()}<span style={{display:'block',fontFamily:'inherit',fontSize:10,marginTop:4}}>{new Date(order.date).toLocaleDateString('fr-FR')}</span></td>
            <td style={{padding:'12px 14px',fontWeight:600}}>{order.client_nom||'—'}<span style={{display:'block',fontSize:10,color:'var(--muted)',fontWeight:400,marginTop:3}}>{order.client_tel}</span></td>
            <td style={{padding:'12px 14px'}}>{order.zone||'À définir'}<span style={{display:'block',fontSize:10,color:'var(--muted)',marginTop:3}}>{order.adresse}</span></td>
            <td style={{padding:'12px 14px',color:'var(--muted)'}}>{order.lignes?.filter(line=>line.produit).map((line,index)=><div key={index}>{line.produit} × {line.quantite}</div>)}</td>
            <td style={{padding:'12px 14px',fontWeight:700,color:'var(--accent-dark)'}}>{fmt(order.total)}</td>
            <td style={{padding:'12px 14px'}}><Badge label={statusLabel[order.statut]||order.statut} color={statusColor[order.statut]||'gray'}/></td>
            <td style={{padding:'12px 14px',display:'flex',gap:6,alignItems:'center'}}>
              {(nextStatuses[order.statut]||[]).length?<select aria-label={`Changer le statut de la commande ${String(order.id).slice(-5)}`} value="" onChange={(event)=>changerStatut(order,event.target.value)} style={{fontSize:10,padding:'6px 8px',borderRadius:7,border:'1px solid var(--border)',background:'var(--bg)',color:'var(--text)'}}><option value="">Choisir…</option>{nextStatuses[order.statut].map(next=><option key={next} value={next}>{statusLabel[next]}</option>)}</select>:<span style={{color:'var(--muted)',fontSize:10}}>Terminée</span>}
              {order.statut === 'en_attente' && <button type="button" onClick={()=>initierPaiement(order)} style={{fontSize:10,padding:'6px 8px',borderRadius:7,border:'1px solid var(--accent)',background:'var(--accent-light)',color:'var(--accent-dark)',cursor:'pointer'}}>Payer</button>}
              {order.client_tel && <button type="button" onClick={()=>notifierClient(order,'SMS')} style={{fontSize:10,padding:'6px 8px',borderRadius:7,border:'1px solid var(--border)',background:'var(--bg)',cursor:'pointer'}}>SMS</button>}
              {order.client_tel && <button type="button" onClick={()=>notifierClient(order,'WHATSAPP')} style={{fontSize:10,padding:'6px 8px',borderRadius:7,border:'1px solid var(--border)',background:'var(--bg)',cursor:'pointer'}}>WhatsApp</button>}
            </td>
          </tr>)}{commandes.length===0&&<tr><td colSpan={7} style={{padding:28,textAlign:'center',color:'var(--muted)'}}>Aucune commande dans cette vue</td></tr>}</tbody>
        </table>}
      </div>

      {paymentOrder && (
        <div role="dialog" aria-modal="true" aria-labelledby="payment-title" style={{ position:'fixed', inset:0, zIndex:1300, background:'rgba(12,20,15,.45)', display:'flex', alignItems:'center', justifyContent:'center', padding:14 }}>
          <div style={{ width:420, maxWidth:'100%', background:'var(--surface)', border:'1px solid var(--border)', borderRadius:16, padding:22, boxShadow:'0 20px 60px rgba(0,0,0,.18)' }}>
            <h2 id="payment-title" style={{ fontSize:18, marginBottom:6 }}>Payer cette commande</h2>
            <p style={{ color:'var(--muted)', fontSize:12, marginBottom:16 }}>
              #{String(paymentOrder.id).slice(-6).toUpperCase()} · {fmt(paymentOrder.total)}
            </p>
            <label>Fournisseur Mobile Money</label>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:8, marginTop:8, marginBottom:18 }}>
              {[['WAVE','Wave'],['ORANGE_MONEY','Orange'],['MTN','MTN']].map(([value,label]) => (
                <button key={value} type="button" onClick={() => setPaymentProvider(value)} style={{ minHeight:58, border:'1px solid', borderColor:paymentProvider===value?'var(--accent)':'var(--border)', borderRadius:10, background:paymentProvider===value?'var(--accent-light)':'var(--surface)', color:paymentProvider===value?'var(--accent-dark)':'var(--text)', fontSize:12, fontWeight:700 }}>
                  {label}
                </button>
              ))}
            </div>
            <div style={{ display:'flex', justifyContent:'flex-end', gap:8 }}>
              <Button onClick={() => setPaymentOrder(null)}>Annuler</Button>
              <Button variant="primary" onClick={confirmerPaiement}>Continuer le paiement</Button>
            </div>
          </div>
        </div>
      )}

      {modal&&<div style={{position:'fixed',inset:0,zIndex:1200,background:'rgba(12,20,15,.45)',display:'flex',alignItems:'center',justifyContent:'center',padding:14}}>
        <form onSubmit={createOrder} style={{width:560,maxWidth:'100%',maxHeight:'94vh',overflowY:'auto',background:'var(--surface)',borderRadius:16,padding:22,border:'1px solid var(--border)',boxShadow:'0 20px 60px rgba(0,0,0,.18)'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:4}}><h2 style={{fontSize:18}}>Nouvelle commande</h2><button type="button" onClick={()=>setModal(false)} aria-label="Fermer" style={{border:0,background:'transparent',color:'var(--muted)'}}><X size={19}/></button></div>
          <p style={{fontSize:11,color:'var(--muted)',marginBottom:17}}>Le stock est réservé au moment de la création.</p>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}}>
            <label>Nom du client<input required value={client.nom} onChange={e=>setClient({...client,nom:e.target.value})} placeholder="Fatou Traoré" style={{display:'block',width:'100%',marginTop:5}}/></label>
            <label>Téléphone<input value={client.telephone} onChange={e=>setClient({...client,telephone:e.target.value})} placeholder="+225…" style={{display:'block',width:'100%',marginTop:5}}/></label>
            <label>Quartier / zone<input value={client.zone} onChange={e=>setClient({...client,zone:e.target.value})} placeholder="Cocody" style={{display:'block',width:'100%',marginTop:5}}/></label>
            <label>Adresse<input value={client.adresse} onChange={e=>setClient({...client,adresse:e.target.value})} placeholder="Rue, repère…" style={{display:'block',width:'100%',marginTop:5}}/></label>
          </div>
          <div style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) 76px 40px',gap:8,alignItems:'end',marginTop:14}}>
            <label>Article<select value={produitId} onChange={e=>setProduitId(e.target.value)} style={{display:'block',width:'100%',marginTop:5}}>{produits.map(product=><option key={product.id} value={product.id}>{product.code_live} · {product.nom} ({product.stock_total} en stock)</option>)}</select></label>
            <label>Qté<input type="number" min="1" step="1" value={quantite} onChange={e=>setQuantite(Number(e.target.value))} style={{display:'block',width:'100%',marginTop:5}}/></label>
            <button type="button" onClick={addLine} aria-label="Ajouter cet article" style={{height:39,border:0,borderRadius:9,background:'var(--accent)',color:'#fff',display:'grid',placeItems:'center'}}><Plus size={17}/></button>
          </div>
          <div style={{marginTop:14,padding:12,borderRadius:10,background:'var(--bg)'}}>
            {lignes.length===0?<p style={{fontSize:11,color:'var(--muted)',textAlign:'center'}}>Ajoutez un article à la commande</p>:lignes.map(line=><div key={line.produit_id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'5px 0',fontSize:11}}><span>{line.produit} × {line.quantite}</span><span style={{display:'flex',alignItems:'center',gap:9}}><strong>{fmt(line.prix_unitaire*line.quantite)}</strong><button type="button" onClick={()=>setLignes(current=>current.filter(item=>item.produit_id!==line.produit_id))} aria-label={`Retirer ${line.produit}`} style={{border:0,background:'transparent',color:'var(--danger)'}}><Minus size={13}/></button></span></div>)}
            <div style={{borderTop:'1px solid var(--border)',marginTop:8,paddingTop:9,display:'flex',justifyContent:'space-between',fontWeight:700,fontSize:12}}>Total estimé <span>{fmt(total)}</span></div>
          </div>
          <div style={{display:'flex',justifyContent:'flex-end',gap:9,marginTop:18}}><Button onClick={()=>setModal(false)}>Annuler</Button><Button type="submit" variant="primary" disabled={saving||!lignes.length}><ShoppingCart size={14}/>{saving?'Enregistrement…':'Valider la commande'}</Button></div>
        </form>
      </div>}
    </div>
  )
}
