import axios from 'axios'
import { configureOfflineSync, queueOfflineMutation, syncOfflineMutations } from '../offline/offlineSync'

const api = axios.create({ baseURL: '/api' })
api.interceptors.request.use(cfg => {
  const token = localStorage.getItem('headsit_token')
  if (token) cfg.headers.Authorization = `Bearer ${token}`
  if (['post', 'patch', 'put', 'delete'].includes((cfg.method || '').toLowerCase()) && !cfg.headers['X-Idempotency-Key']) {
    cfg.headers['X-Idempotency-Key'] = cfg.data?.request_key || crypto.randomUUID()
  }
  return cfg
})
api.interceptors.response.use(r => r, err => {
  if (err.response?.status === 401) { localStorage.clear(); window.location.href = '/login' }
  const mutation = ['post', 'patch', 'put', 'delete'].includes((err.config?.method || '').toLowerCase())
  const offline = !err.response
  if (mutation && offline && err.config?.url) {
    return queueOfflineMutation(err.config).then(() => Promise.reject({
      ...err,
      offlineQueued: true,
      message: 'Modification enregistrée hors-ligne',
    }))
  }
  return Promise.reject(err)
})

window.addEventListener('online', () => {
  syncOfflineMutations().catch(() => {})
})

export default api
