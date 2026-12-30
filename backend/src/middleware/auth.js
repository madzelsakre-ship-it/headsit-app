import jwt from 'jsonwebtoken'
const JWT_SECRET = process.env.JWT_SECRET || 'headsit_secret_super_long_2026'

export const protect = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1]

  if (!token) return res.status(401).json({ message: 'Connexion requise' })

  if (token) {
    try {
      req.user = jwt.verify(token, JWT_SECRET)

      if (req.user.boutique_id) return next()
    } catch {
      return res.status(401).json({ message: 'Token invalide ou expiré' })
    }
  }

  return res.status(401).json({ message: 'Aucune boutique active disponible' })
}
