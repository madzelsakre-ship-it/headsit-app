import { createOfflineStore } from './offlineStore'

let syncPromise = null
let activeStore = null
let activeApi = null

function notify(detail) {
  window.dispatchEvent(new CustomEvent('headsit-offline-sync', { detail }))
}

export function configureOfflineSync(api, userId, shopId) {
  activeApi = api
  activeStore = userId && shopId ? createOfflineStore(userId, shopId) : null
  notify({ status: 'configured', pending: 0 })
  return activeStore
}

export async function queueOfflineMutation(apiConfig) {
  if (!activeStore) {
    throw new Error('La file hors-ligne n’est pas liée à une boutique')
  }
  const key = apiConfig.headers?.['X-Idempotency-Key']
    || apiConfig.data?.request_key
    || crypto.randomUUID()
  await activeStore.addMutation({
    key,
    method: apiConfig.method.toLowerCase(),
    url: apiConfig.url,
    data: apiConfig.data,
    headers: apiConfig.headers,
    createdAt: Date.now(),
  })
  notify({ status: 'queued', pending: await activeStore.countMutations() })
  return key
}

export async function syncOfflineMutations() {
  if (syncPromise) return syncPromise
  if (!activeStore || !activeApi || !navigator.onLine) return 0

  syncPromise = (async () => {
    notify({ status: 'syncing', pending: await activeStore.countMutations() })
    const mutations = await activeStore.listMutations()
    let completed = 0

    for (const mutation of mutations) {
      try {
        await activeApi.request({
          method: mutation.method,
          url: mutation.url,
          data: mutation.data,
          headers: {
            ...mutation.headers,
            'X-Idempotency-Key': mutation.key,
          },
        })
        await activeStore.deleteMutation(mutation.key)
        completed += 1
      } catch (error) {
        if (error.response?.status === 409) {
          break
        }
        break
      }
    }

    const pending = await activeStore.countMutations()
    notify({ status: pending ? 'pending' : 'synced', pending })
    return completed
  })()

  try {
    return await syncPromise
  } finally {
    syncPromise = null
  }
}
