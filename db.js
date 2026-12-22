// Base de datos local (IndexedDB). Una base por centro: los datos de De Seu y de Orixe no se mezclan.
window.DB = (() => {
  let db = null, centro = null;

  function abrir(c) {
    if (db && centro === c) return Promise.resolve(db);
    if (db) { db.close(); db = null; }
    centro = c;
    return new Promise((ok, mal) => {
      const r = indexedDB.open('fichas_' + c, 3);
      r.onupgradeneeded = e => {
        const d = r.result;
        if (e.oldVersion < 1) {
          const cl = d.createObjectStore('clientas', { keyPath: 'id' });
          cl.createIndex('nombre', 'busqueda');
          const f = d.createObjectStore('fotos', { keyPath: 'id' });
          f.createIndex('clienta', 'clientaId');
          d.createObjectStore('ajustes', { keyPath: 'clave' });
        }
        if (e.oldVersion < 2) {                 // v0.2: fichas de cada sesión
          const se = d.createObjectStore('sesiones', { keyPath: 'id' });
          se.createIndex('clienta', 'clientaId');
        }
        if (e.oldVersion < 3) {                 // v0.3: presupuestos
          const pr = d.createObjectStore('presupuestos', { keyPath: 'id' });
          pr.createIndex('clienta', 'clientaId');
        }
      };
      r.onsuccess = () => { const d = db = r.result; d.onclose = () => { if (db === d) db = null; }; d.onversionchange = () => { d.close(); if (db === d) db = null; }; ok(db); };
      r.onerror = () => mal(r.error);
    });
  }

  // Android puede cerrar la base si la app pasa mucho rato en segundo plano: se vuelve a abrir sola.
  async function transaccion(store, modo) {
    if (!db) await abrir(centro);
    try { return db.transaction(store, modo); }
    catch (e) { if (e.name !== 'InvalidStateError') throw e; db = null; await abrir(centro); return db.transaction(store, modo); }
  }
  async function tx(store, modo, fn) {
    const t = await transaccion(store, modo);
    return new Promise((ok, mal) => {
      const s = t.objectStore(store);
      let res;
      Promise.resolve(fn(s)).then(v => { res = v; }, mal);
      t.oncomplete = () => ok(res);
      t.onerror = () => mal(t.error);
      t.onabort = () => mal(t.error);
    });
  }
  const req = r => new Promise((ok, mal) => { r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });

  const api = {
    abrir,
    get centro() { return centro; },
    id: () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)),
    async todas(store) { return tx(store, 'readonly', s => req(s.getAll())); },
    async una(store, id) { return tx(store, 'readonly', s => req(s.get(id))); },
    async guardar(store, obj) { return tx(store, 'readwrite', s => req(s.put(obj))); },
    async borrar(store, id) { return tx(store, 'readwrite', s => req(s.delete(id))); },
    async fotosDe(clientaId) { return tx('fotos', 'readonly', s => req(s.index('clienta').getAll(clientaId))); },
    async presupuestosDe(clientaId) { return tx('presupuestos', 'readonly', s => req(s.index('clienta').getAll(clientaId))); },
    async sesionesDe(clientaId) { return tx('sesiones', 'readonly', s => req(s.index('clienta').getAll(clientaId))); },
    async ajuste(clave) { const r = await api.una('ajustes', clave); return r ? r.valor : undefined; },
    async fijar(clave, valor) { return api.guardar('ajustes', { clave, valor }); },
    // Recuperar una copia: todo en una sola operación. Si algo falla, se queda lo que había.
    async sustituir(datos) {
      const t = await transaccion(Object.keys(datos), 'readwrite');
      return new Promise((ok, mal) => {
        t.oncomplete = () => ok(); t.onerror = t.onabort = () => mal(t.error);
        try { for (const [n, lista] of Object.entries(datos)) { const s = t.objectStore(n); s.clear(); for (const x of lista) s.put(x); } } catch (e) { t.abort(); mal(e); }
      });
    }
  };
  return api;
})();
