import { Router } from 'express'
import { protect } from '../middleware/auth.js'
import { runDemoSimulation } from '../controllers/demoController.js'

const router = Router()
router.post('/simulation', protect, runDemoSimulation)

export default router
