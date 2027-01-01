// صيدلية البيت v3 — طبقة التخزين المحلي والتشفير والنسخ الاحتياطي
// تحافظ على التوافق الكامل مع مفاتيح الإصدارات السابقة (meds-v1, meds-snap, meds-cfg, ...)

export const KEYS = {
  items: 'meds-v1',
  snap: 'meds-snap',
  cfg: 'meds-cfg',
  avatar: 'meds-av',
  cls: 'meds-cls',
  lang: 'meds-lang',
  glass: 'meds-glass',
  gkey: 'gkey',
  gmodel: 'gmodel',
  theme: 'meds-theme-v3',
  security: 'meds-sec-v3',
  gdrive: 'meds-gdrive-v3'
};

export const DEFAULT_AVATAR_URL = './assets/default-avatar.jpg';

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
    return true;
  } catch {
    return false;
  }
}

export function loadItems() {
  const arr = readJSON(KEYS.items, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveItems(items) {
  return writeJSON(KEYS.items, items);
}

export function loadSnap() {
  const obj = readJSON(KEYS.snap, {});
  return obj && typeof obj === 'object' ? obj : {};
}

export function saveSnap(snap) {
  return writeJSON(KEYS.snap, snap);
}

export function loadClsMap() {
  const obj = readJSON(KEYS.cls, {});
  return obj && typeof obj === 'object' ? obj : {};
}

export function saveClsMap(map) {
  return writeJSON(KEYS.cls, map);
}

export function loadAvatar() {
  try {
    const v = localStorage.getItem(KEYS.avatar);
    if (v === null) return DEFAULT_AVATAR_URL;
    if (v === '-') return '';
    return v;
  } catch {
    return DEFAULT_AVATAR_URL;
  }
}

export function saveAvatar(val) {
  try {
    if (val === DEFAULT_AVATAR_URL) localStorage.removeItem(KEYS.avatar);
    else if (!val) localStorage.setItem(KEYS.avatar, '-');
    else localStorage.setItem(KEYS.avatar, val);
  } catch {}
}

export function loadSecurity() {
  const s = readJSON(KEYS.security, {});
  return {
    pinHash: s?.pinHash || null,
    pinSalt: s?.pinSalt || null,
    autoLock: s?.autoLock !== false
  };
}

export function saveSecurity(sec) {
  return writeJSON(KEYS.security, sec);
}

export function loadTheme() {
  try {
    const saved = localStorage.getItem(KEYS.theme);
    if (saved === 'dark' || saved === 'light') return saved;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    return 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme) {
  try { localStorage.setItem(KEYS.theme, theme); } catch {}
}

export function loadGlass() {
  try {
    const g = localStorage.getItem(KEYS.glass);
    if (g === '1') return true;
    if (g === '0') return false;
    return !(window.matchMedia && window.matchMedia('(prefers-reduced-transparency: reduce)').matches);
  } catch {
    return true;
  }
}

export function saveGlass(on) {
  try { localStorage.setItem(KEYS.glass, on ? '1' : '0'); } catch {}
}

export function sanitizeMedItem(raw, idx = 0) {
  if (!raw || typeof raw !== 'object' || !raw.name) return null;
  return {
    id: String(raw.id || `m${Date.now()}${idx}${Math.floor(Math.random() * 999)}`),
    name: String(raw.name).trim().slice(0, 140),
    dci: String(raw.dci || '').trim().slice(0, 140),
    dosage: String(raw.dosage || '').trim().slice(0, 60),
    form: String(raw.form || '').trim().slice(0, 80),
    lot: String(raw.lot || '').trim().slice(0, 60),
    expiry: /^\d{4}-\d{2}$/.test(String(raw.expiry || '')) ? String(raw.expiry) : '',
    qty: Math.max(1, parseInt(raw.qty, 10) || 1),
    img: typeof raw.img === 'string' ? raw.img : '',
    iv: typeof raw.iv === 'string' ? raw.iv : '',
    price: Math.max(0, parseFloat(raw.price) || 0),
    loc: String(raw.loc || '').trim().slice(0, 80),
    who: String(raw.who || '').trim().slice(0, 80),
    ts: Number(raw.ts) || Date.now()
  };
}

// ---------- التشفير (Web Crypto API) ----------
function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomSalt(len = 16) {
  const b = new Uint8Array(len);
  crypto.getRandomValues(b);
  return toBase64(b);
}

export async function hashPin(pin, salt) {
  const data = new TextEncoder().encode(`${salt}:${pin}:meds-v3`);
  if (crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return toBase64(new Uint8Array(digest));
  }
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return 'fb-' + (h >>> 0).toString(16);
}

async function deriveAesKey(passphrase, saltBytes) {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: 120000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBackup(items, passphrase) {
  if (!crypto?.subtle) throw new Error('التشفير يتطلب متصفحًا حديثًا عبر HTTPS أو localhost.');
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveAesKey(passphrase, salt);
  const plain = new TextEncoder().encode(JSON.stringify({ app: 'home-pharmacy', version: 3, items }));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return JSON.stringify({
    format: 'meds-encrypted-v1',
    alg: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(cipher))
  }, null, 2);
}

export async function decryptBackup(envelope, passphrase) {
  if (!crypto?.subtle) throw new Error('فك التشفير يتطلب HTTPS أو localhost.');
  const key = await deriveAesKey(passphrase, fromBase64(envelope.salt));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(envelope.iv) }, key, fromBase64(envelope.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

export function downloadFile(filename, content, mime = 'application/json') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}
