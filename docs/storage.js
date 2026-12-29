/**
 * PTStore — adapter de persistencia híbrido (localStorage / API nube).
 * Misma semántica que localStorage (getItem/setItem con strings).
 *
 * - Sin sesión: mode='local'  → solo localStorage
 * - Con sesión: mode='cloud'  → hidrata localStorage desde la API y
 *   propaga setItem/removeItem al servidor (debounce).
 *
 * Uso típico en las tools:
 *   <script src="storage.js"></script>
 *   <script>
 *   PTStore.ready.then(() => {
 *     // ... código existente que usa localStorage ...
 *   });
 *   </script>
 */
(function () {
  'use strict';

  const API_BASE = '/api/data';
  const CACHE_PREFIX = 'pt_cloud_cache:';

  let mode = 'local';
  const pending = new Map();
  const DEBOUNCE_MS = 200;

  /** Escape HTML para inyectar texto de usuario en innerHTML. */
  function ptEsc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isSyncedKey(key) {
    return typeof key === 'string'
      && key.startsWith('pt_')
      && !key.startsWith(CACHE_PREFIX);
  }

  async function api(path, options) {
    const res = await fetch(API_BASE + path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(5000),
      ...options
    });
    if (res.status === 401) {
      mode = 'local';
      throw new Error('No autenticado');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Error de red');
    }
    return data;
  }

  function remoteSet(key, raw) {
    if (mode !== 'cloud') return;
    if (pending.has(key)) clearTimeout(pending.get(key));
    const t = setTimeout(() => {
      pending.delete(key);
      api('/' + encodeURIComponent(key), {
        method: 'PUT',
        body: JSON.stringify({ value: raw })
      }).catch(() => { /* reintento en el próximo save */ });
    }, DEBOUNCE_MS);
    pending.set(key, t);
  }

  function remoteRemove(key) {
    if (mode !== 'cloud') return;
    if (pending.has(key)) {
      clearTimeout(pending.get(key));
      pending.delete(key);
    }
    api('/' + encodeURIComponent(key), { method: 'DELETE' }).catch(() => {});
  }

  /** Intercepta localStorage para sincronizar claves pt_* en modo nube. */
  function patchLocalStorage() {
    if (window.__ptStoragePatched) return;
    window.__ptStoragePatched = true;

    const proto = Storage.prototype;
    const origSet = proto.setItem;
    const origRemove = proto.removeItem;

    proto.setItem = function (key, value) {
      origSet.call(this, key, value);
      if (this === window.localStorage && isSyncedKey(key)) {
        remoteSet(key, String(value));
      }
    };

    proto.removeItem = function (key) {
      origRemove.call(this, key);
      if (this === window.localStorage && isSyncedKey(key)) {
        remoteRemove(key);
      }
    };

    // referencias para hidratación sin re-disparar sync
    window.__ptOrigSetItem = origSet;
    window.__ptOrigRemoveItem = origRemove;
  }

  async function hydrateFromCloud() {
    const { data } = await api('');
    const origSet = window.__ptOrigSetItem || Storage.prototype.setItem;
    for (const [key, value] of Object.entries(data || {})) {
      if (!isSyncedKey(key)) continue;
      origSet.call(localStorage, key, String(value));
    }
  }

  /** Detecta sesión y precarga la nube. Resolverá cuando se pueda usar localStorage con seguridad. */
  const ready = (async () => {
    patchLocalStorage();
    try {
      const me = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(4000)
      });
      if (me.ok) {
        mode = 'cloud';
        await hydrateFromCloud();
        return mode;
      }
    } catch { /* offline, API caída o timeout → modo local */ }
    mode = 'local';
    return mode;
  })();

  async function getItem(key) {
    await ready;
    return localStorage.getItem(key);
  }

  async function setItem(key, value) {
    await ready;
    localStorage.setItem(key, String(value));
  }

  async function removeItem(key) {
    await ready;
    localStorage.removeItem(key);
  }

  async function syncFromLocal() {
    await ready;
    if (mode !== 'cloud') {
      throw new Error('Necesitas iniciar sesión para subir datos');
    }
    const payload = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!isSyncedKey(key)) continue;
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      payload[key] = raw;
    }
    return api('', { method: 'PUT', body: JSON.stringify(payload) });
  }

  async function exportAll() {
    await ready;
    if (mode === 'cloud') {
      const { data } = await api('');
      const out = {};
      for (const [k, v] of Object.entries(data || {})) {
        out[k] = v === null || v === undefined ? null : String(v);
      }
      return out;
    }
    const out = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!isSyncedKey(key)) continue;
      out[key] = localStorage.getItem(key);
    }
    return out;
  }

  async function importAll(obj) {
    await ready;
    const payload = {};
    for (const [key, value] of Object.entries(obj || {})) {
      payload[key] = value === null || value === undefined ? '' : String(value);
    }
    if (mode !== 'cloud') {
      const origSet = window.__ptOrigSetItem || Storage.prototype.setItem;
      for (const [key, value] of Object.entries(payload)) {
        origSet.call(localStorage, key, value);
      }
      return { accepted: Object.keys(payload), rejected: [] };
    }
    return api('', { method: 'PUT', body: JSON.stringify(payload) });
  }

  window.ptEsc = ptEsc;
  window.PTStore = {
    get mode() { return mode; },
    ready,
    init: () => ready,
    getItem,
    setItem,
    removeItem,
    syncFromLocal,
    exportAll,
    importAll
  };
})();
