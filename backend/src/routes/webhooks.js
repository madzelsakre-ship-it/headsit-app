import { Router } from 'express'
import { simulerCommentaire } from '../controllers/webhookController.js'

const r = Router()
// Saisie/simulation locale pour le fallback manuel
r.post('/simuler', simulerCommentaire)
export default r
