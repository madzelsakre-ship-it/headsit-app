// src/controllers/webhookController.js
// Reçoit les commentaires Facebook / Instagram en temps réel via Webhooks

import pool from '../config/database.js'
import { devStore } from '../services/devStore.js'
import { analyserCommentaire, genererReponse } from '../services/commentParser.js'

const VERIFY_TOKEN = process.env.FB_VERIFY_TOKEN || 'headsit_verify_2026'

// GET /api/webhooks/facebook — Vérification du webhook par Facebook
export const verifierWebhookFacebook = (req, res) => {
  const mode = req.query['hub.mode']
  const token = req.query['hub.verify_token']
  const challenge = req.query['hub.challenge']

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('✅ Webhook Facebook vérifié')
    return res.status(200).send(challenge)
  }
  res.status(403).json({ message: 'Token invalide' })
}

// POST /api/webhooks/facebook — Réception des commentaires Facebook Live
export const recevoirCommentaireFacebook = async (req, res) => {
  const body = req.body
  res.status(200).send('EVENT_RECEIVED') // Répondre vite à Facebook

  if (body.object !== 'page') return

  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'live_videos' && change.field !== 'feed') continue

      const val = change.value
      if (val.item !== 'comment') continue

      const commentaire = {
        auteur: val.from?.name || 'Inconnu',
        auteur_id: val.from?.id,
        texte: val.message || '',
        plateforme: 'facebook',
        timestamp: new Date(val.created_time * 1000)
      }

      await traiterCommentaire(commentaire, req.io)
    }
  }
}

// POST /api/webhooks/instagram — Réception des commentaires Instagram Live
export const recevoirCommentaireInstagram = async (req, res) => {
  const body = req.body
  res.status(200).send('EVENT_RECEIVED')

  if (body.object !== 'instagram') return

  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'comments') continue

      const val = change.value
      const commentaire = {
        auteur: val.from?.username || 'Inconnu',
        auteur_id: val.from?.id,
        texte: val.text || '',
        plateforme: 'instagram',
        timestamp: new Date()
      }

      await traiterCommentaire(commentaire, req.io)
    }
  }
}

// POST /api/webhooks/simuler — Simuler un commentaire (pour les tests)
export const simulerCommentaire = async (req, res) => {
  const { boutique_id, texte, auteur } = req.body
  if (!boutique_id || !texte) return res.status(400).json({ message: 'boutique_id et texte requis' })

  const commentaire = {
    auteur: auteur || 'Client Test',
    auteur_id: 'test_' + Date.now(),
    texte,
    plateforme: 'simulation',
    timestamp: new Date(),
    boutique_id
  }

  const resultat = await traiterCommentaire(commentaire, req.io)
  res.json(resultat)
}

// Fonction principale : analyse + r�servation atomique du stock
async function traiterCommentaire(commentaire, io) {
  try {
    let live = null
    let produits = []
    let dbDisponible = true

    try {
      const liveResult = await pool.query(
        `SELECT l.*, b.id as boutique_id FROM lives l
         JOIN boutiques b ON b.id = l.boutique_id
         WHERE l.fin IS NULL
         ${commentaire.boutique_id ? 'AND l.boutique_id = $1' : ''}
         ORDER BY l.debut DESC LIMIT 1`,
        commentaire.boutique_id ? [commentaire.boutique_id] : []
      )
      if (liveResult.rows.length) {
        live = liveResult.rows[0]
        const produitsResult = await pool.query(
          'SELECT * FROM produits WHERE boutique_id = $1 AND actif = true',
          [live.boutique_id]
        )
        produits = produitsResult.rows
      }
    } catch (err) {
      dbDisponible = false
    }

    if (!dbDisponible) {
      const boutiqueId = commentaire.boutique_id || devStore.state.boutiques[0]?.id
      live = devStore.getActiveLive(boutiqueId)
      produits = live ? devStore.listProducts(boutiqueId) : []
    }

    if (!live) return { ignore: true, raison: 'Aucun live actif' }

    const analyse = analyserCommentaire(commentaire.texte, produits)
    const produit = analyse.produit_detecte
    let statut = 'ignore'

    if (analyse.est_commande && analyse.confiance !== 'basse' && produit) {
      if (dbDisponible) {
        const client = await pool.connect()
        try {
          await client.query('BEGIN')
          const stockResult = await client.query(
            `UPDATE produits SET stock_total = stock_total - $1
             WHERE id = $2 AND boutique_id = $3 AND actif = true AND stock_total >= $1
             RETURNING *`,
            [analyse.quantite, produit.id, live.boutique_id]
          )
          if (!stockResult.rows.length) {
            await client.query('ROLLBACK')
            statut = 'rupture'
          } else {
            const cmd = await client.query(
              `INSERT INTO commandes
               (boutique_id, live_id, client_nom, statut, total, mode_paiement, client_tel, zone, adresse_livraison, date)
               VALUES ($1,$2,$3,'en_attente_dm',$4,'a_definir',$5,'� d�finir','� d�finir',NOW()) RETURNING *`,
              [live.boutique_id, live.id, commentaire.auteur, Number(produit.prix) * analyse.quantite, commentaire.auteur_id || '']
            )
            await client.query(
              `INSERT INTO lignes_commande (commande_id, produit_id, quantite, prix_unitaire)
               VALUES ($1,$2,$3,$4)`,
              [cmd.rows[0].id, produit.id, analyse.quantite, produit.prix]
            )
            await client.query('COMMIT')
            statut = 'reserve'
            io?.to(`live_${live.id}`).emit('nouvelle_commande', {
              ...cmd.rows[0], produit: produit.nom, code_live: produit.code_live,
              quantite: analyse.quantite, client: commentaire.auteur,
              stock_restant: stockResult.rows[0].stock_total,
            })
          }
        } catch (err) {
          await client.query('ROLLBACK')
          throw err
        } finally { client.release() }
      } else {
        const reservation = devStore.reserveStock(live.boutique_id, produit.id, analyse.quantite)
        if (!reservation.ok) {
          statut = 'rupture'
        } else {
          const cmd = devStore.createCommand(live.boutique_id, {
            live_id: live.id,
            client_nom: commentaire.auteur,
            client_tel: commentaire.auteur_id || '',
            statut: 'en_attente_dm',
            total: Number(produit.prix) * analyse.quantite,
            lignes: [{ produit: produit.nom, quantite: analyse.quantite, prix: produit.prix }],
            stock_deja_decompte: true,
          })
          statut = 'reserve'
          io?.to(`live_${live.id}`).emit('nouvelle_commande', {
            ...cmd, produit: produit.nom, code_live: produit.code_live,
            quantite: analyse.quantite, client: commentaire.auteur,
            stock_restant: reservation.stock,
          })
        }
      }
    }

    const feedback = {
      ...commentaire,
      analyse,
      statut,
      reponse_suggeree: genererReponse(analyse, produit),
    }
    io?.to(`live_${live.id}`).emit('commentaire', feedback)

    return { commentaire_traite: true, est_commande: analyse.est_commande, statut }
  } catch (err) {
    console.error('Erreur traitement commentaire:', err)
    return { erreur: err.message }
  }
}
