import jwt from 'jsonwebtoken'
import { devStore } from '../services/devStore.js'

const JWT_SECRET = process.env.JWT_SECRET || 'headsit_secret_super_long_2026'

export const protect = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1]

  if (!token) {
    if (process.env.NODE_ENV === 'production' || process.env.DEMO_MODE === 'false') {
      return res.status(401).json({ message: 'Connexion requise' })
    }
    const boutique = devStore.state.boutiques[0]
    req.user = {
      id: 'demo',
      email: 'demo@headsit.local',
      boutique_id: boutique?.id,
      demo: true,
    }
    if (req.user.boutique_id) return next()
  }

  if (token) {
    try {
      req.user = jwt.verify(token, JWT_SECRET)

      if (!req.user.boutique_id && req.user.id) {
        const boutique = devStore.getBoutiqueByUserId(req.user.id)
        if (boutique?.id) req.user.boutique_id = boutique.id
      }

      if (req.user.boutique_id) return next()
    } catch {
      return res.status(401).json({ message: 'Token invalide ou expiré' })
    }
  }

  return res.status(401).json({ message: 'Aucune boutique disponible en mode démonstration' })
}
