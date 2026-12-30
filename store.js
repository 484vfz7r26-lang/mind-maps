/* Saving on this iPad with IndexedDB. Website updates never touch this: only the user's own actions change it. */
const Store = (() => {
  const NAME = 'mind-maps', VERSION = 1; let db = null, memory = null;
  const open = () => new Promise((ok, no) => {
    let r; try { r = indexedDB.open(NAME, VERSION); } catch (e) { return no(e); }
    r.onupgradeneeded = () => { // only ever ADD stores here, never delete them
      if (!r.result.objectStoreNames.contains('maps')) r.result.createObjectStore('maps', { keyPath: 'id' });
      if (!r.result.objectStoreNames.contains('meta')) r.result.createObjectStore('meta');
    };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  });
  async function start() {
    try { db = await open(); db.onclose = () => { db = null; }; }
    catch (e) { memory = { maps: new Map(), meta: new Map() }; }
    return !memory;
  }
  async function ready() { if (!db && !memory) db = await open(); }
  async function read() {
    await ready();
    if (memory) return { maps: [...memory.maps.values()], meta: Object.fromEntries(memory.meta) };
    return new Promise((ok, no) => {
      const t = db.transaction(['maps', 'meta']), out = { meta: {} };
      t.objectStore('maps').getAll().onsuccess = e => { out.maps = e.target.result; };
      t.objectStore('meta').openCursor().onsuccess = e => { const c = e.target.result; if (c) { out.meta[c.key] = c.value; c.continue(); } };
      t.oncomplete = () => ok(out); t.onerror = t.onabort = () => no(t.error);
    });
  }
  // Everything in one write either all saves or none of it does.
  async function write({ put = [], remove = [], meta = {}, clearMaps = false }) {
    await ready();
    if (memory) {
      if (clearMaps) memory.maps.clear();
      remove.forEach(id => memory.maps.delete(id)); put.forEach(m => memory.maps.set(m.id, structuredClone(m)));
      for (const k in meta) memory.meta.set(k, meta[k]); return;
    }
    return new Promise((ok, no) => {
      const t = db.transaction(['maps', 'meta'], 'readwrite'), maps = t.objectStore('maps'), me = t.objectStore('meta');
      if (clearMaps) maps.clear();
      remove.forEach(id => maps.delete(id)); put.forEach(m => maps.put(m));
      for (const k in meta) me.put(meta[k], k);
      t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error('not saved'));
    });
  }
  return { start, read, write };
})();
