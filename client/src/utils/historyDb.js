// Storage adapters for History. historyStore.js only talks to this small interface:
//   all(store), get(store, key), put(store, value), del(store, key), byIndex(store, index, value)
// The IndexedDB adapter is used in the browser. The memory adapter is for tests.
// When History moves to SQLite, an adapter (or the store itself) calls /api/history instead.

const DB_NAME = 'qa-copilot-history'
const DB_VERSION = 1

export function memoryAdapter() {
  const stores = { activities: new Map(), versions: new Map(), meta: new Map() }
  const clone = (v) => (v === undefined ? undefined : structuredClone(v))
  return {
    async all(store) { return [...stores[store].values()].map(clone) },
    async get(store, key) { return clone(stores[store].get(key)) },
    async put(store, value) { stores[store].set(value.id, clone(value)) },
    async del(store, key) { stores[store].delete(key) },
    async byIndex(store, index, value) { return [...stores[store].values()].filter((v) => v[index] === value).map(clone) },
  }
}

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

let opening = null
function openDb() {
  if (opening) return opening
  opening = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('This browser does not support saving History (IndexedDB is not available).'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('activities')) db.createObjectStore('activities', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('versions')) db.createObjectStore('versions', { keyPath: 'id' }).createIndex('activityId', 'activityId')
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => { opening = null; reject(new Error('History could not be opened. Browser storage may be turned off (for example in a private window).')) }
    req.onblocked = () => { opening = null; reject(new Error('History is open in another tab with an older version. Close the other tabs and try again.')) }
  })
  return opening
}

async function run(store, mode, fn) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode)
    let result
    Promise.resolve(fn(tx.objectStore(store))).then((r) => { result = r }, reject)
    tx.oncomplete = () => resolve(result)
    tx.onerror = () => reject(tx.error?.name === 'QuotaExceededError' ? new Error('History could not be saved: browser storage is full.') : tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('Saving to History was cancelled.'))
  })
}

export function indexedDbAdapter() {
  return {
    all: (store) => run(store, 'readonly', (s) => request(s.getAll())),
    get: (store, key) => run(store, 'readonly', (s) => request(s.get(key))),
    put: (store, value) => run(store, 'readwrite', (s) => request(s.put(value))),
    del: (store, key) => run(store, 'readwrite', (s) => request(s.delete(key))),
    byIndex: (store, index, value) => run(store, 'readonly', (s) => request(s.index(index).getAll(value))),
  }
}
