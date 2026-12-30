import { devStore } from '../services/devStore.js'

export const runDemoSimulation = (req, res) => {
  if (!req.user.demo) {
    return res.status(403).json({ message: 'La simulation est réservée au mode démonstration' })
  }
  const result = devStore.runDemoSimulation(req.user.boutique_id)
  if (!result) return res.status(404).json({ message: 'Scénario de démonstration introuvable' })
  req.io?.emit('demo_simulation', result)
  return res.json(result)
}
