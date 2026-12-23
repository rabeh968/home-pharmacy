// صيدلية البيت v3 — المسح بالكاميرا (Gemini Vision + Tesseract OCR) وأداة قص الصور التفاعلية
import { KEYS } from './storage.js';

export const BOX_PROMPT =
  'هذه صورة علبة دواء (غالبا جزائرية، عليها ملصق vignette). استخرج البيانات وأعد JSON فقط بالشكل: ' +
  '{"name":"الاسم التجاري بحروف لاتينية","dci":"المادة الفعالة","dosage":"مثل 500 mg","form":"الشكل مثل comprimé","lot":"رقم الدفعة LOT","expiry":"YYYY-MM","price":"السعر PPA بالدينار رقماً فقط مثل 96.19"}. ' +
  'تاريخ الانتهاء هو الحقل EXP أو PER وليس FAB (تاريخ الصنع). إن كان مكتوبا 03/2029 أو 03/29 فالنتيجة 2029-03. إن لم تجد قيمة اتركها نصا فارغا ولا تخمن.';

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

export function shrinkImageBlob(file, maxSide = 1400) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const s = Math.min(1, maxSide / Math.max(im.width, im.height));
      const c = document.createElement('canvas');
      c.width = Math.round(im.width * s);
      c.height = Math.round(im.height * s);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => (b ? res(b) : rej(new Error('img'))), 'image/jpeg', 0.85);
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    im.src = url;
  });
}

export function fileToDataUrl(file, maxSide = 1000) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const s = Math.min(1, maxSide / Math.max(im.width, im.height));
      const c = document.createElement('canvas');
      c.width = Math.round(im.width * s);
      c.height = Math.round(im.height * s);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.85));
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    im.src = url;
  });
}

export function cutImage(src, x, y, w, h) {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => {
      const k = 480 / Math.max(w, h);
      const c = document.createElement('canvas');
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      c.getContext('2d').drawImage(im, x, y, w, h, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.8));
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

async function discoverFlashModels(key) {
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
      if (ver) sc += parseFloat(ver[1]) * 100;
      if (/flash/i.test(s)) sc += 30;
      if (!/lite/i.test(s)) sc += 15;
      if (!/preview|exp/i.test(s)) sc += 8;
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

async function callGeminiModel(model, key, body) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body }
  );
  const json = await res.json().catch(() => ({}));
  return { res, json };
}

export async function aiJson(prompt, imgBlobs = null, { temperature = 0.2 } = {}) {
  const key = (localStorage.getItem(KEYS.gkey) || '').trim();
  if (!key) throw new Error('أضف مفتاح Gemini من تبويب «الإعدادات» أولاً لاستعمال هذه الميزة.');

  const parts = [{ text: prompt }];
  if (imgBlobs && imgBlobs.length) {
    for (const blob of imgBlobs) {
      parts.push({ inline_data: { mime_type: 'image/jpeg', data: await blobToBase64(blob) } });
    }
  }
  const body = JSON.stringify({
    contents: [{ parts }],
    generationConfig: { responseMimeType: 'application/json', temperature }
  });

  const tried = new Set();
  let queue = getInitialModelCandidates();
  let discovered = false;
  let lastErr = 'خطأ من Gemini';

  // إذا لم يكن هناك نموذج محفوظ مسبقًا، نكتشف فورًا أحدث النماذج المتاحة لهذا المفتاح بطلب خفيف واحد
  if (queue.length === 0) {
    discovered = true;
    try {
      queue = await discoverFlashModels(key);
    } catch (e) {
      lastErr = e.message || lastErr;
      queue = ['gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-2.0-flash'];
    }
  }

  while (queue.length > 0) {
    const model = queue.shift();
    if (!model || tried.has(model)) continue;
    tried.add(model);

    try {
      const { res, json } = await callGeminiModel(model, key, body);
      if (res.ok) {
        try { localStorage.setItem(AUTO_MODEL_KEY, model); } catch {}
        return extractJsonText(json);
      }
      lastErr = json.error?.message || `HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) throw new Error(lastErr);
      if (res.status === 400 && /API key/i.test(lastErr)) throw new Error(lastErr);
    } catch (e) {
      if (e.message && /API key|permission|forbidden/i.test(e.message)) throw e;
      lastErr = e.message || lastErr;
    }

    // عند فشل النموذج المحفوظ نكتشف فورًا قائمة النماذج الحية من Google ونجرّبها
    if (queue.length === 0 && !discovered) {
      discovered = true;
      try {
        const liveModels = await discoverFlashModels(key);
        const fresh = liveModels.filter(m => !tried.has(m));
        queue.push(...fresh);
      } catch (e) {
        lastErr = e.message || lastErr;
      }
    }
  }

  throw new Error(`${lastErr} — افتح «الإعدادات ← مفتاح Gemini ← اختبار الاتصال» للتحقق من النماذج المتاحة.`);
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

export async function scanMedicineFile(file) {
  const blob = await shrinkImageBlob(file, 1400);
  const key = (localStorage.getItem(KEYS.gkey) || '').trim();
  let data;
  if (key) {
    data = await aiJson(BOX_PROMPT, [blob], { temperature: 0 });
    data.qty = 1;
    data.price = parseFloat(String(data.price || '').replace(',', '.')) || 0;
    data.name = data.name || '';
    data.expiry = /^\d{4}-\d{2}$/.test(data.expiry || '') ? data.expiry : '';
  } else {
    if (!window.Tesseract) {
      await loadScriptOnce('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js').catch(() => {});
    }
    if (!window.Tesseract) {
      throw new Error('تعذّر تحميل محرك OCR. أضف مفتاح Gemini أو اتصل بالإنترنت.');
    }
    if (!ocrWorker) ocrWorker = await window.Tesseract.createWorker('fra');
    const result = await ocrWorker.recognize(blob);
    data = parseOcrLabel(result.data?.text || '');
  }

  const fullSrc = await fileToDataUrl(file).catch(() => '');
  const cropped = fullSrc ? await autoCenterCrop(fullSrc) : '';
  data.img = cropped;
  return { data, fullSrc };
}

export async function testGeminiConnection() {
  const key = (localStorage.getItem(KEYS.gkey) || '').trim();
  if (!key) throw new Error('لم تُدخل مفتاح Gemini بعد.');
  const models = await discoverFlashModels(key);
  if (models.length) {
    try { localStorage.setItem(AUTO_MODEL_KEY, models[0]); } catch {}
  }
  return models.slice(0, 12);
}

// أداة قص الصور التفاعلية (سحب، تكبير، تدوير، نسب أبعاد)
export function openImageCropper(openSheet, src, onDone, onCancel) {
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
    const ratioHtml = '<div class="seg">' +
      [[0, 'حر'], [4 / 3, '4:3'], [1, 'مربع'], [3 / 4, '3:4']]
        .map(r => `<button type="button" data-r="${r[0]}" class="${Math.abs((cropAspect || 0) - r[0]) < 0.01 ? 'on' : ''}">${r[1]}</button>`)
        .join('') +
      '</div>';

    openSheet(
      `<h2 style="margin:0 0 6px">ضبط إطار الصورة</h2>
       <div class="msg">اسحب الزوايا لتغيير الإطار، أو داخله لتحريكه، أو استخدم المنزلق للتكبير.</div>
       ${ratioHtml}
       <div id="cv" style="width:${SW}px;height:${SW}px;margin:0 auto;position:relative;overflow:hidden;border-radius:14px;background:#181e1c;touch-action:none">
         <img id="ci" src="${src}" style="position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;width:${IW}px;height:${IH}px;pointer-events:none">
         <div id="rc" style="position:absolute;border:2px solid #fff;box-shadow:0 0 0 999px rgba(0,0,0,.5);box-sizing:border-box;background-image:linear-gradient(rgba(255,255,255,.3) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.3) 1px,transparent 1px);background-size:33.33% 33.33%">
           ${handles.map(h => `<i data-h="${h}" style="position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;left:${hp[h][0] * 100}%;top:${hp[h][1] * 100}%;display:flex;align-items:center;justify-content:center"><b style="width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 0 0 2px rgba(0,0,0,.45)"></b></i>`).join('')}
         </div>
       </div>
       <input type="range" id="zm" min="50" max="400" value="100" style="margin:14px 0;padding:0">
       <div class="row">
         <button type="button" class="btn ghost" id="rt">↻ تدوير</button>
         <button type="button" class="btn" id="ok2">تم</button>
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
      R = { x: cx - w / 2, y: cy - h / 2, w, h };
    };

    (() => {
      const a = cropAspect || 4 / 3;
      let w = IW * 0.9, h = IH * 0.9;
      if (w / h > a) w = h * a;
      else h = w / a;
      R = { x: (IW - w) / 2, y: (IH - h) / 2, w, h };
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
      const rotated = c.toDataURL('image/jpeg', 0.85);
      openImageCropper(openSheet, rotated, onDone, onCancel);
    };
    document.getElementById('ok2').onclick = () => cutImage(src, R.x, R.y, R.w, R.h).then(onDone);
    document.getElementById('cx2').onclick = onCancel;
    draw();
  };
  im.src = src;
}
