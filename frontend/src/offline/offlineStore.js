const DB_PREFIX = 'headsit-offline'

function openDatabase(scopeKey) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`${DB_PREFIX}:${scopeKey}`, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('mutations')) {
        db.createObjectStore('mutations', { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains('drafts')) {
        db.createObjectStore('drafts', { keyPath: 'key' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function transaction(db, storeName, mode, operation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const store = tx.objectStore(storeName)
    let request
    try {
      request = operation(store)
    } catch (error) {
      reject(error)
      return
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function createOfflineStore(userId, shopId) {
  if (!userId || !shopId) {
    throw new Error('Offline scope requires user_id and shop_id')
  }
  const scopeKey = `${userId}:${shopId}`
  let databasePromise
  const database = () => databasePromise || (databasePromise = openDatabase(scopeKey))

  return {
    scopeKey,
    async addMutation(mutation) {
      const db = await database()
      return transaction(db, 'mutations', 'readwrite', (store) => store.put(mutation))
    },
    async listMutations() {
      const db = await database()
      const request = db.transaction('mutations', 'readonly').objectStore('mutations').getAll()
      return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result.sort((a, b) => a.createdAt - b.createdAt))
        request.onerror = () => reject(request.error)
      })
    },
    async deleteMutation(key) {
      const db = await database()
      return transaction(db, 'mutations', 'readwrite', (store) => store.delete(key))
    },
    async countMutations() {
      const mutations = await this.listMutations()
      return mutations.length
    },
    async putDraft(key, draft) {
      const db = await database()
      return transaction(db, 'drafts', 'readwrite', (store) => store.put({ key, ...draft, updatedAt: Date.now() }))
    },
    async getDraft(key) {
      const db = await database()
      return transaction(db, 'drafts', 'readonly', (store) => store.get(key))
    },
    async deleteDraft(key) {
      const db = await database()
      return transaction(db, 'drafts', 'readwrite', (store) => store.delete(key))
    },
  }
}
