import pool from '../config/database.js'
import { devStore } from '../services/devStore.js'
import { randomUUID } from 'node:crypto'

export const listerCommandes = async (req, res) => {
  const { statut, page = 1, limit = 20 } = req.query
  if (req.user.demo) {
    const list = devStore.listCommands(req.user.boutique_id, statut || '')
    return res.json(list.slice((Number(page) - 1) * Number(limit), Number(page) * Number(limit)))
  }
  try {
    const r = await pool.query(`SELECT c.*, COALESCE(json_agg(json_build_object('produit',p.nom,'quantite',lc.quantite,'prix',lc.prix_unitaire)) FILTER (WHERE lc.id IS NOT NULL),'[]') AS lignes FROM commandes c LEFT JOIN lignes_commande lc ON lc.commande_id=c.id LEFT JOIN produits p ON p.id=lc.produit_id WHERE c.boutique_id=$1 AND ($2 = '' OR c.statut=$2) GROUP BY c.id ORDER BY c.date DESC LIMIT $3 OFFSET $4`, [req.user.boutique_id, statut || '', Number(limit), (Number(page) - 1) * Number(limit)])
    res.json(r.rows)
  } catch (err) {
    const list = devStore.listCommands(req.user.boutique_id, statut || '')
    return res.json(list)
  }
}

export const creerCommande = async (req, res) => {
  const { client_nom, client_tel, lignes, mode_paiement, live_id, zone, adresse_livraison, livreur } = req.body
  const requestKey = req.body.request_key || randomUUID()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestKey)) {
    return res.status(400).json({ message: 'Identifiant de requête invalide' })
  }
  if (!client_nom?.trim() || !Array.isArray(lignes) || !lignes.length) return res.status(400).json({ message: 'Nom du client et articles requis' })
  if (!lignes.every((line) => line.produit_id && Number.isInteger(Number(line.quantite)) && Number(line.quantite) > 0)) {
    return res.status(400).json({ message: 'Article ou quantité invalide' })
  }
  if (req.user.demo) {
    try {
      return res.status(201).json(devStore.createCommand(req.user.boutique_id, {
        client_nom: client_nom.trim(), client_tel, lignes, mode_paiement, live_id, zone,
        adresse: adresse_livraison, livreur, request_key: requestKey,
      }))
    } catch (err) {
      return res.status(err.status || 400).json({ message: err.message })
    }
  }

  let client
  try {
    client = await pool.connect()
    await client.query('BEGIN')
    const cmd = await client.query(
      `INSERT INTO commandes (boutique_id,request_key,client_nom,client_tel,total,mode_paiement,live_id,statut,zone,adresse_livraison,livreur)
       VALUES ($1,$2,$3,$4,0,$5,$6,'en_attente',$7,$8,$9)
       ON CONFLICT (boutique_id,request_key) DO NOTHING RETURNING *`,
      [req.user.boutique_id, requestKey, client_nom.trim(), client_tel || '', mode_paiement || 'cash', live_id || null, zone || 'À définir', adresse_livraison || 'À définir', livreur || 'À assigner']
    )
    if (!cmd.rows.length) {
      const existing = await client.query('SELECT * FROM commandes WHERE boutique_id=$1 AND request_key=$2', [req.user.boutique_id, requestKey])
      await client.query('COMMIT')
      return res.json(existing.rows[0])
    }
    let total = 0
    for (const line of lignes) {
      const quantity = Number(line.quantite)
      const stock = await client.query(
        `UPDATE produits SET stock_total = stock_total - $1
         WHERE id = $2 AND boutique_id = $3 AND actif = true AND stock_total >= $1
         RETURNING prix, nom, stock_total`,
        [quantity, line.produit_id, req.user.boutique_id]
      )
      if (!stock.rows.length) throw Object.assign(new Error('Produit introuvable ou stock insuffisant'), { status: 409 })
      const price = Number(stock.rows[0].prix)
      total += price * quantity
      await client.query(
        `INSERT INTO lignes_commande (commande_id,produit_id,variante_id,quantite,prix_unitaire)
         VALUES ($1,$2,$3,$4,$5)`,
        [cmd.rows[0].id, line.produit_id, line.variante_id || null, quantity, price]
      )
      await client.query(
        `INSERT INTO mouvements_stock (boutique_id,produit_id,commande_id,type,quantite,stock_apres,note)
         VALUES ($1,$2,$3,'vente',$4,$5,$6)`,
        [req.user.boutique_id, line.produit_id, cmd.rows[0].id, -quantity, stock.rows[0].stock_total, `Commande de ${client_nom.trim()}`]
      )
    }
    const updated = await client.query('UPDATE commandes SET total=$1 WHERE id=$2 RETURNING *', [total, cmd.rows[0].id])
    await client.query('COMMIT')
    if (live_id) req.io?.to(`live_${live_id}`).emit('nouvelle_commande', updated.rows[0])
    return res.status(201).json(updated.rows[0])
  } catch (err) {
    if (client) await client.query('ROLLBACK')
    if (err.status) return res.status(err.status).json({ message: err.message })
    console.error('Erreur création commande:', err)
    return res.status(500).json({ message: 'Impossible de créer la commande' })
  } finally {
    client?.release()
  }
}

export const changerStatut = async (req, res) => {
  const { statut } = req.body
  if (!['en_attente', 'en_attente_dm', 'confirmee', 'payee', 'en_cours_livraison', 'livree', 'annulee'].includes(statut)) return res.status(400).json({ message: 'Statut invalide' })
  if (req.user.demo) {
    try {
      const updated = devStore.updateCommandStatus(req.user.boutique_id, req.params.id, statut)
      if (!updated) return res.status(404).json({ message: 'Commande non trouvée' })
      return res.json(updated)
    } catch (err) {
      return res.status(err.status || 400).json({ message: err.message })
    }
  }
  try {
    const current = await pool.query('SELECT * FROM commandes WHERE id=$1 AND boutique_id=$2', [req.params.id, req.user.boutique_id])
    if (!current.rows.length) return res.status(404).json({ message: 'Commande non trouvée' })
    if (current.rows[0].statut === statut) return res.json(current.rows[0])
    const transitions = {
      en_attente: ['confirmee', 'payee', 'annulee'],
      en_attente_dm: ['confirmee', 'payee', 'annulee'],
      confirmee: ['en_cours_livraison', 'livree', 'annulee'],
      payee: ['livree', 'annulee'],
      en_cours_livraison: ['livree', 'annulee'],
      livree: [],
      annulee: [],
    }
    if (!transitions[current.rows[0].statut]?.includes(statut)) {
      return res.status(409).json({ message: `Transition impossible : ${current.rows[0].statut} → ${statut}` })
    }
    if (statut === 'annulee') {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const locked = await client.query('SELECT * FROM commandes WHERE id=$1 AND boutique_id=$2 FOR UPDATE', [req.params.id, req.user.boutique_id])
        if (!locked.rows.length || locked.rows[0].statut !== current.rows[0].statut) throw Object.assign(new Error('La commande a changé entre-temps'), { status: 409 })
        const lines = await client.query('SELECT * FROM lignes_commande WHERE commande_id=$1', [req.params.id])
        for (const line of lines.rows) {
          const stock = await client.query('UPDATE produits SET stock_total=stock_total+$1 WHERE id=$2 AND boutique_id=$3 RETURNING stock_total', [line.quantite, line.produit_id, req.user.boutique_id])
          if (stock.rows.length) {
            await client.query(
              `INSERT INTO mouvements_stock (boutique_id,produit_id,commande_id,type,quantite,stock_apres,note)
               VALUES ($1,$2,$3,'retour',$4,$5,'Annulation de commande')`,
              [req.user.boutique_id, line.produit_id, req.params.id, line.quantite, stock.rows[0].stock_total]
            )
          }
        }
        const updated = await client.query('UPDATE commandes SET statut=$1 WHERE id=$2 RETURNING *', [statut, req.params.id])
        await client.query('COMMIT')
        return res.json(updated.rows[0])
      } catch (err) {
        await client.query('ROLLBACK')
        return res.status(err.status || 500).json({ message: err.message })
      } finally {
        client.release()
      }
    }
    const r = await pool.query('UPDATE commandes SET statut=$1 WHERE id=$2 AND boutique_id=$3 RETURNING *', [statut, req.params.id, req.user.boutique_id])
    if (!r.rows.length) return res.status(404).json({ message: 'Commande non trouvée' })
    res.json(r.rows[0])
  } catch (err) {
    console.error('Erreur changement statut commande:', err)
    return res.status(500).json({ message: 'Impossible de changer le statut de la commande' })
  }
}

export const assignerLivraison = async (req, res) => {
  const { zone, adresse_livraison, livreur, statut } = req.body
  try {
    const r = await pool.query(
      `UPDATE commandes
       SET zone=$1, adresse_livraison=$2, livreur=$3, statut=COALESCE($4, statut)
       WHERE id=$5 AND boutique_id=$6 RETURNING *`,
      [zone || 'À définir', adresse_livraison || 'À définir', livreur || 'À assigner', statut || null, req.params.id, req.user.boutique_id]
    )
    if (!r.rows.length) return res.status(404).json({ message: 'Commande non trouvée' })
    return res.json(r.rows[0])
  } catch (err) {
    const current = devStore.state.commands.find((c) => c.id === req.params.id && c.boutique_id === req.user.boutique_id)
    if (!current) return res.status(404).json({ message: 'Commande non trouvée' })
    current.zone = zone || current.zone || 'À définir'
    current.adresse = adresse_livraison || current.adresse || 'À définir'
    current.livreur = livreur || current.livreur || 'À assigner'
    if (statut) current.statut = statut
    return res.json(current)
  }
}
