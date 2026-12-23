// صيدلية البيت v3 — المزامنة العائلية عبر Firebase Realtime Database
// متوافق 100% مع روابط المشاركة (#s=...) وإعدادات meds-cfg وmeds-snap السابقة
import { KEYS, saveItems, saveSnap } from './storage.js';

function imgHash(s) {
  if (!s) return '';
  return `${s.length}:${s.charCodeAt(10)}.${s.charCodeAt(s.length >> 1)}.${s.charCodeAt(s.length - 5)}`;
}

function metaOf(it) {
  return JSON.stringify([
    it.name || '', it.dci || '', it.dosage || '', it.form || '', it.lot || '',
    it.expiry || '', it.qty || 0, it.iv || '', it.price || 0, it.loc || '', it.who || ''
  ]);
}

function nowTime() {
  return new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
}

export function applyShareLink(text) {
  try {
    const m = String(text || '').match(/#s=([^\s]+)/);
    const cfg = JSON.parse(atob(decodeURIComponent(m ? m[1] : String(text || '').trim())));
    if (cfg && cfg.u && cfg.c) {
      localStorage.setItem(KEYS.cfg, JSON.stringify(cfg));
      return cfg;
    }
  } catch {}
  return null;
}

export function getSavedSyncConfig() {
  try {
    const cfg = JSON.parse(localStorage.getItem(KEYS.cfg) || 'null');
    return cfg && cfg.u && cfg.c ? cfg : null;
  } catch {
    return null;
  }
}

export function buildShareLink(cfg) {
  return `${location.origin}${location.pathname}#s=${encodeURIComponent(btoa(JSON.stringify(cfg)))}`;
}

export function createSyncController({ getItems, setItems, getSnap, onRemoteUpdate, onStatusChange }) {
  let sync = null;
  let pushTimer = null;
  let pushing = false;
  let pollInterval = null;
  const tombstones = {};

  function setStatus(txt) {
    if (typeof onStatusChange === 'function') onStatusChange(txt);
  }

  async function fbReq(path, method = 'GET', body) {
    const res = await fetch(`${sync.base}${path}.json`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function mergeRemote(remote) {
    let items = getItems();
    const snap = getSnap();
    let changed = false;
    const needImgs = [];

    for (const id of Object.keys(remote)) {
      if (tombstones[id] && Date.now() - tombstones[id] < 60000) continue;
      const r = remote[id];
      const idx = items.findIndex(i => i.id === id);
      const local = idx >= 0 ? items[idx] : null;
      if (!local || (r.ts || 0) > (local.ts || 0)) {
        const next = { ...r, id };
        if (local && !r.img && local.img && local.iv === r.iv) next.img = local.img;
        if (idx >= 0) items[idx] = next;
        else items.push(next);
        snap[id] = metaOf(next);
        changed = true;
        if (!next.img && next.iv) needImgs.push(id);
      }
    }

    items = items.filter(i => {
      if (!remote[i.id] && snap[i.id] !== undefined) {
        delete snap[i.id];
        changed = true;
        return false;
      }
      return true;
    });

    if (changed) {
      setItems(items);
      saveItems(items);
      saveSnap(snap);
      onRemoteUpdate();
    }
    return needImgs;
  }

  async function push() {
    pushTimer = null;
    if (!sync) return;
    pushing = true;
    try {
      const items = getItems();
      const snap = getSnap();
      const ups = items.filter(it => snap[it.id] !== metaOf(it));
      const dels = Object.keys(snap).filter(id => !items.some(i => i.id === id));
      dels.forEach(id => (tombstones[id] = Date.now()));

      for (const it of ups) {
        const prevIv = snap[it.id] ? JSON.parse(snap[it.id])[7] : null;
        const imgChanged = prevIv !== (it.iv || '') && Boolean(it.img || prevIv);
        const copy = { ...it };
        delete copy.img;
        await fbReq(`/items/${it.id}`, 'PUT', copy);
        if (imgChanged) {
          if (it.img) await fbReq(`/img/${it.id}`, 'PUT', it.img);
          else await fbReq(`/img/${it.id}`, 'DELETE');
        }
        snap[it.id] = metaOf(it);
      }

      for (const id of dels) {
        await fbReq(`/items/${id}`, 'DELETE');
        await fbReq(`/img/${id}`, 'DELETE');
        delete snap[id];
      }

      saveItems(items);
      saveSnap(snap);
      setStatus(`🔄 متزامن · ${nowTime()}`);
    } catch (err) {
      setStatus(`⚠️ تعذّرت المزامنة: ${err?.message || ''}`);
    }
    pushing = false;
  }

  async function pull() {
    if (!sync || pushTimer || pushing) return;
    try {
      const remote = (await fbReq('/items', 'GET')) || {};
      for (const k of Object.keys(remote)) remote[k].id = k;
      const needImgs = mergeRemote(remote);
      if (needImgs.length) {
        const items = getItems();
        for (const id of needImgs) {
          const imgData = await fbReq(`/img/${id}`, 'GET');
          const it = items.find(x => x.id === id);
          if (it && imgData) it.img = imgData;
        }
        saveItems(items);
        onRemoteUpdate();
      }
      setStatus(`🔄 متزامن · ${nowTime()}`);
    } catch (err) {
      setStatus(`⚠️ تعذّرت المزامنة: ${err?.message || ''}`);
    }
  }

  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 700);
  }

  function start(cfg) {
    if (!cfg || !cfg.u || !cfg.c) return;
    sync = { base: `${cfg.u.replace(/\/+$/, '')}/h/${cfg.c}` };
    const items = getItems();
    items.forEach(it => { if (!it.ts) it.ts = Date.now(); });
    schedulePush();
    pull();
    clearInterval(pollInterval);
    pollInterval = setInterval(() => { if (!document.hidden) pull(); }, 20000);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && sync) pull();
  });

  function onLocalSave() {
    const items = getItems();
    const snap = getSnap();
    items.forEach(it => {
      it.iv = it.img ? imgHash(it.img) : (it.iv || '');
      if (sync && snap[it.id] !== metaOf(it)) it.ts = Date.now();
    });
    saveItems(items);
    saveSnap(snap);
    if (sync) schedulePush();
  }

  function init() {
    if (location.hash.startsWith('#s=')) {
      applyShareLink(location.hash);
    }
    const cfg = getSavedSyncConfig();
    if (cfg) start(cfg);
    else setStatus('محلي على هذا الجهاز');
  }

  function disconnect() {
    localStorage.removeItem(KEYS.cfg);
    clearInterval(pollInterval);
    clearTimeout(pushTimer);
    sync = null;
    setStatus('محلي على هذا الجهاز');
  }

  return { init, start, pull, onLocalSave, disconnect, isActive: () => Boolean(sync) };
}
