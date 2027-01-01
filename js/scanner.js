// صيدلية البيت v3 — المسح بالكاميرا (Gemini Vision + Tesseract OCR) وأداة قص الصور التفاعلية
import { KEYS } from './storage.js';

export const BOX_PROMPT =
  'صورة علبة دواء (غالبًا جزائرية بملصق vignette). أعد JSON فقط: ' +
  '{"name":"الاسم التجاري القصير فقط بحروف لاتينية","dci":"المادة الفعالة فقط","dosage":"مثل 500 mg","form":"مثل comprimé","lot":"LOT","expiry":"YYYY-MM","price":"سعر PPA رقماً فقط"}. ' +
  'expiry هو EXP/PER وليس FAB (03/29→2029-03). اترك غير الواضح "".';

export const RX_PROMPT =
  'هذه صورة وصفة طبية (ordonnance)، قد تكون مطبوعة أو بخط اليد، بالفرنسية أو العربية. استخرج الأدوية الموصوفة فقط. أعد JSON فقط بالشكل ' +
  '{"items":[{"name":"الاسم كما هو مكتوب بحروف لاتينية","dci":"المادة الفعالة إن كانت مكتوبة أو معروفة بوضوح وإلا فارغة","dosage":"التركيز مثل 500 mg","form":"الشكل مثل comprimé أو sirop","instructions":"طريقة الاستعمال والمدة كما هي مكتوبة باختصار","uncertain":false}]}. ' +
  'ضع uncertain:true إن لم تكن متأكداً من قراءة الاسم واكتب أفضل قراءة ولا تخمّن بلا أساس. تجاهل اسم المريض والطبيب وأي بيانات شخصية ولا تدرجها.';

let ocrWorker = null;
let cropAspect = 4 / 3;

export function getCropAspect() { return cropAspect; }
export function setCropAspect(v) { cropAspect = v; }

export function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = () => rej(new Error('تعذّر قراءة الصورة'));
    r.readAsDataURL(blob);
  });
}

async function decodeImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {}
  }
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => res({ source: im, width: im.width, height: im.height, close: () => URL.revokeObjectURL(url) });
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('تعذّر قراءة الصورة')); };
    im.src = url;
  });
}

export async function shrinkImageBlob(file, maxSide = 1200) {
  const img = await decodeImageSource(file);
  try {
    const s = Math.min(1, maxSide / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * s));
    c.height = Math.max(1, Math.round(img.height * s));
    c.getContext('2d').drawImage(img.source, 0, 0, c.width, c.height);
    return await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('img'))), 'image/jpeg', 0.8));
  } finally {
    img.close();
  }
}

export async function fileToDataUrl(file, maxSide = 1000) {
  const img = await decodeImageSource(file);
  try {
    const s = Math.min(1, maxSide / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * s));
    c.height = Math.max(1, Math.round(img.height * s));
    c.getContext('2d').drawImage(img.source, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.84);
  } finally {
    img.close();
  }
}

export async function prepareScanImage(file, { aiMaxSide = 768, aiQuality = 0.72, needBlob = false } = {}) {
  const img = await decodeImageSource(file);
  try {
    const iw = img.width;
    const ih = img.height;

    // 1) نسخة مضغوطة وسريعة جدًا للذكاء الاصطناعي (768px @ 0.72 ≈ 60-85KB)
    const sAi = Math.min(1, aiMaxSide / Math.max(iw, ih));
    const cAi = document.createElement('canvas');
    cAi.width = Math.max(1, Math.round(iw * sAi));
    cAi.height = Math.max(1, Math.round(ih * sAi));
    cAi.getContext('2d').drawImage(img.source, 0, 0, cAi.width, cAi.height);
    const aiDataUrl = cAi.toDataURL('image/jpeg', aiQuality);
    const aiBase64 = aiDataUrl.split(',')[1];

    // 2) مصغّرة تلقائية مباشرة للعرض في بطاقة الدواء
    let cw = iw;
    let ch = ih;
    const ar = cropAspect || 4 / 3;
    if (cw / ch > ar) cw = ch * ar;
    else ch = cw / ar;
    const sx = (iw - cw) / 2;
    const sy = (ih - ch) / 2;
    const k = Math.min(1, 560 / Math.max(cw, ch));
    const cThumb = document.createElement('canvas');
    cThumb.width = Math.max(1, Math.round(cw * k));
    cThumb.height = Math.max(1, Math.round(ch * k));
    cThumb.getContext('2d').drawImage(img.source, sx, sy, cw, ch, 0, 0, cThumb.width, cThumb.height);
    const cropped = cThumb.toDataURL('image/jpeg', 0.82);

    // 3) Blob فقط عند الحاجة لـ Tesseract OCR المحلي (لا نضيّع وقتًا معه عند وجود Gemini)
    let blob = null;
    if (needBlob) {
      blob = await new Promise((res, rej) => cAi.toBlob(b => (b ? res(b) : rej(new Error('img'))), 'image/jpeg', 0.82));
    }

    return { blob, aiBase64, fullSrc: aiDataUrl, cropped };
  } finally {
    img.close();
  }
}

export function cutImage(src, x, y, w, h) {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 640 / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      c.getContext('2d').drawImage(im, x, y, w, h, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.86));
    };
    im.src = src;
  });
}

export function autoCenterCrop(src) {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => {
      let cw = im.width;
      let ch = im.height;
      const a = cropAspect || 4 / 3;
      if (cw / ch > a) cw = ch * a;
      else ch = cw / a;
      cutImage(src, (im.width - cw) / 2, (im.height - ch) / 2, cw, ch).then(res);
    };
    im.src = src;
  });
}

// تحليل نص OCR لملصق العلبة (الجزائرية / الفرنسية)
export function parseOcrLabel(text) {
  const lines = String(text || '').split(/\n/).map(x => x.trim()).filter(Boolean);
  const d = { name: '', dci: '', dosage: '', form: '', lot: '', expiry: '', qty: 1, price: 0 };
  const dates = [];
  const re = /(\d{1,2})\s*[\/\-.]\s*(20\d{2}|\d{2})\b/g;
  let m;
  while ((m = re.exec(text))) {
    const mo = Number(m[1]);
    const y = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    if (mo >= 1 && mo <= 12) dates.push(y * 100 + mo);
  }
  const ex = text.match(/(?:EXP|PER|P[eé]remption)\w*\s*[:.]?\s*(\d{1,2})\s*[\/\-.]\s*(20\d{2}|\d{2})/i);
  const v = ex
    ? (ex[2].length === 2 ? 2000 + Number(ex[2]) : Number(ex[2])) * 100 + Number(ex[1])
    : (dates.length ? Math.max(...dates) : 0);
  if (v) d.expiry = `${Math.floor(v / 100)}-${String(v % 100).padStart(2, '0')}`;

  const lo = text.match(/\bLOT\s*[:.]?\s*([A-Z0-9]{2,})/i);
  if (lo) d.lot = lo[1];

  const dz = text.match(/(\d+(?:[.,]\d+)?)\s*(mg|g|ml|%|µg|ui)\b/i);
  if (dz) d.dosage = `${dz[1]} ${dz[2]}`;

  const dc = text.match(/DCI\s*[:.]?\s*([A-Za-zÀ-ÿ]+)/i);
  if (dc) d.dci = dc[1];

  const fm = text.match(/(comprim[eé]s?[^\n,]*|g[eé]lules?|gel\s+\w+|pommade|sirop|solution[^\n,]*|suppositoires?|poudre[^\n,]*)/i);
  if (fm) d.form = fm[1].trim();

  const vi = lines.findIndex(x => /vignette/i.test(x));
  const cand = (vi >= 0 ? lines.slice(vi + 1, vi + 4) : lines).filter(
    x => /^[A-Za-z][A-Za-z0-9 \-]{2,}$/.test(x) && !/vignette|labor|inpha|prix|ppa|lot|fab|exp/i.test(x)
  );
  const pp = text.match(/PPA\s*[:=]?\s*(\d+[.,]\d+)/i);
  if (pp) d.price = parseFloat(pp[1].replace(',', '.')) || 0;
  if (cand[0]) d.name = cand[0].replace(/\s+\d+\s*(mg|g)?$/i, '');
  return d;
}

const AUTO_MODEL_KEY = 'meds-auto-gmodel';
const FAST_CFG_KEY = 'meds-fast-cfg-v3';

function loadFastCfgCache() {
  try {
    const raw = localStorage.getItem(FAST_CFG_KEY);
    const obj = raw ? JSON.parse(raw) : null;
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function saveFastCfgForModel(model, tier) {
  try {
    const cache = loadFastCfgCache();
    cache[model] = tier;
    localStorage.setItem(FAST_CFG_KEY, JSON.stringify(cache));
  } catch {}
}

export function isGemini3OrNewer(model) {
  return /gemini-(?:[3-9]|\d{2,})(?:\.\d+)?/i.test(String(model || ''));
}

export function getFastThinkingTiers(model, fast = true) {
  if (!fast) return ['none'];
  const cached = loadFastCfgCache()[model];
  const base = isGemini3OrNewer(model)
    ? ['minimal', 'low', 'none']
    : ['zero', 'minimal', 'low128', 'none'];
  return cached && base.includes(cached) ? [cached, ...base.filter(t => t !== cached)] : base;
}

export function buildGenerationConfig(model, { jsonMode = false, temperature = 0.2, tier = 'none' } = {}) {
  const cfg = {};
  if (jsonMode) cfg.responseMimeType = 'application/json';
  // توصي Google بعدم تغيير temperature على نماذج Gemini 3.x لتجنب أخطاء أو بطء غير متوقع
  if (!isGemini3OrNewer(model) && typeof temperature === 'number') {
    cfg.temperature = temperature;
  }
  if (tier === 'minimal') cfg.thinkingConfig = { thinkingLevel: 'minimal' };
  else if (tier === 'low') cfg.thinkingConfig = { thinkingLevel: 'low' };
  else if (tier === 'zero') cfg.thinkingConfig = { thinkingBudget: 0 };
  else if (tier === 'low128') cfg.thinkingConfig = { thinkingBudget: 128 };
  return cfg;
}

async function discoverFlashModels(key, { preferLite = false } = {}) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
    headers: { 'x-goog-api-key': key }
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`رفض Google الطلب (${res.status}): ${json.error?.message || ''}`);
  }
  const allGemini = (json.models || [])
    .filter(m => {
      const methods = m.supportedGenerationMethods || [];
      if (methods.length && !methods.includes('generateContent')) return false;
      const name = String(m.name || '').replace(/^models\//, '');
      return /gemini/i.test(name) && !/image|tts|live|audio|embedding|vision|aqa|1\.0|1\.5/i.test(name);
    })
    .map(m => String(m.name || '').replace(/^models\//, ''));

  const flashOnly = allGemini.filter(name => /flash/i.test(name));
  const pool = flashOnly.length ? flashOnly : allGemini;

  pool.sort((a, b) => {
    const score = s => {
      let sc = 0;
      const ver = s.match(/gemini-(\d+(?:\.\d+)?)/i);
      if (ver) sc += parseFloat(ver[1]) * 40;
      if (/flash/i.test(s)) sc += 30;
      if (!/preview|exp/i.test(s)) sc += 50; // تفضيل النماذج المستقرة السريعة على النسخ التجريبية
      if (/lite/i.test(s)) sc += preferLite ? 35 : 12; // Flash-Lite هو الأسرع لقراءة الملصقات
      return sc;
    };
    return score(b) - score(a);
  });
  return [...new Set(pool)];
}

function getInitialModelCandidates() {
  const pick = (localStorage.getItem(KEYS.gmodel) || '').trim();
  const auto = (localStorage.getItem(AUTO_MODEL_KEY) || '').trim();
  const list = [pick, auto].filter(m => m && !/1\.5/i.test(m));
  return [...new Set(list)];
}

function extractJsonText(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const answerPart = parts.find(p => !p.thought && typeof p.text === 'string' && p.text.trim());
  const raw = answerPart ? answerPart.text : parts.map(p => p.text || '').join('\n');
  const cleaned = raw.replace(/```json\s*|```/gi, '').trim();
  return JSON.parse(cleaned || '{}');
}

function extractPlainText(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const answerParts = parts.filter(p => !p.thought && typeof p.text === 'string' && p.text.trim());
  const raw = answerParts.length ? answerParts.map(p => p.text).join('\n') : parts.map(p => p.text || '').join('\n');
  return raw.trim();
}

async function callGeminiModel(model, key, body, timeoutMs = 20000) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body,
        ...(ctrl ? { signal: ctrl.signal } : {})
      }
    );
    const json = await res.json().catch(() => ({}));
    return { res, json };
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('انتهت مهلة الاتصال بالنموذج (20 ثانية)');
    throw err;
  } finally {
    if (tid) clearTimeout(tid);
  }
}

async function runGeminiRequest({
  key,
  payloadBuilder,
  jsonMode = false,
  temperature = 0.2,
  fast = true,
  preferLite = false,
  errorHint = 'تحقق من إعدادات Gemini في تبويب «الإعدادات».'
}) {
  const savedPick = (localStorage.getItem(KEYS.gmodel) || '').trim();
  const tried = new Set();
  let queue = getInitialModelCandidates();
  let discovered = false;
  let lastErr = 'خطأ من Gemini';

  if (queue.length === 0) {
    discovered = true;
    try {
      queue = await discoverFlashModels(key, { preferLite });
    } catch (e) {
      lastErr = e.message || lastErr;
      queue = ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-3-flash-preview'];
    }
  }

  while (queue.length > 0) {
    const model = queue.shift();
    if (!model || tried.has(model)) continue;
    tried.add(model);

    const tiers = getFastThinkingTiers(model, fast);
    try {
      let res = null;
      let json = null;
      let usedTier = tiers[0];

      for (let i = 0; i < tiers.length; i++) {
        usedTier = tiers[i];
        const generationConfig = buildGenerationConfig(model, { jsonMode, temperature, tier: usedTier });
        const body = JSON.stringify(payloadBuilder(generationConfig));
        ({ res, json } = await callGeminiModel(model, key, body));

        if (res.ok) break;
        const errMsg = json?.error?.message || `HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) throw new Error(errMsg);
        if (res.status === 400 && /API key/i.test(errMsg)) throw new Error(errMsg);

        // إن رفض النموذج thinkingLevel / thinkingBudget نجرّب المستوى الأسرع التالي فورًا
        const isConfigReject = res.status === 400 && /thinking|budget|level|invalid argument|temperature/i.test(errMsg);
        if (!isConfigReject) break;
      }

      if (res && res.ok) {
        try {
          localStorage.setItem(AUTO_MODEL_KEY, model);
          if (fast) saveFastCfgForModel(model, usedTier);
          if (savedPick && savedPick !== model && tried.has(savedPick)) {
            localStorage.setItem(KEYS.gmodel, model);
          }
        } catch {}
        return { json, model };
      }
      lastErr = json?.error?.message || (res ? `HTTP ${res.status}` : lastErr);
    } catch (e) {
      if (e.message && /API key|permission|forbidden/i.test(e.message)) throw e;
      lastErr = e.message || lastErr;
    }

    if (queue.length === 0 && !discovered) {
      discovered = true;
      try {
        const liveModels = await discoverFlashModels(key, { preferLite });
        const fresh = liveModels.filter(m => !tried.has(m));
        queue.push(...fresh);
      } catch (e) {
        lastErr = e.message || lastErr;
      }
    }
  }

  throw new Error(`${lastErr} — ${errorHint}`);
}

export async function aiJson(prompt, imgInputs = null, { temperature = 0.1, fast = true, preferLite = false } = {}) {
  const key = (localStorage.getItem(KEYS.gkey) || '').trim();
  if (!key) throw new Error('أضف مفتاح Gemini من تبويب «الإعدادات» أولاً لاستعمال هذه الميزة.');

  const parts = [{ text: prompt }];
  if (imgInputs && imgInputs.length) {
    for (const item of imgInputs) {
      const b64 = typeof item === 'string' ? item : await blobToBase64(item);
      parts.push({ inline_data: { mime_type: 'image/jpeg', data: b64 } });
    }
  }

  const { json } = await runGeminiRequest({
    key,
    payloadBuilder: generationConfig => ({ contents: [{ parts }], generationConfig }),
    jsonMode: true,
    temperature,
    fast,
    preferLite,
    errorHint: 'افتح «الإعدادات ← مفتاح Gemini ← اختبار الاتصال» للتحقق من النماذج المتاحة.'
  });
  return extractJsonText(json);
}

export async function aiChat(systemInstruction, historyMessages, { temperature = 0.35, fast = true } = {}) {
  const key = (localStorage.getItem(KEYS.gkey) || '').trim();
  if (!key) throw new Error('أضف مفتاح Gemini من تبويب «الإعدادات» أولاً لبدء المحادثة الصحية العائلية.');

  const contents = historyMessages.map(m => ({
    role: m.role === 'model' ? 'model' : 'user',
    parts: [{ text: String(m.text || '') }]
  }));

  const { json, model } = await runGeminiRequest({
    key,
    payloadBuilder: generationConfig => ({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig
    }),
    jsonMode: false,
    temperature,
    fast,
    preferLite: false
  });
  const reply = extractPlainText(json);
  if (!reply) throw new Error('لم يصل رد نصي من النموذج.');
  return { reply, model };
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('تعذّر تحميل المكتبة')), { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => { s.dataset.loaded = '1'; resolve(); };
    s.onerror = () => reject(new Error('تعذّر تحميل المكتبة من الإنترنت'));
    document.head.appendChild(s);
  });
}

export async function scanMedicineFile(file, { onStage } = {}) {
  const t0 = Date.now();
  const key = (localStorage.getItem(KEYS.gkey) || '').trim();
  if (typeof onStage === 'function') onStage('جاري ضغط وتجهيز الصورة…');

  const prep = await prepareScanImage(file, {
    aiMaxSide: 768,
    aiQuality: 0.72,
    needBlob: !key
  });

  let data;
  if (key) {
    if (typeof onStage === 'function') onStage('جاري قراءة الملصق بالذكاء الاصطناعي…');
    data = await aiJson(BOX_PROMPT, [prep.aiBase64], { temperature: 0, fast: true, preferLite: true });
    data.qty = 1;
    data.price = parseFloat(String(data.price || '').replace(',', '.')) || 0;
    data.name = String(data.name || '').trim();
    data.dci = String(data.dci || '').trim();
    data.expiry = /^\d{4}-\d{2}$/.test(data.expiry || '') ? data.expiry : '';
  } else {
    if (typeof onStage === 'function') onStage('جاري قراءة الملصق محليًا (OCR)…');
    if (!window.Tesseract) {
      await loadScriptOnce('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js').catch(() => {});
    }
    if (!window.Tesseract) {
      throw new Error('تعذّر تحميل محرك OCR. أضف مفتاح Gemini أو اتصل بالإنترنت.');
    }
    if (!ocrWorker) ocrWorker = await window.Tesseract.createWorker('fra');
    const result = await ocrWorker.recognize(prep.blob);
    data = parseOcrLabel(result.data?.text || '');
  }

  data.img = prep.cropped || prep.fullSrc;
  return { data, fullSrc: prep.fullSrc, elapsedMs: Date.now() - t0 };
}

export async function testGeminiConnection() {
  const key = (localStorage.getItem(KEYS.gkey) || '').trim();
  if (!key) throw new Error('لم تُدخل مفتاح Gemini بعد.');
  const models = await discoverFlashModels(key, { preferLite: true });
  if (models.length) {
    try { localStorage.setItem(AUTO_MODEL_KEY, models[0]); } catch {}
  }
  return models.slice(0, 12);
}

// أداة قص وتعديل حواف الصور التفاعلية (قص حر للحواف الأربع، نسب أبعاد، تكبير، وتدوير)
export function openImageCropper(openSheet, src, onDone, onCancel, { initialAspect = null } = {}) {
  if (initialAspect !== null) cropAspect = initialAspect;
  const im = new Image();
  im.onload = () => {
    const IW = im.width;
    const IH = im.height;
    const SW = Math.min(340, window.innerWidth - 48);
    const fit = Math.min(SW / IW, SW / IH);
    let vz = fit;
    let vx = (SW - IW * vz) / 2;
    let vy = (SW - IH * vz) / 2;
    const pointers = {};
    let lastDist = 0;
    let dragMode = null;
    let R = { x: 0, y: 0, w: IW, h: IH };

    const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
    const hp = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
    const handleInner = h => {
      if (h === 'n' || h === 's') return '<b style="width:26px;height:6px;border-radius:4px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.55)"></b>';
      if (h === 'e' || h === 'w') return '<b style="width:6px;height:26px;border-radius:4px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.55)"></b>';
      return '<b style="width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.55)"></b>';
    };

    const ratioHtml = '<div class="seg">' +
      [[0, 'حر (قص الحواف)'], [4 / 3, '4:3'], [1, 'مربع'], [3 / 4, '3:4']]
        .map(r => `<button type="button" data-r="${r[0]}" class="${Math.abs((cropAspect || 0) - r[0]) < 0.01 ? 'on' : ''}">${r[1]}</button>`)
        .join('') +
      '</div>';

    openSheet(
      `<h2 style="margin:0 0 6px">✂︎ قص وتعديل حواف الصورة</h2>
       <div class="msg">اسحب أي حافة أو زاوية لقص الزوائد بدقة، واسحب داخل الإطار لتحريكه.</div>
       ${ratioHtml}
       <div id="cv" style="width:${SW}px;height:${SW}px;margin:0 auto;position:relative;overflow:hidden;border-radius:14px;background:#141a18;touch-action:none">
         <img id="ci" src="${src}" style="position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;width:${IW}px;height:${IH}px;pointer-events:none">
         <div id="rc" style="position:absolute;border:2px solid #fff;box-shadow:0 0 0 999px rgba(0,0,0,.55);box-sizing:border-box;background-image:linear-gradient(rgba(255,255,255,.28) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.28) 1px,transparent 1px);background-size:33.33% 33.33%">
           ${handles.map(h => `<i data-h="${h}" style="position:absolute;width:36px;height:36px;margin:-18px 0 0 -18px;left:${hp[h][0] * 100}%;top:${hp[h][1] * 100}%;display:flex;align-items:center;justify-content:center;cursor:pointer">${handleInner(h)}</i>`).join('')}
         </div>
       </div>
       <input type="range" id="zm" min="50" max="400" value="100" style="margin:14px 0;padding:0">
       <div class="row">
         <button type="button" class="btn ghost" id="rt">↻ تدوير</button>
         <button type="button" class="btn" id="ok2">حفظ القص</button>
         <button type="button" class="btn ghost" id="cx2">إلغاء</button>
       </div>`
    );

    const cv = document.getElementById('cv');
    const ci = document.getElementById('ci');
    const rc = document.getElementById('rc');
    const zm = document.getElementById('zm');

    const draw = () => {
      ci.style.transform = `translate(${vx}px,${vy}px) scale(${vz})`;
      rc.style.left = `${vx + R.x * vz}px`;
      rc.style.top = `${vy + R.y * vz}px`;
      rc.style.width = `${R.w * vz}px`;
      rc.style.height = `${R.h * vz}px`;
      zm.value = Math.round((vz / fit) * 100);
    };

    const lockRatio = a => {
      let w = R.w, h = R.h;
      const cx = R.x + w / 2, cy = R.y + h / 2;
      if (w / h > a) w = h * a;
      else h = w / a;
      R = { x: Math.max(0, cx - w / 2), y: Math.max(0, cy - h / 2), w: Math.min(IW, w), h: Math.min(IH, h) };
    };

    (() => {
      if (!cropAspect) {
        // في الوضع الحر: نبدأ بإطار قريب جدًا من الحواف لسهولة سحب المقابض وتنظيف الحواف
        const padX = Math.round(IW * 0.03);
        const padY = Math.round(IH * 0.03);
        R = { x: padX, y: padY, w: Math.max(20, IW - padX * 2), h: Math.max(20, IH - padY * 2) };
      } else {
        let w = IW * 0.92, h = IH * 0.92;
        if (w / h > cropAspect) w = h * cropAspect;
        else h = w / cropAspect;
        R = { x: (IW - w) / 2, y: (IH - h) / 2, w, h };
      }
    })();

    document.querySelectorAll('.seg button[data-r]').forEach(btn => {
      btn.onclick = () => {
        cropAspect = parseFloat(btn.dataset.r);
        if (cropAspect) lockRatio(cropAspect);
        document.querySelectorAll('.seg button[data-r]').forEach(x => x.classList.toggle('on', x === btn));
        draw();
      };
    });

    const resize = (h, dx, dy) => {
      let L = R.x, T = R.y, Rr = R.x + R.w, B = R.y + R.h;
      const mn = 24 / vz, a = cropAspect, cx = (L + Rr) / 2, cy = (T + B) / 2;
      if (/w/.test(h)) L = Math.min(Rr - mn, Math.max(0, L + dx));
      if (/e/.test(h)) Rr = Math.max(L + mn, Math.min(IW, Rr + dx));
      if (/n/.test(h)) T = Math.min(B - mn, Math.max(0, T + dy));
      if (/s/.test(h)) B = Math.max(T + mn, Math.min(IH, B + dy));
      if (a) {
        const hz = /[ew]/.test(h), vt = /[ns]/.test(h);
        let w = Rr - L, hh = B - T;
        if (hz) {
          hh = w / a;
          if (vt) { if (/n/.test(h)) T = B - hh; else B = T + hh; }
          else { T = cy - hh / 2; B = T + hh; }
        } else {
          w = hh * a; L = cx - w / 2; Rr = L + w;
        }
        if (L < 0 || T < 0 || Rr > IW || B > IH) return;
      }
      R = { x: L, y: T, w: Rr - L, h: B - T };
    };

    cv.onpointerdown = e => {
      cv.setPointerCapture(e.pointerId);
      pointers[e.pointerId] = [e.clientX, e.clientY];
      lastDist = 0;
      if (Object.keys(pointers).length === 1) {
        const t = e.target.closest('i[data-h]');
        dragMode = t ? t.dataset.h : (e.target.closest('#rc') ? 'move' : 'pan');
      }
    };

    cv.onpointermove = e => {
      if (!pointers[e.pointerId]) return;
      const ids = Object.keys(pointers);
      const prev = pointers[e.pointerId];
      const dx = e.clientX - prev[0];
      const dy = e.clientY - prev[1];
      pointers[e.pointerId] = [e.clientX, e.clientY];
      if (ids.length > 1) {
        const a = pointers[ids[0]], b = pointers[ids[1]];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (lastDist) {
          const nz = Math.min(fit * 4, Math.max(fit * 0.5, vz * (d / lastDist)));
          const r = nz / vz;
          const bb = cv.getBoundingClientRect();
          const px = (a[0] + b[0]) / 2 - bb.left;
          const py = (a[1] + b[1]) / 2 - bb.top;
          vx = px - (px - vx) * r;
          vy = py - (py - vy) * r;
          vz = nz;
        }
        lastDist = d;
      } else if (dragMode === 'pan') {
        vx += dx; vy += dy;
      } else if (dragMode === 'move') {
        R.x = Math.min(IW - R.w, Math.max(0, R.x + dx / vz));
        R.y = Math.min(IH - R.h, Math.max(0, R.y + dy / vz));
      } else if (dragMode) {
        resize(dragMode, dx / vz, dy / vz);
      }
      draw();
    };

    cv.onpointerup = cv.onpointercancel = e => { delete pointers[e.pointerId]; lastDist = 0; dragMode = null; };
    zm.oninput = () => {
      const nz = fit * (Number(zm.value) / 100);
      const r = nz / vz;
      const c = SW / 2;
      vx = c - (c - vx) * r;
      vy = c - (c - vy) * r;
      vz = nz;
      draw();
    };
    document.getElementById('rt').onclick = () => {
      const c = document.createElement('canvas');
      c.width = im.height;
      c.height = im.width;
      const g = c.getContext('2d');
      g.translate(c.width, 0);
      g.rotate(Math.PI / 2);
      g.drawImage(im, 0, 0);
      const rotated = c.toDataURL('image/jpeg', 0.86);
      openImageCropper(openSheet, rotated, onDone, onCancel);
    };
    document.getElementById('ok2').onclick = () => cutImage(src, R.x, R.y, R.w, R.h).then(onDone);
    document.getElementById('cx2').onclick = onCancel;
    draw();
  };
  im.src = src;
}
