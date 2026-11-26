/* the answers kept in this browser (IndexedDB), so a second visit asks only for what is new and a repository too big
 * for one hour's limit keeps growing across visits. a key is the request; a value is what was kept of the answer,
 * never an email. no IndexedDB (a private window, a test): kept in memory for this visit only */

const DB = 'owlos-git-tower';
const STORE = 'answers';

export function memoryCache() {
  const m = new Map();
  return {
    kind: 'memory',
    async get(key) {
      return m.get(key);
    },
    async put(key, value) {
      m.set(key, value);
    },
    async clear(prefix) {
      for (const k of [...m.keys()]) {
        if (!prefix || k.startsWith(prefix)) {
          m.delete(k);
        }
      }
    },
    async all(prefix) {
      return [...m.entries()].filter(([k]) => !prefix || k.startsWith(prefix));
    },
    async count(prefix) {
      let n = 0;
      for (const k of m.keys()) {
        if (!prefix || k.startsWith(prefix)) {
          n++;
        }
      }
      return n;
    },
  };
}

function req(r) {
  return new Promise((ok, fail) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

export async function openCache() {
  let db;
  try {
    if (typeof indexedDB === 'undefined') {
      return memoryCache();
    }
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(STORE);
    };
    db = await req(open);
  } catch {
    return memoryCache();
  }
  const store = (mode) => db.transaction(STORE, mode).objectStore(STORE);
  const range = (prefix) => IDBKeyRange.bound(prefix, `${prefix}￿`);
  return {
    kind: 'indexeddb',
    async get(key) {
      try {
        return await req(store('readonly').get(key));
      } catch {
        return undefined;
      }
    },
    async put(key, value) {
      try {
        await req(store('readwrite').put(value, key));
      } catch {
        // full or refused: the page goes on, it only asks again next time
      }
    },
    async clear(prefix) {
      await req(prefix ? store('readwrite').delete(range(prefix)) : store('readwrite').clear());
    },
    async count(prefix) {
      return req(prefix ? store('readonly').count(range(prefix)) : store('readonly').count());
    },
    /* every kept answer under a prefix, as [key, value] */
    async all(prefix) {
      const st = store('readonly');
      const [keys, values] = await Promise.all([req(st.getAllKeys(range(prefix))), req(st.getAll(range(prefix)))]);
      return keys.map((k, i) => [k, values[i]]);
    },
  };
}
