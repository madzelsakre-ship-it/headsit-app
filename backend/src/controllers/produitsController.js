import pool from '../config/database.js'
import { devStore } from '../services/devStore.js'

export const listerProduits = async (req, res) => {
  if (req.user.demo) return res.json(devStore.listProducts(req.user.boutique_id))
  try {
    const r = await pool.query(`SELECT p.*, COALESCE(json_agg(v.*) FILTER (WHERE v.id IS NOT NULL),'[]') AS variantes FROM produits p LEFT JOIN variantes v ON v.produit_id=p.id WHERE p.boutique_id=$1 AND p.actif=true GROUP BY p.id ORDER BY p.created_at DESC`, [req.user.boutique_id])
    res.json(r.rows)
  } catch (err) {
    return res.json(devStore.listProducts(req.user.boutique_id))
  }
}

export const mouvementsStock = async (req, res) => {
  if (req.user.demo) return res.json(devStore.listStockMovements(req.user.boutique_id, req.params.id))
  try {
    const result = await pool.query(
      `SELECT m.*, p.nom AS produit, p.code_live
       FROM mouvements_stock m JOIN produits p ON p.id = m.produit_id
       WHERE m.boutique_id = $1 AND m.produit_id = $2
       ORDER BY m.date DESC LIMIT 100`,
      [req.user.boutique_id, req.params.id]
    )
    res.json(result.rows)
  } catch (err) {
    console.error('Erreur historique de stock:', err)
    res.status(500).json({ message: 'Impossible de charger les mouvements de stock' })
  }
}

export const ajusterStock = async (req, res) => {
  const delta = Number(req.body.delta)
  const threshold = req.body.stock_alerte === undefined ? undefined : Number(req.body.stock_alerte)
  const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 240) : ''
  if (!Number.isInteger(delta) || (threshold !== undefined && (!Number.isInteger(threshold) || threshold < 0))) {
    return res.status(400).json({ message: 'Quantité ou seuil invalide' })
  }
  if (req.user.demo) {
    try {
      return res.json(devStore.adjustStock(req.user.boutique_id, req.params.id, { delta, note, threshold }))
    } catch (err) {
      return res.status(err.status || 400).json({ message: err.message })
    }
  }
  let client
  try {
    client = await pool.connect()
    await client.query('BEGIN')
    const stock = await client.query(
      `UPDATE produits
       SET stock_total = stock_total + $1,
           stock_alerte = COALESCE($2, stock_alerte)
       WHERE id = $3 AND boutique_id = $4 AND actif = true AND stock_total + $1 >= 0
       RETURNING *`,
      [delta, threshold ?? null, req.params.id, req.user.boutique_id]
    )
    if (!stock.rows.length) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'Produit introuvable ou stock insuffisant' })
    }
    let mouvement = null
    if (delta !== 0) {
      mouvement = await client.query(
        `INSERT INTO mouvements_stock (boutique_id, produit_id, type, quantite, stock_apres, note)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [req.user.boutique_id, req.params.id, delta > 0 ? 'entree' : 'sortie', delta, stock.rows[0].stock_total, note]
      )
    }
    await client.query('COMMIT')
    return res.json({ product: stock.rows[0], movement: mouvement?.rows[0] || null })
  } catch (err) {
    if (client) await client.query('ROLLBACK')
    console.error('Erreur ajustement du stock:', err)
    return res.status(500).json({ message: 'Impossible de mettre à jour le stock' })
  } finally {
    client?.release()
  }
}

export const creerProduit = async (req, res) => {
  const { nom, prix, stock_total, stock_alerte, categorie, variantes } = req.body
  if (!nom || !prix) return res.status(400).json({ message: 'Nom et prix requis' })
  if (!Number.isFinite(Number(prix)) || Number(prix) < 0 || !Number.isInteger(Number(stock_total || 0)) || Number(stock_total || 0) < 0 || !Number.isInteger(Number(stock_alerte ?? 5)) || Number(stock_alerte ?? 5) < 0) {
    return res.status(400).json({ message: 'Prix, stock ou seuil invalide' })
  }

  if (req.user.demo) {
    try {
      return res.status(201).json(devStore.createProduct(req.user.boutique_id, { ...req.body, nom: nom.trim() }))
    } catch (err) {
      return res.status(err.status || 400).json({ message: err.message })
    }
  }

  try {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const nextCode = await client.query(
        `INSERT INTO boutique_code_compteurs (boutique_id, next_number)
         SELECT $1, COALESCE(MAX(CASE WHEN code_live ~ '^[A-Z]+[0-9]+$' THEN substring(code_live from '[0-9]+$')::int END), 11) + 1
         FROM produits WHERE boutique_id = $1
         ON CONFLICT (boutique_id) DO UPDATE
         SET next_number = boutique_code_compteurs.next_number + 1
         RETURNING next_number`,
        [req.user.boutique_id]
      )
      const codeLive = String(req.body.code_live || `B${String(nextCode.rows[0].next_number).padStart(2, '0')}`).toUpperCase().replace(/[^A-Z0-9]/g, '')
      const prod = await client.query(`INSERT INTO produits (boutique_id,nom,code_live,prix,stock_total,stock_alerte,categorie,photos) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [req.user.boutique_id, nom.trim(), codeLive, prix, stock_total || 0, stock_alerte ?? 5, categorie, req.body.photo ? [req.body.photo] : []])
      if (Number(stock_total || 0) > 0) {
        await client.query(
          `INSERT INTO mouvements_stock (boutique_id, produit_id, type, quantite, stock_apres, note)
           VALUES ($1,$2,'entree',$3,$3,'Stock initial')`,
          [req.user.boutique_id, prod.rows[0].id, Number(stock_total)]
        )
      }
      if (variantes?.length) for (const v of variantes) await client.query('INSERT INTO variantes (produit_id,nom,prix,stock) VALUES ($1,$2,$3,$4)', [prod.rows[0].id, v.nom, v.prix || prix, v.stock || 0])
      await client.query('COMMIT')
      res.status(201).json(prod.rows[0])
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  } catch (err) {
    console.error('Erreur création produit:', err)
    return res.status(500).json({ message: 'Impossible de créer le produit ou son code est déjà utilisé' })
  }
}

export const modifierProduit = async (req, res) => {
  const { nom, prix, stock_total, stock_alerte, categorie } = req.body
  if (req.user.demo) {
    try {
      const product = devStore.updateProduct(req.user.boutique_id, req.params.id, { nom, prix, stock_total, stock_alerte, categorie, photos: req.body.photo ? [req.body.photo] : undefined })
      if (!product) return res.status(404).json({ message: 'Produit non trouvé' })
      return res.json(product)
    } catch (err) {
      return res.status(err.status || 400).json({ message: err.message })
    }
  }
  try {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const current = await client.query(
        'SELECT * FROM produits WHERE id=$1 AND boutique_id=$2 AND actif=true FOR UPDATE',
        [req.params.id, req.user.boutique_id]
      )
      if (!current.rows.length) {
        await client.query('ROLLBACK')
        return res.status(404).json({ message: 'Produit non trouvé' })
      }
      const nextStock = Number(stock_total ?? current.rows[0].stock_total)
      if (!Number.isInteger(nextStock) || nextStock < 0) {
        await client.query('ROLLBACK')
        return res.status(400).json({ message: 'Le stock doit être un nombre entier positif ou nul' })
      }
      const r = await client.query(
        `UPDATE produits SET nom=$1,prix=$2,stock_total=$3,stock_alerte=$4,categorie=$5,photos=$6
         WHERE id=$7 AND boutique_id=$8 RETURNING *`,
        [nom, prix, nextStock, stock_alerte ?? current.rows[0].stock_alerte, categorie, req.body.photo ? [req.body.photo] : current.rows[0].photos, req.params.id, req.user.boutique_id]
      )
      const delta = nextStock - Number(current.rows[0].stock_total)
      if (delta !== 0) {
        await client.query(
          `INSERT INTO mouvements_stock (boutique_id,produit_id,type,quantite,stock_apres,note)
           VALUES ($1,$2,'ajustement',$3,$4,'Ajustement depuis la fiche produit')`,
          [req.user.boutique_id, req.params.id, delta, nextStock]
        )
      }
      await client.query('COMMIT')
      return res.json(r.rows[0])
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  } catch (err) {
    console.error('Erreur modification produit:', err)
    return res.status(500).json({ message: 'Impossible de modifier le produit' })
  }
}

export const supprimerProduit = async (req, res) => {
  if (req.user.demo) {
    if (!devStore.deleteProduct(req.user.boutique_id, req.params.id)) return res.status(404).json({ message: 'Produit non trouvé' })
    return res.json({ message: 'Produit supprimé' })
  }
  try {
    await pool.query('UPDATE produits SET actif=false WHERE id=$1 AND boutique_id=$2', [req.params.id, req.user.boutique_id])
    res.json({ message: 'Produit supprimé' })
  } catch (err) {
    devStore.deleteProduct(req.user.boutique_id, req.params.id)
    return res.json({ message: 'Produit supprimé' })
  }
}

export const alertesStock = async (req, res) => {
  if (req.user.demo) {
    const list = devStore.listProducts(req.user.boutique_id).filter((item) => Number(item.stock_total) <= Number(item.stock_alerte))
    return res.json(list)
  }
  try {
    const r = await pool.query(`SELECT * FROM produits WHERE boutique_id=$1 AND actif=true AND stock_total<=stock_alerte ORDER BY stock_total ASC`, [req.user.boutique_id])
    res.json(r.rows)
  } catch (err) {
    const list = devStore.listProducts(req.user.boutique_id).filter((item) => Number(item.stock_total) <= Number(item.stock_alerte))
    return res.json(list)
  }
}
