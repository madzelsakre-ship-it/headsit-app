import crypto from 'crypto'
import bcrypt from 'bcryptjs'

const state = {
  users: [],
  boutiques: [],
  products: [],
  commands: [],
  stockMovements: [],
  lives: [],
}

const seeded = []

const nowIso = () => new Date().toISOString()

const ensureSeed = () => {
  if (seeded.length) return
  seeded.push(true)

  const boutiqueId = crypto.randomUUID()
  const userId = crypto.randomUUID()
  const products = [
    { id: crypto.randomUUID(), boutique_id: boutiqueId, nom: 'Robe bogolan', code_live: 'B12', prix: 12500, stock_total: 12, stock_alerte: 5, categorie: 'Vêtements', actif: true },
    { id: crypto.randomUUID(), boutique_id: boutiqueId, nom: 'Sac en cuir', code_live: 'B13', prix: 18000, stock_total: 8, stock_alerte: 3, categorie: 'Accessoires', actif: true },
    { id: crypto.randomUUID(), boutique_id: boutiqueId, nom: 'Chemise africaine', code_live: 'B14', prix: 10500, stock_total: 4, stock_alerte: 3, categorie: 'Vêtements', actif: true },
  ]

  state.users.push({ id: userId, nom: 'Amina Koné', email: 'amina@test.com', mot_de_passe: '$2a$12$BB2d4EiUx0ZqpyhMO7Vxr.e7LRbMqZmjIn1IMYV.iFH0etp6/pXoi' })
  state.boutiques.push({ id: boutiqueId, user_id: userId, nom: 'Boutique Amina', devise: 'XOF' })
  state.products.push(...products)

  state.commands.push({
    id: crypto.randomUUID(),
    boutique_id: boutiqueId,
    client_nom: 'Sophie',
    client_tel: '+225 07 00 00 00',
    statut: 'en_attente',
    total: 12500,
    mode_paiement: 'cash',
    live_id: null,
    date: nowIso(),
    zone: 'Cocody',
    adresse: 'Avenue de la Paix, Cocody',
    livreur: 'Kouassi',
    lignes: [{ produit: 'Robe bogolan', quantite: 1, prix: 12500 }],
  })

  state.commands.push({
    id: crypto.randomUUID(),
    boutique_id: boutiqueId,
    client_nom: 'Marc',
    client_tel: '+225 07 11 11 11',
    statut: 'en_cours_livraison',
    total: 18000,
    mode_paiement: 'momo',
    live_id: null,
    date: nowIso(),
    zone: 'Yopougon',
    adresse: 'Rue des Jardins, Yopougon',
    livreur: 'Boni',
    lignes: [{ produit: 'Sac en cuir', quantite: 1, prix: 18000 }],
  })

  state.lives.push({ id: crypto.randomUUID(), boutique_id: boutiqueId, plateforme: 'facebook', url_stream: null, debut: nowIso(), fin: null, total_ventes: 0 })
}

ensureSeed()

export const devStore = {
  state,
  ensureSeed,
  getBoutiqueByUserId(userId) {
    return state.boutiques.find((b) => b.user_id === userId) || null
  },
  async createUserBattle({ nom, email, mot_de_passe, nom_boutique }) {
    const existing = state.users.find((u) => u.email.toLowerCase() === email.toLowerCase())
    if (existing) return { conflict: true }

    const userId = crypto.randomUUID()
    const boutiqueId = crypto.randomUUID()
    const hash = await bcrypt.hash(mot_de_passe, 12)
    const user = { id: userId, nom, email: email.toLowerCase(), mot_de_passe: hash }
    const boutique = { id: boutiqueId, user_id: userId, nom: nom_boutique, devise: 'XOF' }
    const starterProducts = [
      { id: crypto.randomUUID(), boutique_id: boutiqueId, nom: 'Robe bogolan', code_live: 'B12', prix: 12500, stock_total: 12, stock_alerte: 5, categorie: 'Vêtements', actif: true },
      { id: crypto.randomUUID(), boutique_id: boutiqueId, nom: 'Sac en cuir', code_live: 'B13', prix: 18000, stock_total: 8, stock_alerte: 3, categorie: 'Accessoires', actif: true },
      { id: crypto.randomUUID(), boutique_id: boutiqueId, nom: 'Chemise africaine', code_live: 'B14', prix: 10500, stock_total: 4, stock_alerte: 3, categorie: 'Vêtements', actif: true },
    ]

    state.users.push(user)
    state.boutiques.push(boutique)
    state.products.push(...starterProducts)
    return { user, boutique }
  },
  findUserByEmail(email) {
    return state.users.find((u) => u.email.toLowerCase() === email.toLowerCase()) || null
  },
  listProducts(boutiqueId) {
    return state.products.filter((p) => p.boutique_id === boutiqueId && p.actif !== false)
  },
  createProduct(boutiqueId, payload) {
    const products = state.products.filter((p) => p.boutique_id === boutiqueId)
    const maxCode = products.reduce((max, product) => {
      const match = String(product.code_live || '').match(/[0-9]+$/)
      return match ? Math.max(max, Number(match[0])) : max
    }, 11)
    const nextCode = `B${String(maxCode + 1).padStart(2, '0')}`
    const codeLive = String(payload.code_live || nextCode).toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (products.some((product) => product.code_live === codeLive)) {
      const error = new Error('Ce code produit est déjà utilisé')
      error.status = 409
      throw error
    }
    const product = {
      id: crypto.randomUUID(),
      boutique_id: boutiqueId,
      nom: payload.nom,
      code_live: codeLive,
      prix: Number(payload.prix || 0),
      stock_total: Number(payload.stock_total || 0),
      stock_alerte: Number(payload.stock_alerte || 5),
      categorie: payload.categorie || '',
      photos: payload.photo ? [payload.photo] : [],
      actif: true,
      created_at: nowIso(),
    }
    state.products.push(product)
    if (product.stock_total > 0) {
      state.stockMovements.unshift({
        id: crypto.randomUUID(),
        boutique_id: boutiqueId,
        produit_id: product.id,
        produit: product.nom,
        code_live: product.code_live,
        type: 'entree',
        quantite: product.stock_total,
        stock_apres: product.stock_total,
        note: 'Stock initial',
        date: nowIso(),
      })
    }
    return product
  },
  updateProduct(boutiqueId, id, payload) {
    const productIndex = state.products.findIndex((p) => p.id === id && p.boutique_id === boutiqueId)
    if (productIndex === -1) return null
    if (payload.stock_total !== undefined) {
      const nextStock = Number(payload.stock_total)
      if (!Number.isInteger(nextStock) || nextStock < 0) {
        const error = new Error('Le stock doit être un nombre entier positif ou nul')
        error.status = 400
        throw error
      }
      const delta = nextStock - Number(state.products[productIndex].stock_total)
      if (delta !== 0) this.adjustStock(boutiqueId, id, { delta, note: 'Ajustement depuis la fiche produit' })
    }
    state.products[productIndex] = {
      ...state.products[productIndex],
      ...payload,
      ...(payload.stock_total !== undefined ? { stock_total: Number(payload.stock_total) } : {}),
      boutique_id: boutiqueId,
    }
    return state.products[productIndex]
  },
  deleteProduct(boutiqueId, id) {
    const product = state.products.find((p) => p.id === id && p.boutique_id === boutiqueId)
    if (!product) return false
    product.actif = false
    return true
  },
  adjustStock(boutiqueId, productId, { delta, note = '', threshold }) {
    const product = state.products.find((p) => p.id === productId && p.boutique_id === boutiqueId && p.actif !== false)
    if (!product) return null
    if (!Number.isInteger(delta) || !Number.isInteger(product.stock_total + delta) || product.stock_total + delta < 0) {
      const error = new Error('Le mouvement demandé dépasse le stock disponible')
      error.status = 409
      throw error
    }
    if (threshold !== undefined && (!Number.isInteger(threshold) || threshold < 0)) {
      const error = new Error('Le seuil doit être un nombre entier positif ou nul')
      error.status = 400
      throw error
    }
    if (delta === 0 && threshold === undefined) {
      const error = new Error('Indiquez une entrée, une sortie ou un nouveau seuil')
      error.status = 400
      throw error
    }
    product.stock_total += delta
    if (threshold !== undefined) product.stock_alerte = threshold
    product.updated_at = nowIso()
    const movement = {
      id: crypto.randomUUID(),
      boutique_id: boutiqueId,
      produit_id: productId,
      produit: product.nom,
      code_live: product.code_live,
      type: delta > 0 ? 'entree' : delta < 0 ? 'sortie' : 'seuil',
      quantite: delta,
      stock_apres: product.stock_total,
      note,
      date: nowIso(),
    }
    if (delta !== 0) state.stockMovements.unshift(movement)
    return { product, movement: delta !== 0 ? movement : null }
  },
  listStockMovements(boutiqueId, productId) {
    return state.stockMovements
      .filter((movement) => movement.boutique_id === boutiqueId && (!productId || movement.produit_id === productId))
      .slice(0, 100)
  },
  listCommands(boutiqueId, statut = '') {
    return state.commands
      .filter((c) => c.boutique_id === boutiqueId && (!statut || c.statut === statut))
      .sort((a, b) => new Date(b.date) - new Date(a.date))
  },
  createCommand(boutiqueId, payload) {
    if (payload.request_key) {
      const existing = state.commands.find((command) => command.boutique_id === boutiqueId && command.request_key === payload.request_key)
      if (existing) return existing
    }
    const lignes = (payload.lignes || []).map((line) => {
      const product = state.products.find((p) => (
        (p.id === line.produit_id || p.nom === line.produit) && p.boutique_id === boutiqueId && p.actif !== false
      ))
      const quantity = Number(line.quantite)
      if (!product || !Number.isInteger(quantity) || quantity < 1) {
        const error = new Error('Produit ou quantité invalide')
        error.status = 400
        throw error
      }
      if (!payload.stock_deja_decompte && product.stock_total < quantity) {
        const error = new Error(`Stock insuffisant pour ${product.nom} (disponible : ${product.stock_total})`)
        error.status = 409
        throw error
      }
      return { product, quantity, price: Number(product.prix) }
    })
    if (!payload.stock_deja_decompte) {
      const requestedByProduct = new Map()
      for (const line of lignes) {
        requestedByProduct.set(line.product.id, (requestedByProduct.get(line.product.id) || 0) + line.quantity)
      }
      for (const [productId, requested] of requestedByProduct) {
        const product = state.products.find((item) => item.id === productId)
        if (product.stock_total < requested) {
          const error = new Error(`Stock insuffisant pour ${product.nom} (disponible : ${product.stock_total})`)
          error.status = 409
          throw error
        }
      }
      for (const line of lignes) {
        line.product.stock_total -= line.quantity
        state.stockMovements.unshift({
          id: crypto.randomUUID(),
          boutique_id: boutiqueId,
          request_key: payload.request_key || crypto.randomUUID(),
          produit_id: line.product.id,
          produit: line.product.nom,
          code_live: line.product.code_live,
          type: 'vente',
          quantite: -line.quantity,
          stock_apres: line.product.stock_total,
          note: `Commande de ${payload.client_nom || 'Client'}`,
          date: nowIso(),
        })
      }
    }
    const command = {
      id: crypto.randomUUID(),
      boutique_id: boutiqueId,
      client_nom: payload.client_nom || 'Client',
      client_tel: payload.client_tel || '',
      statut: payload.statut || 'en_attente',
      total: lignes.reduce((sum, line) => sum + line.price * line.quantity, 0),
      mode_paiement: payload.mode_paiement || 'cash',
      live_id: payload.live_id || null,
      date: nowIso(),
      zone: payload.zone || 'À définir',
      adresse: payload.adresse || 'À définir',
      livreur: payload.livreur || 'À assigner',
      lignes: lignes.map((line) => ({
        produit_id: line.product.id,
        produit: line.product.nom,
        quantite: line.quantity,
        prix: line.price,
      })),
      stock_decompte: true,
    }
    state.commands.unshift(command)
    return command
  },
  updateCommandStatus(boutiqueId, id, statut) {
    const order = state.commands.find((c) => c.id === id && c.boutique_id === boutiqueId)
    if (!order) return null
    const transitions = {
      en_attente: ['confirmee', 'payee', 'annulee'],
      en_attente_dm: ['confirmee', 'payee', 'annulee'],
      confirmee: ['en_cours_livraison', 'livree', 'annulee'],
      payee: ['livree', 'annulee'],
      en_cours_livraison: ['livree', 'annulee'],
      livree: [],
      annulee: [],
    }
    if (!transitions[order.statut]?.includes(statut)) {
      const error = new Error(`Transition impossible : ${order.statut} → ${statut}`)
      error.status = 409
      throw error
    }
    if (statut === 'annulee' && order.stock_decompte) {
      for (const line of order.lignes || []) {
        const product = state.products.find((p) => p.id === line.produit_id && p.boutique_id === boutiqueId)
        if (!product) continue
        product.stock_total += Number(line.quantite)
        state.stockMovements.unshift({
          id: crypto.randomUUID(),
          boutique_id: boutiqueId,
          produit_id: product.id,
          produit: product.nom,
          code_live: product.code_live,
          type: 'retour',
          quantite: Number(line.quantite),
          stock_apres: product.stock_total,
          note: `Annulation de la commande ${String(order.id).slice(-4).toUpperCase()}`,
          date: nowIso(),
        })
      }
      order.stock_decompte = false
    }
    order.statut = statut
    return order
  },
  runDemoSimulation(boutiqueId) {
    const boutique = state.boutiques.find((item) => item.id === boutiqueId)
    if (!boutique) return null
    const previousRun = state.commands.find((command) => command.request_key === 'demo-amina-fatou-order-v1')
    if (previousRun) {
      const previousRobe = state.products.find((product) => product.id === previousRun.lignes[0]?.produit_id)
      const previousSac = state.products.find((product) => product.id === previousRun.lignes[1]?.produit_id)
      if (previousRobe && previousSac) {
        return {
          persona: { nom: 'Amina Koné', boutique: boutique.nom, activité: 'Vendeuse de mode à Abidjan' },
          actions: [
            { titre: 'Réassort reçu', detail: 'Réassort fictif déjà enregistré', type: 'entree' },
            { titre: 'Commande de Fatou', detail: `2 robes + 1 sac · ${Number(previousRun.total).toLocaleString('fr-FR')} F`, type: 'vente' },
            { titre: 'Commande livrée', detail: 'En attente → Confirmée → En livraison → Livrée', type: 'livree' },
          ],
          commande: previousRun,
          stock: [
            { produit: previousRobe.nom, code_live: previousRobe.code_live, quantite: previousRobe.stock_total },
            { produit: previousSac.nom, code_live: previousSac.code_live, quantite: previousSac.stock_total },
          ],
          movements: this.listStockMovements(boutiqueId).slice(0, 4),
          total_ventes: previousRun.total,
        }
      }
    }
    const robe = state.products.find((product) => product.boutique_id === boutiqueId && product.code_live === 'B12')
    const sac = state.products.find((product) => product.boutique_id === boutiqueId && product.code_live === 'B13')
    if (!robe || !sac) return null

    const openingStock = robe.stock_total
    this.adjustStock(boutiqueId, robe.id, { delta: 6, note: 'Réassort fournisseur — simulation Amina' })
    const order = this.createCommand(boutiqueId, {
      request_key: 'demo-amina-fatou-order-v1',
      client_nom: 'Fatou Traoré',
      client_tel: '+225 07 12 34 56',
      zone: 'Cocody',
      adresse: 'Angré 8e tranche, Cocody',
      mode_paiement: 'cash',
      lignes: [
        { produit_id: robe.id, quantite: 2 },
        { produit_id: sac.id, quantite: 1 },
      ],
    })
    this.updateCommandStatus(boutiqueId, order.id, 'confirmee')
    this.updateCommandStatus(boutiqueId, order.id, 'en_cours_livraison')
    this.updateCommandStatus(boutiqueId, order.id, 'livree')

    return {
      persona: { nom: 'Amina Koné', boutique: boutique.nom, activité: 'Vendeuse de mode à Abidjan' },
      actions: [
        { titre: 'Réassort reçu', detail: `+6 ${robe.nom} · ${openingStock} → ${robe.stock_total}`, type: 'entree' },
        { titre: 'Commande de Fatou', detail: `2 robes + 1 sac · ${Number(order.total).toLocaleString('fr-FR')} F`, type: 'vente' },
        { titre: 'Commande livrée', detail: 'En attente → Confirmée → En livraison → Livrée', type: 'livree' },
      ],
      commande: order,
      stock: [
        { produit: robe.nom, code_live: robe.code_live, quantite: robe.stock_total },
        { produit: sac.nom, code_live: sac.code_live, quantite: sac.stock_total },
      ],
      movements: this.listStockMovements(boutiqueId).slice(0, 4),
      total_ventes: order.total,
    }
  },
  getDashboard(boutiqueId) {
    const today = new Date()
    const todayKey = today.toISOString().slice(0, 10)
    const commandes = state.commands.filter((c) => c.boutique_id === boutiqueId)
    const ventesJour = commandes.filter((c) => c.statut !== 'annulee' && new Date(c.date).toISOString().slice(0, 10) === todayKey).reduce((s, c) => s + Number(c.total || 0), 0)
    const ventesHier = commandes.filter((c) => c.statut !== 'annulee' && new Date(c.date).toISOString().slice(0, 10) !== todayKey).reduce((s, c) => s + Number(c.total || 0), 0)
    const commandesParStatut = ['en_attente', 'en_attente_dm', 'confirmee', 'payee', 'en_cours_livraison', 'livree', 'annulee'].map((statut) => ({ statut, count: commandes.filter((c) => c.statut === statut).length }))
    const alertesStock = state.products.filter((p) => p.boutique_id === boutiqueId && p.actif !== false && Number(p.stock_total) <= Number(p.stock_alerte)).length
    const evolution = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today)
      d.setDate(d.getDate() - (6 - i))
      const day = d.toISOString().slice(0, 10)
      return { jour: day, total: commandes.filter((c) => c.statut !== 'annulee' && new Date(c.date).toISOString().slice(0, 10) === day).reduce((s, c) => s + Number(c.total || 0), 0) }
    })
    return { ventes_jour: ventesJour, ventes_hier: ventesHier, commandes: commandesParStatut, alertes_stock: alertesStock, evolution_7j: evolution }
  },
  reserveStock(boutiqueId, productId, quantity) {
    const product = state.products.find((p) => p.id === productId && p.boutique_id === boutiqueId && p.actif !== false)
    if (!product) return { ok: false, reason: 'not_found' }
    const requested = Math.max(1, Number(quantity || 1))
    if (Number(product.stock_total) < requested) return { ok: false, reason: 'out_of_stock', stock: Number(product.stock_total) }
    product.stock_total = Number(product.stock_total) - requested
    state.stockMovements.unshift({
      id: crypto.randomUUID(),
      boutique_id: boutiqueId,
      produit_id: productId,
      produit: product.nom,
      code_live: product.code_live,
      type: 'vente',
      quantite: -requested,
      stock_apres: product.stock_total,
      note: 'Réservation Live',
      date: nowIso(),
    })
    return { ok: true, product, stock: Number(product.stock_total) }
  },
  getActiveLive(boutiqueId) {
    return state.lives.find((live) => live.boutique_id === boutiqueId && !live.fin) || null
  },
  startLive(boutiqueId, plateforme, url_stream) {
    const existing = state.lives.find((live) => live.boutique_id === boutiqueId && !live.fin)
    if (existing) {
      existing.fin = nowIso()
    }
    const live = { id: crypto.randomUUID(), boutique_id: boutiqueId, plateforme, url_stream: url_stream || null, debut: nowIso(), fin: null, total_ventes: 0 }
    state.lives.unshift(live)
    return live
  },
  endLive(boutiqueId, id) {
    const live = state.lives.find((item) => item.id === id && item.boutique_id === boutiqueId)
    if (!live) return null
    live.fin = nowIso()
    const total = state.commands.filter((c) => c.live_id === id && c.statut !== 'annulee').reduce((s, c) => s + Number(c.total || 0), 0)
    live.total_ventes = total
    return { live, stats: { nb_commandes: state.commands.filter((c) => c.live_id === id && c.statut !== 'annulee').length, total_ventes: total, nb_clients: new Set(state.commands.filter((c) => c.live_id === id).map((c) => c.client_tel)).size } }
  },
  getHistorique(boutiqueId) {
    return state.lives.filter((live) => live.boutique_id === boutiqueId && live.fin).map((live) => ({ ...live, nb_commandes: state.commands.filter((c) => c.live_id === live.id).length }))
  },
}
