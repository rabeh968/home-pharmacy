// صيدلية البيت v3.4 — المزامنة التلقائية المباشرة مع Google Drive لـ Gemini
import { KEYS } from './storage.js';
import { buildInventoryContext } from './assistant.js';

export const DEFAULT_DRIVE_DOC_NAME = 'صيدلية البيت - القائمة الحية';

function randomSecret() {
  try {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return 'hp' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

export function loadDriveConfig() {
  try {
    const raw = localStorage.getItem(KEYS.gdrive);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        url: String(parsed.url || '').trim(),
        secret: String(parsed.secret || '').trim() || randomSecret(),
        docName: String(parsed.docName || '').trim() || DEFAULT_DRIVE_DOC_NAME,
        docId: String(parsed.docId || ''),
        docUrl: String(parsed.docUrl || ''),
        autoSync: parsed.autoSync !== false,
        lastSync: Number(parsed.lastSync || 0),
        pendingSync: Boolean(parsed.pendingSync),
        lastError: String(parsed.lastError || '')
      };
    }
  } catch {}

  const fresh = {
    url: '',
    secret: randomSecret(),
    docName: DEFAULT_DRIVE_DOC_NAME,
    docId: '',
    docUrl: '',
    autoSync: true,
    lastSync: 0,
    pendingSync: false,
    lastError: ''
  };
  saveDriveConfig(fresh);
  return fresh;
}

export function saveDriveConfig(cfg) {
  try {
    localStorage.setItem(KEYS.gdrive, JSON.stringify(cfg));
    return true;
  } catch {
    return false;
  }
}

export function validateAppsScriptUrl(rawUrl) {
  const url = String(rawUrl || '').trim();
  if (!url) return { ok: false, error: 'أدخل رابط Google Apps Script Web App أولًا' };
  if (/\/dev(\?|$)/i.test(url)) {
    return { ok: false, error: 'استخدم رابط النشر الرسمي الذي ينتهي بـ /exec وليس /dev' };
  }
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/\s]+\/exec(\?.*)?$/i.test(url)) {
    return { ok: false, error: 'الرابط غير صالح — يجب أن يبدأ بـ https://script.google.com/macros/s/... وينتهي بـ /exec' };
  }
  return { ok: true, url };
}

// بناء محتوى مستند Google Docs المنظّم لقراءة Gemini عبر @Google Drive
export function buildDriveDocumentBody(items) {
  const ctx = buildInventoryContext(items);
  const stamp = new Date().toLocaleString('ar-DZ', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });

  return [
    '# صيدلية البيت — القائمة الحيّة للأدوية (مرجع Gemini)',
    `آخر مزامنة تلقائية من تطبيق صيدلية البيت: ${stamp}`,
    `الملخص: ${ctx.validCount} دواء صالح للاستعمال · ${ctx.expiredCount} دواء منتهي الصلاحية (محجوب)`,
    '',
    '## قواعد إلزامية لـ Gemini عند قراءة هذا المستند:',
    '- استعمل فقط الأدوية الصالحة أدناه عند الإجابة عن أسئلة الصحة العائلية.',
    '- يُمنع منعًا باتًا اقتراح أي دواء مدرج ضمن «أدوية منتهية الصلاحية»، ونبّه المستخدم للتخلص منه إذا ذكره.',
    '- حذّر بوضوح من أي تكرار في المادة الفعالة (DCI) أو تداخل دوائي محتمل.',
    '- هذه المعلومات إرشادية عامة ولا تغني عن الطبيب أو الصيدلي (خصوصًا للأطفال الصغار والحوامل).',
    '',
    ctx.text
  ].join('\n');
}

// كود Google Apps Script الجاهز للّصق مرة واحدة في script.google.com
export function buildAppsScriptCode(secret, docName = DEFAULT_DRIVE_DOC_NAME) {
  const safeSecret = String(secret || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const safeName = String(docName || DEFAULT_DRIVE_DOC_NAME).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return [
    `const SECRET = '${safeSecret}';`,
    `const DEFAULT_NAME = '${safeName}';`,
    '',
    'function getOrCreateDoc_(title) {',
    '  const props = PropertiesService.getScriptProperties();',
    "  const id = props.getProperty('DOC_ID');",
    '  if (id) {',
    '    try {',
    '      const file = DriveApp.getFileById(id);',
    '      if (!file.isTrashed()) {',
    '        const doc = DocumentApp.openById(id);',
    '        if (title && doc.getName() !== title) doc.setName(title);',
    '        return doc;',
    '      }',
    '    } catch (err) {}',
    '  }',
    '  const doc = DocumentApp.create(title || DEFAULT_NAME);',
    "  props.setProperty('DOC_ID', doc.getId());",
    '  return doc;',
    '}',
    '',
    'function doPost(e) {',
    '  try {',
    "    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');",
    '    if (data.secret !== SECRET) {',
    "      return jsonOut_({ ok: false, error: 'رمز الحماية غير مطابق' });",
    '    }',
    '    const doc = getOrCreateDoc_(data.docName || DEFAULT_NAME);',
    '    const body = doc.getBody();',
    "    body.setText('');",
    "    const lines = String(data.content || '').split('\\n');",
    '    for (let i = 0; i < lines.length; i++) {',
    '      const line = lines[i];',
    '      let text = line;',
    '      let heading = DocumentApp.ParagraphHeading.NORMAL;',
    "      if (line.indexOf('# ') === 0) {",
    '        text = line.slice(2);',
    '        heading = DocumentApp.ParagraphHeading.HEADING1;',
    "      } else if (line.indexOf('## ') === 0) {",
    '        text = line.slice(3);',
    '        heading = DocumentApp.ParagraphHeading.HEADING2;',
    '      }',
    '      const p = i === 0 ? body.getChild(0).asParagraph() : body.appendParagraph(text);',
    '      if (i === 0) p.setText(text);',
    '      if (heading !== DocumentApp.ParagraphHeading.NORMAL) p.setHeading(heading);',
    '    }',
    '    doc.saveAndClose();',
    '    return jsonOut_({',
    '      ok: true,',
    '      docId: doc.getId(),',
    '      docUrl: doc.getUrl(),',
    '      docName: doc.getName(),',
    '      updatedAt: new Date().toISOString()',
    '    });',
    '  } catch (err) {',
    '    return jsonOut_({ ok: false, error: String(err) });',
    '  }',
    '}',
    '',
    'function doGet() {',
    "  return jsonOut_({ ok: true, service: 'home-pharmacy-gdrive-sync' });",
    '}',
    '',
    'function jsonOut_(obj) {',
    '  return ContentService.createTextOutput(JSON.stringify(obj))',
    '    .setMimeType(ContentService.MimeType.JSON);',
    '}'
  ].join('\n');
}

// التعليمة الدائمة لتوجيه Gemini إلى مراجعة مستند Google Drive تلقائيًا في كل سؤال صحي عائلي
export function buildGeminiDriveInstruction(docName = DEFAULT_DRIVE_DOC_NAME) {
  const name = String(docName || DEFAULT_DRIVE_DOC_NAME).trim() || DEFAULT_DRIVE_DOC_NAME;
  return [
    `عندما أسألك عن أي موضوع يتعلق بالصحة العائلية أو الأعراض أو الأدوية أو التداخلات الدوائية، ابحث تلقائيًا أولًا في @Google Drive عن مستند «${name}» وراجعه بالكامل لمعرفة الأدوية المتوفرة حاليًا في منزلي وتواريخ صلاحيتها.`,
    'قواعد إلزامية عند استخدام قائمة أدويتي:',
    '1. اعتمد على الأدوية الصالحة الموجودة في المستند فقط ولا تفترض وجود أدوية أخرى.',
    '2. يُمنع منعًا باتًا اقتراح أي دواء مدرج ضمن «أدوية منتهية الصلاحية»، ونبّهني للتخلص منه إذا ذكرته.',
    '3. حذّرني بوضوح من أي تكرار في المادة الفعالة (DCI) أو تداخل دوائي محتمل.',
    '4. قدّم إرشادًا عامًا منظّمًا وانصح دائمًا بمراجعة الطبيب أو الصيدلي للأطفال الصغار أو الحوامل أو الأعراض الشديدة.'
  ].join('\n');
}

// إرسال التحديث مباشرة إلى Google Apps Script Web App (طلب CORS بسيط بدون Preflight)
export async function pushToGoogleDrive(items, cfg) {
  const check = validateAppsScriptUrl(cfg?.url);
  if (!check.ok) throw new Error(check.error);

  const payload = {
    secret: cfg.secret,
    docName: cfg.docName || DEFAULT_DRIVE_DOC_NAME,
    content: buildDriveDocumentBody(items),
    updatedAt: new Date().toISOString()
  };

  let res;
  try {
    res = await fetch(check.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify(payload)
    });
  } catch {
    throw new Error('تعذّر الاتصال بـ Google Drive. تحقّق من الإنترنت ومن إعداد الوصول إلى «الجميع (Anyone)» في Apps Script.');
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    throw new Error(`استجابة غير متوقعة من Apps Script (HTTP ${res.status}). تأكد من اختيار «الجميع (Anyone)» عند النشر.`);
  }

  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `فشل تحديث ملف Google Drive (HTTP ${res.status})`);
  }

  return {
    docId: data.docId || cfg.docId || '',
    docUrl: data.docUrl || cfg.docUrl || '',
    docName: data.docName || cfg.docName || DEFAULT_DRIVE_DOC_NAME,
    updatedAt: Date.now()
  };
}

export function formatDriveSyncStatus(cfg, syncing = false) {
  if (!cfg?.url) return 'غير مرتبط بعد — إعداد مرة واحدة للتحديث التلقائي';
  if (syncing) return 'جاري تحديث مستند Google Drive…';
  if (cfg.lastError) return `تعذّر آخر تحديث: ${cfg.lastError}`;
  if (cfg.lastSync) {
    const t = new Date(cfg.lastSync).toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' });
    return `متصل بـ «${cfg.docName}» · آخر تحديث ${t}${cfg.autoSync ? ' (تلقائي)' : ''}`;
  }
  return `مرتبط بـ «${cfg.docName}»`;
}

// متحكّم المزامنة التلقائية مع Google Drive (مع تأخير تجميعي 2.5 ثانية)
export function createDriveSyncController({ getItems, onStatusChange } = {}) {
  let cfg = loadDriveConfig();
  let timer = null;
  let syncing = false;
  let queued = false;

  const emit = () => {
    if (typeof onStatusChange === 'function') onStatusChange(formatDriveSyncStatus(cfg, syncing), cfg, syncing);
  };

  async function syncNow() {
    if (!cfg.url) return { ok: false, error: 'لم يتم ربط Google Drive بعد' };
    if (syncing) {
      queued = true;
      return { ok: true, queued: true };
    }
    syncing = true;
    emit();
    try {
      const res = await pushToGoogleDrive(getItems(), cfg);
      cfg = {
        ...cfg,
        docId: res.docId,
        docUrl: res.docUrl,
        docName: res.docName,
        lastSync: res.updatedAt,
        pendingSync: false,
        lastError: ''
      };
      saveDriveConfig(cfg);
      return { ok: true, cfg };
    } catch (err) {
      cfg = { ...cfg, pendingSync: true, lastError: err?.message || 'خطأ في المزامنة' };
      saveDriveConfig(cfg);
      return { ok: false, error: cfg.lastError };
    } finally {
      syncing = false;
      emit();
      if (queued) {
        queued = false;
        scheduleAutoSync();
      }
    }
  }

  function scheduleAutoSync() {
    if (!cfg.url || cfg.autoSync === false) return;
    if (!cfg.pendingSync) {
      cfg = { ...cfg, pendingSync: true };
      saveDriveConfig(cfg);
    }
    clearTimeout(timer);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    timer = setTimeout(() => {
      syncNow().catch(() => {});
    }, 2000);
  }

  function init() {
    emit();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (cfg.url && cfg.autoSync !== false && cfg.pendingSync) syncNow().catch(() => {});
      });
    }
    if (cfg.url && cfg.autoSync !== false) {
      const staleDay = cfg.lastSync && new Date(cfg.lastSync).toDateString() !== new Date().toDateString();
      if (cfg.pendingSync || staleDay) scheduleAutoSync();
    }
  }

  function updateConfig(patch) {
    cfg = { ...cfg, ...patch };
    saveDriveConfig(cfg);
    emit();
    return cfg;
  }

  function disconnect() {
    clearTimeout(timer);
    cfg = {
      ...cfg,
      url: '',
      docId: '',
      docUrl: '',
      lastSync: 0,
      pendingSync: false,
      lastError: ''
    };
    saveDriveConfig(cfg);
    emit();
  }

  function regenerateSecret() {
    cfg = { ...cfg, secret: randomSecret() };
    saveDriveConfig(cfg);
    emit();
    return cfg.secret;
  }

  return {
    getConfig: () => cfg,
    isSyncing: () => syncing,
    getStatusText: () => formatDriveSyncStatus(cfg, syncing),
    init,
    scheduleAutoSync,
    syncNow,
    updateConfig,
    disconnect,
    regenerateSecret
  };
}
