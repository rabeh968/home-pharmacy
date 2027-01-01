// صيدلية البيت v3 — المتحكم الرئيسي للتطبيق
import {
  DEFAULT_AVATAR_URL,
  KEYS,
  decryptBackup,
  downloadFile,
  encryptBackup,
  loadAvatar,
  loadClsMap,
  loadGlass,
  loadItems,
  loadSecurity,
  loadSnap,
  loadTheme,
  sanitizeMedItem,
  saveAvatar,
  saveClsMap,
  saveGlass,
  saveSecurity,
  saveTheme
} from './storage.js';
import { getAiLangName, getLang, initI18nObserver, setLang, tr } from './i18n.js';
import {
  GROUPS,
  ckey,
  classifyMed,
  computeExpiryBuckets,
  computeLocationBreakdown,
  computeShoppingList,
  computeSummary,
  esc,
  findMatchingItem,
  fmtExpiry,
  fnum,
  getDuplicateDciGroups,
  getDuplicatesOf,
  getStatus,
  norm,
  rxMatch,
  rxStatus,
  uniqueFieldValues
} from './meds.js';
import { drawExpiryChart, renderMeters } from './charts.js';
import { applyShareLink, buildShareLink, createSyncController, getSavedSyncConfig } from './sync.js';
import {
  RX_PROMPT,
  aiJson,
  fileToDataUrl,
  getCropAspect,
  openImageCropper,
  scanMedicineFile,
  setCropAspect,
  shrinkImageBlob,
  testGeminiConnection
} from './scanner.js';
import {
  QUICK_PROMPTS,
  askFamilyAssistant,
  buildGeminiMemoryPrompt,
  buildInventoryContext,
  clearChatHistory,
  downloadGeminiMarkdown,
  formatAssistantHtml,
  loadChatHistory,
  saveChatHistory
} from './assistant.js';
import {
  DEFAULT_DRIVE_DOC_NAME,
  buildAppsScriptCode,
  buildGeminiDriveInstruction,
  createDriveSyncController,
  validateAppsScriptUrl
} from './gdrive.js';
import { buildInventoryPdf, exportCalendarIcs } from './export.js';
import { initLockController } from './lock.js';

export const APP_VERSION = 'v3.8';
const $ = id => document.getElementById(id);

let items = loadItems();
const snap = loadSnap();
let avatarSrc = loadAvatar();
const securityState = loadSecurity();
let theme = loadTheme();
let glassOn = loadGlass();

let activeTab = 'pharmacy';
let statusFilter = 'all'; // 'all' | 'expired' | 'soon' | 'valid'
let sortMode = 'expiry';  // 'expiry' | 'name' | 'value' | 'qty'

let scanMode = 'add';
let editingItem = null;
let formIsRem = false;
let currentFormImg = '';
let currentFullSrc = '';
let pendingImageCb = null;
let currentRxList = [];
let chatHistory = loadChatHistory();
let chatBusy = false;

// ---------- Toast مع دعم التراجع ----------
let toastTimer = null;
let undoFn = null;

function showToast(msg, { undo = null, duration = 3600 } = {}) {
  const el = $('toast');
  $('toastMsg').textContent = tr(msg);
  undoFn = undo;
  $('toastAction').hidden = !undo;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    undoFn = null;
  }, duration);
}

$('toastAction').addEventListener('click', () => {
  if (typeof undoFn === 'function') {
    const fn = undoFn;
    undoFn = null;
    $('toast').classList.remove('show');
    fn();
  }
});

// ---------- النافذة السفلية الموحدة ----------
function openSheet(html) {
  $('pane').innerHTML = html;
  $('sheet').classList.add('show');
}

function closeSheet() {
  $('sheet').classList.remove('show');
  editingItem = null;
}

$('sheet').addEventListener('pointerdown', e => {
  if (e.target === $('sheet')) closeSheet();
});

// ---------- المزامنة العائلية ومزامنة Google Drive ----------
const driveSyncCtrl = createDriveSyncController({
  getItems: () => items,
  onStatusChange: statusText => {
    const sub = $('driveSyncSettingsSub');
    if (sub) sub.textContent = statusText;
    const modalStatus = $('gdLiveStatus');
    if (modalStatus) modalStatus.textContent = statusText;
  }
});

const syncCtrl = createSyncController({
  getItems: () => items,
  setItems: next => { items = next; },
  getSnap: () => snap,
  onRemoteUpdate: () => {
    renderAll();
    driveSyncCtrl.scheduleAutoSync();
  },
  onStatusChange: statusText => {
    const line = $('syncStatusLine');
    const sub = $('syncSettingsSub');
    if (line) line.textContent = statusText;
    if (sub) sub.textContent = statusText;
  }
});

function persist() {
  syncCtrl.onLocalSave();
  driveSyncCtrl.scheduleAutoSync();
}

// ---------- السمة والمظهر ----------
function applyTheme() {
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.classList.toggle('glass', glassOn);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f1714' : '#14795c');
  if ($('themeSwitch')) $('themeSwitch').checked = theme === 'dark';
  if ($('glassSwitch')) $('glassSwitch').checked = glassOn;
}

function renderAvatar() {
  const btn = $('avatarBtn');
  btn.innerHTML = avatarSrc ? `<img src="${avatarSrc}" alt="صورة الصيدلية">` : '<span>👤</span>';
}

// ---------- التنقل بين التبويبات ----------
function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.dataset.panel === tab));
  document.querySelectorAll('.nav-item').forEach(btn => {
    const act = btn.dataset.tab === tab;
    btn.classList.toggle('active', act);
    btn.setAttribute('aria-current', act ? 'page' : 'false');
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (tab === 'assistant') renderAssistant();
  if (tab === 'insights') renderInsights();
  if (tab === 'settings') renderSettings();
}

// ---------- التبويب 1: الصيدلية (المخزون) ----------
function fillDropdownFilters() {
  const locs = uniqueFieldValues(items, 'loc');
  const whos = uniqueFieldValues(items, 'who');
  const fLoc = $('fLoc');
  const fWho = $('fWho');
  const prevLoc = fLoc.value;
  const prevWho = fWho.value;

  fLoc.innerHTML = '<option value="">كل الأماكن</option>' + locs.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  fWho.innerHTML = '<option value="">كل الأفراد</option>' + whos.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');

  fLoc.value = locs.includes(prevLoc) ? prevLoc : '';
  fWho.value = whos.includes(prevWho) ? prevWho : '';
  $('filterRow').hidden = !locs.length && !whos.length;
}

function renderPharmacy() {
  const sum = computeSummary(items);
  $('cR').textContent = sum.expiredQty;
  $('cO').textContent = sum.soonQty;
  $('cG').textContent = sum.validQty;

  $('kpiExpired').classList.toggle('active', statusFilter === 'expired');
  $('kpiSoon').classList.toggle('active', statusFilter === 'soon');
  $('kpiValid').classList.toggle('active', statusFilter === 'valid');

  $('valSummary').innerHTML = sum.totalValue
    ? `💰 قيمة الأدوية: <bdi>${fnum(sum.totalValue)} دج</bdi>${sum.expiredValue ? ` · منتهية: <bdi>${fnum(sum.expiredValue)} دج</bdi>` : ''}`
    : `${items.length} دواء (${sum.totalBoxes} علبة)`;

  // مركز التنبيهات الذكية (موحّد، مضغوط، بدون تكرار، وقابل للطي)
  const dupGroups = getDuplicateDciGroups(items);
  const rows = [];
  const summaryPills = [];

  if (sum.expiredItems.length) {
    summaryPills.push(`<span class="badge b-r">${sum.expiredItems.length} منتهية</span>`);
    rows.push(`
      <div class="al-row s-r">
        <div class="al-row-head">
          <span class="al-row-title">⛔ منتهية الصلاحية</span>
          <span class="badge b-r">${sum.expiredItems.length}</span>
        </div>
        <div class="al-chips">
          ${sum.expiredItems.map(x => `<button type="button" class="al-chip danger" data-alert-med="${esc(x.id)}"><bdi>${esc(x.name)}</bdi><small>منذ ${x.days}ي</small></button>`).join('')}
        </div>
      </div>
    `);
  }

  if (sum.soonItems.length) {
    summaryPills.push(`<span class="badge b-o">${sum.soonItems.length} قريبة الانتهاء</span>`);
    rows.push(`
      <div class="al-row s-o">
        <div class="al-row-head">
          <span class="al-row-title">⏳ تنتهي قريبًا</span>
          <span class="badge b-o">${sum.soonItems.length}</span>
        </div>
        <div class="al-chips">
          ${sum.soonItems.map(x => `<button type="button" class="al-chip warn" data-alert-med="${esc(x.id)}"><bdi>${esc(x.name)}</bdi><small>${x.days}ي</small></button>`).join('')}
        </div>
      </div>
    `);
  }

  if (dupGroups.length) {
    summaryPills.push(`<span class="badge b-o">${dupGroups.length} تكرار مادة فعالة</span>`);
    rows.push(`
      <div class="al-row s-o">
        <div class="al-row-head">
          <span class="al-row-title">🔁 تكرار المادة الفعالة</span>
          <span class="badge b-o">${dupGroups.length}</span>
        </div>
        ${dupGroups.map(dup => `
          <div class="al-dci-group">
            <span class="al-dci-label">${esc(dup.dci)}</span>
            ${dup.meds.map(m => `<button type="button" class="al-chip" data-alert-med="${esc(m.id)}"><bdi>${esc(m.name)}</bdi></button>`).join('')}
          </div>
        `).join('')}
        <div class="al-note">لا تجمع بين أدوية نفس المادة الفعالة في اليوم نفسه دون استشارة الصيدلي.</div>
      </div>
    `);
  }

  let alertsCollapsed = false;
  try { alertsCollapsed = sessionStorage.getItem('meds-al-collapsed') === '1'; } catch {}
  $('alertsWrap').innerHTML = rows.length ? `
    <section class="alerts-hub${alertsCollapsed ? ' collapsed' : ''}" id="alertsHub">
      <button type="button" class="alerts-hub-head" id="alertsToggleBtn" aria-expanded="${!alertsCollapsed}">
        <span class="alerts-hub-title">
          <span>🔔 تنبيهات ذكية</span>
          <span class="alerts-hub-pills">${summaryPills.join('')}</span>
        </span>
        <span class="alerts-chevron" aria-hidden="true">▲</span>
      </button>
      <div class="alerts-hub-body">${rows.join('')}</div>
    </section>
  ` : '';

  fillDropdownFilters();

  // التصفية والبحث والفرز
  const q = norm($('srch').value);
  const locVal = $('fLoc').value;
  const whoVal = $('fWho').value;

  let filtered = items.filter(it => {
    const st = getStatus(it.expiry).code;
    if (statusFilter === 'expired' && st !== 'expired') return false;
    if (statusFilter === 'soon' && st !== 'soon') return false;
    if (statusFilter === 'valid' && st !== 'valid' && st !== 'unknown') return false;
    if (locVal && it.loc !== locVal) return false;
    if (whoVal && it.who !== whoVal) return false;
    if (q) {
      const c = classifyMed(it);
      const hay = norm(`${it.name}${it.dci}${it.loc}${it.who}${c?.u || ''}${c?.g || ''}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sortMode === 'name') return String(a.name || '').localeCompare(String(b.name || ''), 'ar');
    if (sortMode === 'value') return ((b.price || 0) * (b.qty || 1)) - ((a.price || 0) * (a.qty || 1));
    if (sortMode === 'qty') return (a.qty || 1) - (b.qty || 1);
    return String(a.expiry || '9999-99').localeCompare(String(b.expiry || '9999-99'));
  });

  const listEl = $('medList');
  if (!filtered.length) {
    listEl.innerHTML = items.length
      ? '<div class="empty">لا توجد أدوية مطابقة للتصفية الحالية.</div>'
      : '<div class="empty">لا توجد أدوية بعد.<br>اضغط زر (+) في الأعلى أو انتقل إلى «المسح والوصفة» لإضافة أول دواء.</div>';
    return;
  }

  listEl.innerHTML = filtered.map(it => {
    const st = getStatus(it.expiry);
    const c = classifyMed(it);
    const dups = getDuplicatesOf(items, it);
    const thumb = it.img
      ? `<img class="th" data-a="v" data-id="${esc(it.id)}" src="${it.img}" alt="${esc(it.name)}">`
      : `<div class="th ph" data-a="i" data-id="${esc(it.id)}" title="إضافة صورة">📷</div>`;
    const meta = [it.loc ? `📍 ${esc(it.loc)}` : '', it.who ? `👤 ${esc(it.who)}` : '', it.price ? `💰 ${fnum(it.price)} دج` : '']
      .filter(Boolean).join(' · ');

    return `<article class="med-card">
      ${thumb}
      <div class="med-body" data-a="e" data-id="${esc(it.id)}">
        <div class="med-name"><bdi>${esc(it.name)}${it.dosage ? ' ' + esc(it.dosage) : ''}</bdi></div>
        ${(it.dci || it.form) ? `<div class="med-sub"><bdi>${esc([it.dci, it.form].filter(Boolean).join(' · '))}</bdi></div>` : ''}
        ${c ? `<div class="med-use"><bdi>${esc(c.u)}</bdi></div>` : ''}
        <div class="med-sub">الصلاحية: <bdi>${fmtExpiry(it.expiry)}</bdi>${it.lot ? ` · Lot <bdi>${esc(it.lot)}</bdi>` : ''}</div>
        ${meta ? `<div class="med-sub"><bdi>${meta}</bdi></div>` : ''}
        ${dups.length ? `<div class="med-dup">🔁 نفس المادة الفعالة أيضاً في: <bdi>${esc(dups.map(o => o.name).join('، '))}</bdi></div>` : ''}
        <div class="med-badges">
          <span class="badge ${st.cls}">${esc(st.label)}</span>
          ${c ? `<span class="badge b-n">${esc(c.g)}</span>` : ''}
        </div>
      </div>
      <div class="qty-box">
        <button type="button" class="qty-btn" data-a="p" data-id="${esc(it.id)}" aria-label="زيادة">+</button>
        <span class="qty-val">${it.qty || 1}</span>
        <button type="button" class="qty-btn" data-a="m" data-id="${esc(it.id)}" aria-label="إنقاص">−</button>
      </div>
    </article>`;
  }).join('');
}

// ---------- التبويب 3: التحليلات والتصنيف والنواقص ----------
function renderInsights() {
  drawExpiryChart($('expiryChart'), computeExpiryBuckets(items));

  const sum = computeSummary(items);
  $('insTotalVal').textContent = `${fnum(sum.totalValue)} دج`;
  $('insSoonVal').textContent = `${fnum(sum.soonValue)} دج`;
  $('insExpVal').textContent = `${fnum(sum.expiredValue)} دج`;

  // قائمة النواقص للتسوق
  const shop = computeShoppingList(items);
  const shopUl = $('shoppingList');
  $('copyShoppingBtn').hidden = !shop.length;
  if (!shop.length) {
    shopUl.innerHTML = '<li class="empty" style="padding:14px">لا توجد نواقص أو أدوية منتهية حاليًا.</li>';
  } else {
    shopUl.innerHTML = shop.map(s => `
      <li class="shop-item">
        <span><bdi><b>${esc(s.label)}</b></bdi></span>
        <span class="badge ${s.cls}">${esc(s.reason)}</span>
      </li>
    `).join('');
  }

  // توزيع أماكن التخزين
  renderMeters($('locationMeters'), computeLocationBreakdown(items), 'أضف «مكان التخزين» للأدوية ليظهر التوزيع هنا.');

  // التصنيف العلاجي للأدوية
  const byGroup = {};
  const unclassified = [];
  for (const it of items) {
    const c = classifyMed(it);
    if (!c) { unclassified.push(it); continue; }
    (byGroup[c.g] = byGroup[c.g] || []).push({ it, c });
  }

  const orderedGroups = [...GROUPS, ...Object.keys(byGroup).filter(g => !GROUPS.includes(g))];
  let catHtml = '';
  for (const g of orderedGroups) {
    if (!byGroup[g]?.length) continue;
    catHtml += `<div class="cat-group">
      <div class="cat-group-title"><span>${esc(g)}</span><span class="badge b-n">${byGroup[g].length}</span></div>
      ${byGroup[g].map(({ it, c }) => {
        const st = getStatus(it.expiry);
        return `<div class="med-card" style="padding:10px 12px">
          <div class="med-body" data-edit-id="${esc(it.id)}">
            <div class="med-name"><bdi>${esc(it.name)}${it.dosage ? ' ' + esc(it.dosage) : ''}</bdi></div>
            <div class="med-use">${esc(c.u)}</div>
            <div class="med-dup">⚠️ ${esc(c.c)}</div>
            <div class="med-badges"><span class="badge ${st.cls}">${esc(st.label)}</span></div>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  if (unclassified.length) {
    catHtml += `<div class="cat-group">
      <div class="cat-group-title"><span>غير مصنّف</span><span class="badge b-n">${unclassified.length}</span></div>
      <p class="muted"><bdi>${esc(unclassified.map(i => i.name).join('، '))}</bdi></p>
      <button type="button" class="btn block" id="aiClassifyBtn">🧠 تصنيف بالذكاء الاصطناعي (${unclassified.length})</button>
    </div>`;
  }

  $('categoriesWrap').innerHTML = catHtml || '<p class="empty">أضف أدوية ليتم تصنيفها تلقائيًا حسب الاستعمال الشائع.</p>';

  const aiBtn = $('aiClassifyBtn');
  if (aiBtn) {
    aiBtn.onclick = async () => {
      aiBtn.disabled = true;
      aiBtn.textContent = 'جاري التصنيف…';
      try {
        const prompt = `صنّف هذه الأدوية حسب الاستعمال الشائع:\n${unclassified.map(i => `${i.name}${i.dosage ? ' ' + i.dosage : ''} (${i.dci || ''})`).join('\n')}\nأعد JSON مصفوفة فقط [{"name":"","g":"واحدة بالضبط من: ${GROUPS.join(' | ')}","u":"الاستعمال الشائع باختصار","c":"أهم تحذير باختصار"}] بـ${getAiLangName()} وبدون جرعات.`;
        const res = await aiJson(prompt);
        const arr = Array.isArray(res) ? res : (res?.items || res?.medicines || res?.result || []);
        const map = loadClsMap();
        unclassified.forEach((it, idx) => {
          const found = arr.find(y => norm(y.name) === norm(it.name)) || arr[idx];
          if (found && found.g) map[ckey(it)] = { g: found.g, u: found.u || '', c: found.c || '' };
        });
        saveClsMap(map);
        renderAll();
        showToast('تم تصنيف الأدوية بنجاح');
      } catch (err) {
        aiBtn.disabled = false;
        aiBtn.textContent = `🧠 تصنيف بالذكاء الاصطناعي (${unclassified.length})`;
        showToast(err.message || 'تعذّر التصنيف');
      }
    };
  }
}

// ---------- التبويب 4: الإعدادات ----------
function renderSettings() {
  const hasKey = Boolean((localStorage.getItem(KEYS.gkey) || '').trim());
  const model = localStorage.getItem(KEYS.gmodel) || localStorage.getItem('meds-auto-gmodel') || 'تلقائي';
  $('geminiStatusText').textContent = hasKey ? `مفعّل (${model})` : 'غير مضبوط — يعتمد حاليًا على OCR المحلي';
  if ($('driveSyncSettingsSub')) $('driveSyncSettingsSub').textContent = driveSyncCtrl.getStatusText();
  $('autoLockSwitch').checked = securityState.autoLock !== false;
  $('langSelect').value = getLang();
}

function renderAll() {
  renderPharmacy();
  updateChatContextBadge();
  if (activeTab === 'assistant') renderAssistant();
  if (activeTab === 'insights') renderInsights();
  if (activeTab === 'settings') renderSettings();
}

// ---------- نموذج إضافة / تعديل / إزالة دواء ----------
function buildDatalists() {
  const lang = getLang();
  const presets = lang === 'fr'
    ? ['Réfrigérateur', 'Placard cuisine', 'Trousse de secours', 'Chambre', 'Sac de voyage']
    : lang === 'en'
      ? ['Fridge', 'Kitchen cabinet', 'First-aid kit', 'Bedroom', 'Travel bag']
      : ['ثلاجة', 'خزانة المطبخ', 'حقيبة الإسعاف', 'غرفة النوم', 'حقيبة السفر'];
  const locs = [...new Set([...presets, ...uniqueFieldValues(items, 'loc')])];
  const whos = uniqueFieldValues(items, 'who');
  return `<datalist id="dlLo">${locs.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` +
    `<datalist id="dlWh">${whos.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
}

function openMedForm(data = {}, isRem = false) {
  currentFormImg = data.img || '';
  formIsRem = isRem;
  const title = editingItem ? 'تعديل بيانات الدواء' : isRem ? 'إزالة دواء' : 'تأكيد بيانات الدواء';

  openSheet(`
    <h2 style="margin:0 0 6px;font-size:1.15rem">${title}</h2>
    <div class="msg" id="fm"></div>
    <div class="row" style="align-items:center">
      <div style="flex:none">
        ${currentFormImg ? `<img id="fImg" class="th" src="${currentFormImg}" alt="صورة">` : '<div id="fImg" class="th ph">📷</div>'}
      </div>
      <div style="display:grid;gap:6px">
        <button type="button" class="btn ghost sm block" id="fP">📷 تغيير / اختيار صورة</button>
        ${(currentFullSrc || currentFormImg) ? '<button type="button" class="btn ghost sm block" id="fC">✂︎ قص وتعديل الحواف</button>' : ''}
        ${currentFormImg ? '<button type="button" class="btn danger sm block" id="fDelImg">حذف الصورة</button>' : ''}
      </div>
    </div>
    <label for="fN">اسم الدواء</label>
    <input type="text" id="fN" value="${esc(data.name || '')}" placeholder="مثال: Doliprane">
    <div class="row">
      <div><label for="fD">المادة الفعالة</label><input type="text" id="fD" value="${esc(data.dci || '')}"></div>
      <div><label for="fG">الجرعة</label><input type="text" id="fG" value="${esc(data.dosage || '')}" placeholder="500 mg"></div>
    </div>
    <div class="row">
      <div><label for="fF">الشكل</label><input type="text" id="fF" value="${esc(data.form || '')}" placeholder="comprimé"></div>
      <div><label for="fL">رقم الدفعة (Lot)</label><input type="text" id="fL" value="${esc(data.lot || '')}"></div>
    </div>
    <div class="row">
      <div><label for="fE">تاريخ الانتهاء</label><input type="month" id="fE" value="${esc(data.expiry || '')}"></div>
      <div><label for="fQ">عدد العلب</label><input type="number" min="1" id="fQ" value="${data.qty || 1}"></div>
    </div>
    <div class="row">
      <div><label for="fPr">السعر (دج)</label><input type="number" min="0" step="0.01" id="fPr" value="${data.price || ''}"></div>
      <div><label for="fLo">مكان التخزين</label><input type="text" id="fLo" list="dlLo" value="${esc(data.loc || '')}"></div>
    </div>
    <label for="fWh">الفرد (لمن الدواء)</label>
    <input type="text" id="fWh" list="dlWh" value="${esc(data.who || '')}">
    ${buildDatalists()}
    <div class="btn-row" style="margin-top:16px">
      <button type="button" class="btn" id="okBtn" style="flex:1">${editingItem ? 'حفظ' : isRem ? 'إزالة' : 'إضافة'}</button>
      <button type="button" class="btn ghost" id="cxBtn">إلغاء</button>
      ${editingItem ? '<button type="button" class="btn danger" id="dlBtn">حذف</button>' : ''}
    </div>
  `);

  const readForm = () => ({
    name: $('fN').value.trim(),
    dci: $('fD').value.trim(),
    dosage: $('fG').value.trim(),
    form: $('fF').value.trim(),
    lot: $('fL').value.trim(),
    expiry: $('fE').value,
    qty: Math.max(1, parseInt($('fQ').value, 10) || 1),
    img: currentFormImg,
    price: Math.max(0, parseFloat($('fPr').value) || 0),
    loc: $('fLo').value.trim(),
    who: $('fWh').value.trim()
  });

  const reCrop = () => {
    const draft = readForm();
    const srcToCrop = currentFullSrc || currentFormImg;
    if (!srcToCrop) return;
    openImageCropper(
      openSheet,
      srcToCrop,
      cropped => { draft.img = cropped; currentFullSrc = cropped; openMedForm(draft, formIsRem); },
      () => openMedForm(draft, formIsRem),
      { initialAspect: 0 }
    );
  };

  $('cxBtn').onclick = closeSheet;
  $('fP').onclick = () => {
    pendingImageCb = url => { currentFullSrc = url; reCrop(); };
    $('imgf').value = '';
    $('imgf').click();
  };
  if ($('fC')) $('fC').onclick = reCrop;
  if ($('fDelImg')) {
    $('fDelImg').onclick = () => {
      const draft = readForm();
      draft.img = '';
      currentFormImg = '';
      currentFullSrc = '';
      openMedForm(draft, formIsRem);
    };
  }

  if ($('dlBtn')) {
    $('dlBtn').onclick = () => {
      const target = editingItem;
      const prev = [...items];
      items = items.filter(i => i !== target);
      persist();
      closeSheet();
      renderAll();
      showToast(`تم حذف ${target.name}`, {
        undo: () => { items = prev; persist(); renderAll(); showToast('تم استرجاع الدواء'); }
      });
    };
  }

  $('okBtn').onclick = () => {
    const d = readForm();
    if (!d.name) {
      $('fm').textContent = 'أدخل اسم الدواء';
      $('fm').className = 'msg err';
      $('fN').focus();
      return;
    }

    if (editingItem) {
      Object.assign(editingItem, d);
      persist();
      closeSheet();
      renderAll();
      showToast('تم حفظ التعديلات');
      return;
    }

    if (isRem) {
      const found = findMatchingItem(items, d);
      if (!found) {
        $('fm').textContent = 'هذا الدواء غير موجود في القائمة';
        $('fm').className = 'msg err';
        return;
      }
      const prev = items.map(x => ({ ...x }));
      found.qty -= d.qty;
      if (found.qty <= 0) items = items.filter(i => i !== found);
      persist();
      closeSheet();
      renderAll();
      showToast(`تمت إزالة ${found.name}`, {
        undo: () => { items = prev; persist(); renderAll(); }
      });
      return;
    }

    // إضافة أو دمج مع علبة مطابقة بنفس الجرعة وتاريخ الانتهاء
    const existing = items.find(
      i => norm(i.name) === norm(d.name) && norm(i.dosage) === norm(d.dosage) && i.expiry === d.expiry
    );
    if (existing) {
      existing.qty += d.qty;
      if (d.img && !existing.img) existing.img = d.img;
      if (d.price && !existing.price) existing.price = d.price;
      if (d.loc && !existing.loc) existing.loc = d.loc;
      if (d.who && !existing.who) existing.who = d.who;
    } else {
      items.push({ ...d, id: `m${Date.now()}${Math.floor(Math.random() * 999)}`, ts: Date.now() });
    }
    persist();
    closeSheet();
    renderAll();
    showToast(`تمت إضافة ${d.name}`);
  };
}

function openManualAdd() {
  editingItem = null;
  currentFullSrc = '';
  openMedForm({}, false);
}

// ---------- المسح الضوئي لعلبة الدواء ----------
async function handleScanBox(file) {
  openSheet('<h2 style="margin:0 0 6px">جاري قراءة الملصق…</h2><div class="msg" id="scanStageMsg">جاري ضغط وتجهيز الصورة…</div>');
  try {
    const { data, fullSrc, elapsedMs } = await scanMedicineFile(file, {
      onStage: txt => {
        const el = $('scanStageMsg');
        if (el) el.textContent = txt;
      }
    });
    editingItem = null;
    currentFullSrc = fullSrc;
    openMedForm(data, scanMode === 'rem');
    if (!data.expiry || !data.name) {
      $('fm').textContent = 'راجع الحقول وأكمل ما لم يقرأه التطبيق.';
      $('fm').className = 'msg err';
    } else if (elapsedMs) {
      $('fm').textContent = `⚡ تمت القراءة خلال ${(elapsedMs / 1000).toFixed(1)} ثانية`;
      $('fm').className = 'msg';
    }
  } catch (err) {
    openSheet(`
      <h2 style="margin:0 0 6px">تعذّرت القراءة</h2>
      <div class="msg err">${esc(err.message || 'خطأ غير متوقع')}</div>
      <div class="btn-row">
        <button type="button" class="btn" id="mnBtn">إدخال يدوي</button>
        <button type="button" class="btn ghost" id="cxBtn">إغلاق</button>
      </div>
    `);
    $('cxBtn').onclick = closeSheet;
    $('mnBtn').onclick = openManualAdd;
  }
}

// ---------- مسح الوصفة الطبية (Ordonnance) ----------
function paintRxResults() {
  let okCount = 0;
  const missing = [];
  currentRxList.forEach((p, idx) => {
    const [clsName, label] = rxStatus(items, p);
    const m = rxMatch(items, p);
    if (m && !m.expired) okCount++;
    else missing.push(p.name + (p.dosage ? ' ' + p.dosage : ''));
    const el = $('rs' + idx);
    if (el) el.innerHTML = `<span class="badge ${clsName}" style="white-space:normal;line-height:1.5">${esc(label)}</span>`;
  });

  const banner = $('rxs');
  banner.className = `al ${missing.length ? 's-o' : 's-g'}`;
  banner.innerHTML = missing.length
    ? `لديك ${okCount} من ${currentRxList.length}. ناقص أو منتهي: <bdi>${esc(missing.join('، '))}</bdi>`
    : `✅ كل أدوية الوصفة متوفرة عندك (${currentRxList.length})`;
  banner.dataset.miss = missing.join('\n');
}

function showRxSheet() {
  const cards = currentRxList.map((p, i) => `
    <div class="card" style="padding:12px;margin:8px 0">
      <input type="text" data-rx-idx="${i}" value="${esc(p.name)}" style="font-weight:700">
      <div class="med-sub" style="margin-top:4px">${esc([p.dosage, p.form].filter(Boolean).join(' · '))}</div>
      ${p.instructions ? `<div class="med-sub">📝 ${esc(p.instructions)}</div>` : ''}
      ${p.uncertain ? '<div class="med-dup">⚠️ القراءة غير مؤكدة — راجع الاسم</div>' : ''}
      <div id="rs${i}" style="margin-top:6px"></div>
    </div>
  `).join('');

  openSheet(`
    <h2 style="margin:0 0 4px">📋 نتيجة مسح الوصفة</h2>
    <div class="msg">راجع الأسماء وصحّح أي قراءة خاطئة. هذه ليست استشارة طبية، لا تغيّر الدواء دون الصيدلي أو الطبيب.</div>
    <div id="rxs" class="al" style="margin:8px 0"></div>
    ${cards}
    <div class="btn-row">
      <button type="button" class="btn" id="rxcBtn" style="flex:1">نسخ / مشاركة الناقص</button>
      <button type="button" class="btn ghost" id="cxBtn">إغلاق</button>
    </div>
  `);

  $('cxBtn').onclick = closeSheet;
  document.querySelectorAll('#pane input[data-rx-idx]').forEach(inp => {
    inp.oninput = () => { currentRxList[Number(inp.dataset.rxIdx)].name = inp.value; paintRxResults(); };
  });
  $('rxcBtn').onclick = () => {
    const list = ($('rxs').dataset.miss || '').split('\n').filter(Boolean);
    if (!list.length) { showToast('كل أدوية الوصفة متوفرة'); return; }
    shareOrCopyText('أدوية ناقصة:\n- ' + list.join('\n- '), 'تم نسخ قائمة النواقص');
  };
  paintRxResults();
}

async function handleScanRx(files) {
  const picks = Array.from(files).slice(0, 3);
  if (!picks.length) return;
  openSheet('<h2 style="margin:0 0 6px">جاري قراءة الوصفة…</h2><div class="msg">قد يستغرق ذلك لحظات.</div>');
  try {
    const blobs = [];
    for (const f of picks) blobs.push(await shrinkImageBlob(f, 1400));
    const res = await aiJson(RX_PROMPT, blobs);
    const arr = Array.isArray(res) ? res : (res?.items || res?.medicines || []);
    currentRxList = arr
      .filter(x => x && x.name)
      .map(x => ({
        name: String(x.name),
        dci: x.dci || '',
        dosage: x.dosage || '',
        form: x.form || '',
        instructions: x.instructions || '',
        uncertain: Boolean(x.uncertain)
      }));
    if (!currentRxList.length) {
      openSheet('<h2 style="margin:0 0 6px">لم يُعثر على أدوية في الصورة</h2><div class="msg">صوّر الوصفة بوضوح وإضاءة جيدة وجرّب مجددًا.</div><div class="btn-row"><button type="button" class="btn ghost block" id="cxBtn">إغلاق</button></div>');
      $('cxBtn').onclick = closeSheet;
      return;
    }
    showRxSheet();
  } catch (err) {
    openSheet(`<h2 style="margin:0 0 6px">تعذّرت قراءة الوصفة</h2><div class="msg err">${esc(err.message || '')}</div><div class="btn-row"><button type="button" class="btn ghost block" id="cxBtn">إغلاق</button></div>`);
    $('cxBtn').onclick = closeSheet;
  }
}

// ---------- المستشار الصحي العائلي (محادثة Gemini + جسر الربط مع تطبيق Gemini الرسمي) ----------
function updateChatContextBadge() {
  const badge = $('chatContextBadge');
  if (!badge) return;
  const ctx = buildInventoryContext(items);
  if (!items.length) {
    badge.className = 'badge b-n';
    badge.textContent = 'صيدليتك فارغة حاليًا';
  } else {
    badge.className = 'badge b-g';
    badge.textContent = `متصل تلقائيًا بـ ${ctx.validCount} دواء صالح` +
      (ctx.expiredCount ? ` · ${ctx.expiredCount} منتهي محجوب` : '');
  }
}

function renderAssistant() {
  updateChatContextBadge();

  const chipsEl = $('chatQuickChips');
  if (chipsEl && !chipsEl.childElementCount) {
    chipsEl.innerHTML = QUICK_PROMPTS.map(q =>
      `<button type="button" class="chat-chip" data-q="${esc(q)}">${esc(q)}</button>`
    ).join('');
  }

  const box = $('chatMessages');
  if (!box) return;

  const hasKey = Boolean((localStorage.getItem(KEYS.gkey) || '').trim());
  const parts = [];

  if (!chatHistory.length && !chatBusy) {
    const ctx = buildInventoryContext(items);
    const intro = items.length
      ? `مرحبًا بك في **المستشار الصحي العائلي** 🩺\nأطّلع حاليًا على **${ctx.validCount} دواء صالح** في صيدلية بيتك${ctx.expiredCount ? ` (مع حجب **${ctx.expiredCount}** منتهي الصلاحية تلقائيًا)` : ''}. اسألني عن الأعراض أو التداخلات الدوائية أو أنسب دواء متوفر لديك.`
      : 'مرحبًا بك في **المستشار الصحي العائلي** 🩺\nأضف أدويتك أولًا إلى «الصيدلية»، وسأطّلع عليها تلقائيًا في كل محادثة صحية عائلية.';
    parts.push(`<div class="chat-bubble model">${formatAssistantHtml(intro)}${!hasKey ? '<div style="margin-top:8px"><button type="button" class="btn ghost sm" data-open-gemini-key="1">🔑 إضافة مفتاح Gemini لتفعيل المحادثة الكاملة</button></div>' : ''}</div>`);
  } else {
    for (const m of chatHistory) {
      if (m.role === 'user') {
        parts.push(`<div class="chat-bubble user">${esc(m.text)}</div>`);
      } else {
        parts.push(
          `<div class="chat-bubble model">${formatAssistantHtml(m.text)}${m.model ? `<div class="chat-meta">✨ ${esc(m.model)}</div>` : ''}</div>`
        );
      }
    }
  }

  if (chatBusy) {
    parts.push('<div class="chat-bubble model typing">جاري استشارة Gemini مع مراجعة صيدلية بيتك…</div>');
  }

  box.innerHTML = parts.join('');
  box.scrollTop = box.scrollHeight;
  if ($('chatSendBtn')) $('chatSendBtn').disabled = chatBusy;
}

async function sendChatMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text || chatBusy) return;

  const inp = $('chatInput');
  if (inp) inp.value = '';

  chatHistory.push({ role: 'user', text });
  saveChatHistory(chatHistory);
  chatBusy = true;
  renderAssistant();

  try {
    const res = await askFamilyAssistant(chatHistory.slice(0, -1), text, items);
    chatHistory.push({ role: 'model', text: res.reply, model: res.model || '' });
    saveChatHistory(chatHistory);
  } catch (err) {
    const msg = err?.message || 'تعذّر الاتصال بـ Gemini حاليًا. تحقّق من مفتاح API في الإعدادات.';
    chatHistory.push({ role: 'model', text: `⚠️ ${msg}`, model: 'تنبيه' });
    saveChatHistory(chatHistory);
    showToast(msg);
  } finally {
    chatBusy = false;
    renderAssistant();
  }
}

async function copyPlainText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  } catch {
    return false;
  }
}

function openDriveSyncSheet() {
  const cfg = driveSyncCtrl.getConfig();
  const docName = cfg.docName || DEFAULT_DRIVE_DOC_NAME;
  const scriptCode = buildAppsScriptCode(cfg.secret, docName);
  const geminiInstr = buildGeminiDriveInstruction(docName);
  const isLinked = Boolean(cfg.url);

  openSheet(`
    <h2 style="margin:0 0 6px;font-size:1.15rem">☁️ مزامنة Google Drive التلقائية لـ Gemini</h2>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
      <span class="badge ${isLinked ? 'b-g' : 'b-n'}" id="gdLiveBadge">${isLinked ? 'متصل · تحديث تلقائي' : 'غير مرتبط بعد'}</span>
      <span class="badge b-n" id="gdLiveStatus">${esc(driveSyncCtrl.getStatusText())}</span>
    </div>
    <div class="msg">إعداد لمرة واحدة فقط: بعدها يُحدَّث مستندك في Google Drive تلقائيًا عند كل إضافة أو تعديل أو حذف، ويراجعه Gemini تلقائيًا في كل سؤال صحي عائلي دون أي تدخل منك.</div>

    <div class="drive-box">
      <div class="drive-step-head"><span>1️⃣ إعداد جسر Google Drive في حسابك (مرة واحدة)</span></div>
      <label for="gdDocNameInput">اسم المستند في Google Drive</label>
      <input type="text" id="gdDocNameInput" value="${esc(docName)}" placeholder="${esc(DEFAULT_DRIVE_DOC_NAME)}">
      <div class="btn-row" style="margin-top:8px">
        <button type="button" class="btn block" id="gdCopyScriptBtn">📋 نسخ الكود وفتح Apps Script</button>
      </div>
      <ol class="bridge-steps" style="margin-top:8px">
        <li>في <b>script.google.com</b> اضغط <b>مشروع جديد (New project)</b>، امسح الموجود والصق الكود.</li>
        <li>اضغط <b>نشر (Deploy) ← نشر جديد ← تطبيق ويب (Web app)</b>.</li>
        <li>اجعل التنفيذ <b>بصفتي (Me)</b> والوصول <b>الجميع (Anyone)</b> ثم وافق على الصلاحية وانسخ رابط <code>/exec</code>.</li>
      </ol>
      <details class="drive-details">
        <summary>عرض كود Google Apps Script</summary>
        <pre class="code-box" id="gdScriptPre" dir="ltr">${esc(scriptCode)}</pre>
      </details>
    </div>

    <div class="drive-box">
      <div class="drive-step-head"><span>2️⃣ لصق رابط النشر وتفعيل التحديث التلقائي</span></div>
      <label for="gdUrlInput">رابط Web App (ينتهي بـ /exec)</label>
      <input type="url" id="gdUrlInput" dir="ltr" value="${esc(cfg.url)}" placeholder="https://script.google.com/macros/s/.../exec">
      <div class="setting-row" style="border:0;padding:8px 0 4px">
        <div class="setting-info">
          <b>تحديث تلقائي صامت</b>
          <span>يُحدّث المستند فور أي تغيير للأدوية وعند عودة الإنترنت</span>
        </div>
        <label class="switch"><input type="checkbox" id="gdAutoSwitch" ${cfg.autoSync !== false ? 'checked' : ''}><span class="switch-track"></span></label>
      </div>
      <div class="msg" id="gdTestMsg"></div>
      <div class="btn-row">
        <button type="button" class="btn" id="gdSaveSyncBtn" style="flex:1">☁️ حفظ ومزامنة الآن</button>
        ${cfg.docUrl ? `<a class="btn ghost" id="gdOpenDocLink" href="${esc(cfg.docUrl)}" target="_blank" rel="noopener">📄 فتح المستند</a>` : ''}
      </div>
      ${isLinked ? '<div class="btn-row"><button type="button" class="btn danger sm block" id="gdDisconnectBtn">فصل ربط Google Drive</button></div>' : ''}
    </div>

    <div class="drive-box">
      <div class="drive-step-head"><span>3️⃣ توجيه Gemini لفحص المستند تلقائيًا (مرة واحدة)</span></div>
      <textarea id="gdInstrText" rows="5" readonly style="font-size:.8rem;line-height:1.5">${esc(geminiInstr)}</textarea>
      <div class="btn-row" style="margin-top:8px">
        <button type="button" class="btn block" id="gdCopyInstrBtn">✨ نسخ التعليمة الدائمة وفتح Gemini</button>
      </div>
      <ol class="bridge-steps" style="margin-top:6px">
        <li>في تطبيق Gemini تأكد من تفعيل إضافة <b>Google Workspace</b> (من الإعدادات ← التطبيقات/الإضافات).</li>
        <li>افتح <b>الإعدادات ← Personal Intelligence ← Instructions for Gemini</b> والصق التعليمة أعلاه لمرة واحدة.</li>
      </ol>
    </div>

    <div class="btn-row">
      <button type="button" class="btn ghost block" id="cxBtn">إغلاق</button>
    </div>
  `);

  const refreshGeneratedTexts = () => {
    const curName = $('gdDocNameInput').value.trim() || DEFAULT_DRIVE_DOC_NAME;
    const latestCfg = driveSyncCtrl.getConfig();
    $('gdScriptPre').textContent = buildAppsScriptCode(latestCfg.secret, curName);
    $('gdInstrText').value = buildGeminiDriveInstruction(curName);
  };

  $('cxBtn').onclick = closeSheet;
  $('gdDocNameInput').oninput = refreshGeneratedTexts;

  $('gdCopyScriptBtn').onclick = async () => {
    const curName = $('gdDocNameInput').value.trim() || DEFAULT_DRIVE_DOC_NAME;
    driveSyncCtrl.updateConfig({ docName: curName });
    const code = buildAppsScriptCode(driveSyncCtrl.getConfig().secret, curName);
    await copyPlainText(code);
    showToast('تم نسخ الكود — الصقه في مشروع Apps Script جديد');
    window.open('https://script.google.com/home/start', '_blank', 'noopener');
  };

  $('gdCopyInstrBtn').onclick = async () => {
    const instr = $('gdInstrText').value;
    await copyPlainText(instr);
    showToast('تم نسخ تعليمة Gemini الدائمة — الصقها في Instructions for Gemini');
    window.open('https://gemini.google.com/app', '_blank', 'noopener');
  };

  $('gdSaveSyncBtn').onclick = async () => {
    const rawUrl = $('gdUrlInput').value.trim();
    const curName = $('gdDocNameInput').value.trim() || DEFAULT_DRIVE_DOC_NAME;
    const autoSync = $('gdAutoSwitch').checked;
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      $('gdTestMsg').className = 'msg err';
      $('gdTestMsg').textContent = check.error;
      return;
    }

    const btn = $('gdSaveSyncBtn');
    btn.disabled = true;
    btn.textContent = 'جاري المزامنة…';
    $('gdTestMsg').className = 'msg';
    $('gdTestMsg').textContent = 'جاري إنشاء/تحديث المستند في Google Drive…';

    driveSyncCtrl.updateConfig({ url: check.url, docName: curName, autoSync });
    const res = await driveSyncCtrl.syncNow();
    if (res.ok) {
      showToast('✅ تمت مزامنة مستند Google Drive بنجاح');
      openDriveSyncSheet();
    } else {
      btn.disabled = false;
      btn.textContent = '☁️ حفظ ومزامنة الآن';
      $('gdTestMsg').className = 'msg err';
      $('gdTestMsg').textContent = res.error || 'تعذّر الاتصال بـ Google Drive';
    }
  };

  if ($('gdDisconnectBtn')) {
    $('gdDisconnectBtn').onclick = () => {
      driveSyncCtrl.disconnect();
      showToast('تم فصل مزامنة Google Drive');
      openDriveSyncSheet();
    };
  }
}

function openGeminiBridgeSheet() {
  const ctx = buildInventoryContext(items);
  const promptText = buildGeminiMemoryPrompt(items);
  const dCfg = driveSyncCtrl.getConfig();

  openSheet(`
    <h2 style="margin:0 0 6px;font-size:1.15rem">🔗 ربط مع تطبيق Gemini الرسمي</h2>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
      <span class="badge b-g">${ctx.validCount} دواء صالح</span>
      ${ctx.expiredCount ? `<span class="badge b-r">${ctx.expiredCount} منتهي محجوب</span>` : ''}
    </div>
    <div class="drive-box">
      <div class="drive-step-head">
        <span>☁️ المزامنة التلقائية عبر Google Drive</span>
        <span class="badge ${dCfg.url ? 'b-g' : 'b-n'}">${dCfg.url ? 'مفعّلة' : 'موصى بها'}</span>
      </div>
      <div class="msg" style="margin:0 0 8px">${esc(driveSyncCtrl.getStatusText())}</div>
      <div class="btn-row" style="margin:0">
        <button type="button" class="btn sm" id="gmOpenDriveBtn" style="flex:1">${dCfg.url ? '⚙️ إدارة ومزامنة Drive' : '☁️ إعداد المزامنة التلقائية'}</button>
        ${dCfg.docUrl ? `<a class="btn ghost sm" href="${esc(dCfg.docUrl)}" target="_blank" rel="noopener">📄 المستند</a>` : ''}
      </div>
    </div>
    <label for="gmBridgeText">أو النسخ اليدوي السريع للّصق في Gemini</label>
    <textarea id="gmBridgeText" rows="5" readonly style="font-size:.82rem;line-height:1.5">${esc(promptText)}</textarea>
    <div class="btn-row" style="margin-top:10px">
      <button type="button" class="btn block" id="gmCopyOpenBtn">📋 نسخ القائمة وفتح Gemini</button>
    </div>
    <div class="btn-row">
      <button type="button" class="btn ghost" id="gmDownloadMdBtn" style="flex:1">📄 تنزيل ملف (.md)</button>
      <button type="button" class="btn ghost" id="gmShareBtn" style="flex:1">📤 مشاركة</button>
    </div>
    <ol class="bridge-steps">
      <li><b>الطريقة التلقائية (الأفضل):</b> اربط Google Drive أعلاه مرة واحدة ليُحدَّث مستندك تلقائيًا ويقرأه Gemini في كل سؤال صحي عائلي.</li>
      <li><b>الذاكرة الدائمة:</b> في تطبيق Gemini افتح <b>الإعدادات ← Personal Intelligence ← Instructions for Gemini</b> ثم الصق النص.</li>
      <li><b>مهارات Gemini (Skills):</b> نزّل ملف <code>.md</code> وأرفقه في مهارة مخصّصة.</li>
    </ol>
    <div class="btn-row">
      <button type="button" class="btn ghost block" id="cxBtn">إغلاق</button>
    </div>
  `);

  $('cxBtn').onclick = closeSheet;
  $('gmOpenDriveBtn').onclick = openDriveSyncSheet;
  $('gmCopyOpenBtn').onclick = async () => {
    await copyPlainText(promptText);
    showToast('تم النسخ — الصق القائمة في Gemini');
    window.open('https://gemini.google.com/app', '_blank', 'noopener');
  };
  $('gmDownloadMdBtn').onclick = () => {
    downloadGeminiMarkdown(items);
    showToast('تم تنزيل ملف home-pharmacy-gemini.md');
  };
  $('gmShareBtn').onclick = () => {
    shareOrCopyText(promptText, 'تم نسخ القائمة لـ Gemini');
  };
}

// ---------- نوافذ الإعدادات (المزامنة، Gemini، النسخ الاحتياطي، الصورة الشخصية) ----------
function shareOrCopyText(text, successMsg) {
  if (navigator.share) {
    navigator.share({ text }).catch(() => {});
  } else if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(successMsg)).catch(() => showToast(successMsg));
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMsg);
  }
}

function openSyncSheet() {
  const cfg = getSavedSyncConfig();
  if (!cfg) {
    openSheet(`
      <h2 style="margin:0 0 6px">🔗 المزامنة العائلية (Firebase)</h2>
      <div class="msg">الصق رابط قاعدة بيانات Firebase (Realtime Database) لإنشاء قائمة مشتركة، أو الصق رابط مشاركة وصلك من فرد في العائلة.</div>
      <label for="fbUrl">رابط Firebase Realtime Database</label>
      <input type="url" id="fbUrl" dir="ltr" placeholder="https://your-project-default-rtdb.firebaseio.com">
      <div class="btn-row"><button type="button" class="btn block" id="fbEnableBtn">تفعيل المزامنة</button></div>
      <div class="msg err" id="fbMsg"></div>
      <label for="fbLink">أو لديك رابط مشاركة جاهز؟ الصقه هنا</label>
      <input type="text" id="fbLink" dir="ltr" placeholder="https://…#s=…">
      <div class="btn-row">
        <button type="button" class="btn ghost" id="fbJoinBtn" style="flex:1">ربط بالرابط</button>
        <button type="button" class="btn ghost" id="cxBtn">إغلاق</button>
      </div>
    `);
    $('cxBtn').onclick = closeSheet;
    $('fbEnableBtn').onclick = () => {
      const u = $('fbUrl').value.trim().replace(/\/+$/, '');
      if (!/^https:\/\/[^\s]+$/.test(u)) { $('fbMsg').textContent = 'الرابط غير صحيح'; return; }
      const code = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, '0')).join('');
      const nextCfg = { u, c: code };
      localStorage.setItem(KEYS.cfg, JSON.stringify(nextCfg));
      syncCtrl.start(nextCfg);
      openSyncSheet();
    };
    $('fbJoinBtn').onclick = () => {
      const c = applyShareLink($('fbLink').value);
      if (!c) { $('fbMsg').textContent = 'رابط المشاركة غير صالح'; return; }
      syncCtrl.start(c);
      closeSheet();
      showToast('تم ربط المزامنة العائلية بنجاح');
    };
    return;
  }

  const link = buildShareLink(cfg);
  openSheet(`
    <h2 style="margin:0 0 6px">المشاركة مفعّلة ✅</h2>
    <div class="msg">أرسل هذا الرابط إلى أفراد العائلة ليتمكنوا من رؤية القائمة وتعديلها بشكل متزامن.</div>
    <input type="text" id="shareLinkInput" value="${esc(link)}" readonly dir="ltr">
    <div class="btn-row">
      <button type="button" class="btn" id="copyShareBtn" style="flex:1">نسخ / إرسال الرابط</button>
      <button type="button" class="btn ghost" id="cxBtn">إغلاق</button>
    </div>
    <div class="btn-row">
      <button type="button" class="btn danger block" id="offSyncBtn">إيقاف المزامنة على هذا الجهاز</button>
    </div>
  `);
  $('cxBtn').onclick = closeSheet;
  $('copyShareBtn').onclick = () => shareOrCopyText(link, 'تم نسخ رابط المشاركة');
  $('offSyncBtn').onclick = () => {
    syncCtrl.disconnect();
    closeSheet();
    showToast('تم إيقاف المزامنة وبقيت بياناتك محفوظة محليًا');
  };
}

function openGeminiSheet() {
  const curKey = localStorage.getItem(KEYS.gkey) || '';
  const curModel = localStorage.getItem(KEYS.gmodel) || localStorage.getItem('meds-auto-gmodel') || '';
  openSheet(`
    <h2 style="margin:0 0 6px">✨ إعدادات Gemini AI</h2>
    <div class="msg">يُحفظ المفتاح محليًا في متصفحك فقط. اترك اسم النموذج فارغًا للاختيار التلقائي لأحدث نموذج Flash متاح لمفتاحك.</div>
    <label for="gmKeyInput">مفتاح Gemini API</label>
    <input type="password" id="gmKeyInput" dir="ltr" value="${esc(curKey)}" placeholder="AIza...">
    <label for="gmModelInput">اسم النموذج (اختياري — يُكتشف تلقائيًا)</label>
    <input type="text" id="gmModelInput" dir="ltr" value="${esc(curModel)}" placeholder="تلقائي (يختار أحدث Flash متاح)">
    <div class="msg" id="gmTestOut"></div>
    <div id="gmModelPicks" class="btn-row" style="margin-top:4px"></div>
    <div class="btn-row">
      <button type="button" class="btn" id="gmSaveBtn" style="flex:1">حفظ</button>
      <button type="button" class="btn ghost" id="gmTestBtn">اختبار الاتصال</button>
    </div>
    <div class="btn-row">
      ${curKey ? '<button type="button" class="btn danger" id="gmDelBtn">حذف المفتاح</button>' : ''}
      <button type="button" class="btn ghost" id="cxBtn" style="margin-inline-start:auto">إغلاق</button>
    </div>
  `);

  $('cxBtn').onclick = closeSheet;
  $('gmSaveBtn').onclick = () => {
    const k = $('gmKeyInput').value.trim();
    const m = $('gmModelInput').value.trim();
    if (!k) localStorage.removeItem(KEYS.gkey);
    else localStorage.setItem(KEYS.gkey, k);
    if (m) localStorage.setItem(KEYS.gmodel, m);
    else localStorage.removeItem(KEYS.gmodel);
    renderSettings();
    if (activeTab === 'assistant') renderAssistant();
    closeSheet();
    showToast(k ? 'تم حفظ إعدادات Gemini' : 'تم حذف المفتاح — سيعمل OCR المحلي');
  };
  if ($('gmDelBtn')) {
    $('gmDelBtn').onclick = () => {
      localStorage.removeItem(KEYS.gkey);
      localStorage.removeItem(KEYS.gmodel);
      localStorage.removeItem('meds-auto-gmodel');
      renderSettings();
      if (activeTab === 'assistant') renderAssistant();
      closeSheet();
      showToast('تم حذف مفتاح Gemini');
    };
  }
  $('gmTestBtn').onclick = async () => {
    const k = $('gmKeyInput').value.trim();
    if (k) localStorage.setItem(KEYS.gkey, k);
    $('gmTestOut').className = 'msg';
    $('gmTestOut').textContent = 'جاري اختبار الاتصال واكتشاف النماذج…';
    $('gmModelPicks').innerHTML = '';
    try {
      const models = await testGeminiConnection();
      if (models.length) {
        $('gmModelInput').value = models[0];
        localStorage.setItem(KEYS.gmodel, models[0]);
        $('gmTestOut').textContent = '✅ الاتصال ناجح! تم اختيار أحدث نموذج متاح تلقائيًا (يمكنك اختيار بديل أدناه):';
        $('gmModelPicks').innerHTML = models.slice(0, 6).map(m =>
          `<button type="button" class="btn ghost sm" data-pick-m="${esc(m)}">${esc(m)}</button>`
        ).join('');
        $('gmModelPicks').querySelectorAll('[data-pick-m]').forEach(btn => {
          btn.onclick = () => {
            $('gmModelInput').value = btn.dataset.pickM;
            localStorage.setItem(KEYS.gmodel, btn.dataset.pickM);
            showToast(`تم اختيار ${btn.dataset.pickM}`);
          };
        });
      } else {
        $('gmTestOut').textContent = '✅ المفتاح يعمل ولكن لم تُرجع قائمة نماذج Flash.';
      }
      renderSettings();
    } catch (err) {
      $('gmTestOut').className = 'msg err';
      $('gmTestOut').textContent = err.message || 'فشل الاتصال';
    }
  };
}

function openBackupSheet(mode) {
  const isExport = mode === 'export';
  openSheet(isExport ? `
    <h2 style="margin:0 0 6px">💾 تصدير نسخة احتياطية</h2>
    <div class="msg">أدخل كلمة مرور لتشفير النسخة بـ AES-256، أو اتركها فارغة لتصدير ملف JSON عادي.</div>
    <label for="bkPass">كلمة مرور التشفير (اختياري)</label>
    <input type="password" id="bkPass" placeholder="4 أحرف على الأقل..." autocomplete="new-password">
    <div class="btn-row">
      <button type="button" class="btn" id="bkGoBtn" style="flex:1">تنزيل النسخة</button>
      <button type="button" class="btn ghost" id="cxBtn">إغلاق</button>
    </div>
  ` : `
    <h2 style="margin:0 0 6px">📥 استعادة نسخة احتياطية</h2>
    <div class="msg">يدعم الملفات المشفّرة (<code>.meds.json</code>) وملفات النسخ القديمة (<code>medicines-backup.json</code>).</div>
    <label for="rsFile">اختر ملف النسخة</label>
    <input type="file" id="rsFile" accept=".json,application/json">
    <label for="rsPass">كلمة المرور (إن كان الملف مشفّرًا)</label>
    <input type="password" id="rsPass" placeholder="اتركه فارغًا للنسخ غير المشفّرة">
    <div class="msg err" id="rsErr"></div>
    <div class="btn-row">
      <button type="button" class="btn" id="rsGoBtn" style="flex:1">استعادة الآن</button>
      <button type="button" class="btn ghost" id="cxBtn">إغلاق</button>
    </div>
  `);

  $('cxBtn').onclick = closeSheet;
  if (isExport) {
    $('bkGoBtn').onclick = async () => {
      const pass = $('bkPass').value.trim();
      const stamp = new Date().toISOString().slice(0, 10);
      try {
        if (pass) {
          if (pass.length < 4) { showToast('كلمة المرور 4 أحرف على الأقل'); return; }
          const enc = await encryptBackup(items, pass);
          downloadFile(`home-pharmacy-${stamp}.meds.json`, enc);
          closeSheet();
          showToast('تم تنزيل النسخة المشفّرة');
        } else {
          downloadFile(`medicines-backup-${stamp}.json`, JSON.stringify(items, null, 2));
          closeSheet();
          showToast('تم تنزيل النسخة الاحتياطية');
        }
      } catch (err) {
        showToast(err.message || 'تعذّر التصدير');
      }
    };
  } else {
    $('rsGoBtn').onclick = async () => {
      const f = $('rsFile').files[0];
      if (!f) { $('rsErr').textContent = 'اختر ملفًا أولًا'; return; }
      try {
        let parsed = JSON.parse(await f.text());
        if (parsed && parsed.format === 'meds-encrypted-v1') {
          const pass = $('rsPass').value.trim();
          if (!pass) { $('rsErr').textContent = 'أدخل كلمة مرور فك التشفير'; return; }
          parsed = await decryptBackup(parsed, pass);
        }
        const rawArr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : null);
        if (!rawArr) { $('rsErr').textContent = 'صيغة الملف غير صالحة'; return; }
        const clean = rawArr.map((x, idx) => sanitizeMedItem(x, idx)).filter(Boolean);
        items = clean;
        persist();
        closeSheet();
        renderAll();
        showToast(`تمت استعادة ${clean.length} دواء بنجاح`);
      } catch {
        $('rsErr').textContent = 'الملف تالف أو كلمة المرور غير صحيحة';
      }
    };
  }
}

function pickAvatarPhoto() {
  pendingImageCb = url => {
    const prevAR = getCropAspect();
    setCropAspect(1);
    openImageCropper(
      openSheet,
      url,
      cropped => { setCropAspect(prevAR); avatarSrc = cropped; saveAvatar(avatarSrc); renderAvatar(); closeSheet(); showToast('تم تحديث الصورة'); },
      () => { setCropAspect(prevAR); closeSheet(); }
    );
  };
  $('imgf').value = '';
  $('imgf').click();
}

function openAvatarSheet() {
  if (!avatarSrc) { pickAvatarPhoto(); return; }
  openSheet(`
    <img src="${avatarSrc}" alt="صورة" style="width:65%;max-width:220px;display:block;margin:0 auto;border-radius:20px">
    <div class="btn-row" style="margin-top:14px">
      <button type="button" class="btn" id="avCrop" style="flex:1">✂︎ قص وتعديل</button>
      <button type="button" class="btn ghost" id="avChg">تغيير</button>
      <button type="button" class="btn ghost" id="avDef">الافتراضية</button>
      <button type="button" class="btn danger" id="avDel">إزالة</button>
      <button type="button" class="btn ghost" id="cxBtn">إغلاق</button>
    </div>
  `);
  $('cxBtn').onclick = closeSheet;
  $('avCrop').onclick = () => {
    const prevAR = getCropAspect();
    setCropAspect(1);
    openImageCropper(
      openSheet,
      avatarSrc,
      cropped => { setCropAspect(prevAR); avatarSrc = cropped; saveAvatar(avatarSrc); renderAvatar(); closeSheet(); showToast('تم حفظ قص الصورة'); },
      () => { setCropAspect(prevAR); openAvatarSheet(); },
      { initialAspect: 1 }
    );
  };
  $('avChg').onclick = () => { closeSheet(); pickAvatarPhoto(); };
  $('avDef').onclick = () => { avatarSrc = DEFAULT_AVATAR_URL; saveAvatar(avatarSrc); renderAvatar(); closeSheet(); };
  $('avDel').onclick = () => { avatarSrc = ''; saveAvatar(''); renderAvatar(); closeSheet(); };
}

// ---------- ربط الأحداث ----------
function wireEvents(lockCtrl) {
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('avatarBtn').addEventListener('click', openAvatarSheet);
  $('topAddBtn').addEventListener('click', openManualAdd);

  $('themeTopBtn').addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    saveTheme(theme);
    applyTheme();
  });

  $('themeSwitch').addEventListener('change', e => {
    theme = e.target.checked ? 'dark' : 'light';
    saveTheme(theme);
    applyTheme();
  });

  $('glassSwitch').addEventListener('change', e => {
    glassOn = e.target.checked;
    saveGlass(glassOn);
    applyTheme();
  });

  const cycleLang = () => {
    const cur = getLang();
    setLang(cur === 'ar' ? 'fr' : cur === 'fr' ? 'en' : 'ar', renderAll);
  };
  $('langTopBtn').addEventListener('click', cycleLang);
  $('langSelect').addEventListener('change', e => setLang(e.target.value, renderAll));

  // بطاقات KPI كفلاتر فورية
  [
    ['kpiExpired', 'expired'],
    ['kpiSoon', 'soon'],
    ['kpiValid', 'valid']
  ].forEach(([id, code]) => {
    $(id).addEventListener('click', () => {
      statusFilter = statusFilter === code ? 'all' : code;
      renderPharmacy();
    });
  });

  $('srch').addEventListener('input', renderPharmacy);
  $('sortSel').addEventListener('change', e => { sortMode = e.target.value; renderPharmacy(); });
  $('fLoc').addEventListener('change', renderPharmacy);
  $('fWho').addEventListener('change', renderPharmacy);

  // أحداث قائمة الأدوية (تعديل / صورة / +/-)
  $('medList').addEventListener('click', e => {
    const el = e.target.closest('[data-a]');
    if (!el) return;
    const it = items.find(i => i.id === el.dataset.id);
    if (!it) return;
    const act = el.dataset.a;
    if (act === 'e') {
      editingItem = it;
      currentFullSrc = '';
      openMedForm(it, false);
      return;
    }
    if (act === 'v') {
      openSheet(`
        <img src="${it.img}" alt="${esc(it.name)}" style="width:100%;max-height:58vh;object-fit:contain;border-radius:14px;background:var(--surface-muted)">
        <div class="btn-row" style="margin-top:12px">
          <button type="button" class="btn" id="cropImg" style="flex:1">✂︎ قص وتعديل الحواف</button>
          <button type="button" class="btn ghost" id="chgImg">📷 تغيير</button>
        </div>
        <div class="btn-row">
          <button type="button" class="btn danger" id="remImg">حذف الصورة</button>
          <button type="button" class="btn ghost" id="cxBtn" style="flex:1">إغلاق</button>
        </div>
      `);
      $('cxBtn').onclick = closeSheet;
      $('cropImg').onclick = () => {
        openImageCropper(
          openSheet,
          it.img,
          cropped => { it.img = cropped; persist(); renderAll(); closeSheet(); showToast('تم حفظ قص الصورة ✂︎'); },
          closeSheet,
          { initialAspect: 0 }
        );
      };
      $('chgImg').onclick = () => {
        closeSheet();
        pendingImageCb = url => openImageCropper(openSheet, url, r => { it.img = r; persist(); renderAll(); closeSheet(); showToast('تم تحديث الصورة'); }, closeSheet, { initialAspect: 0 });
        $('imgf').value = '';
        $('imgf').click();
      };
      $('remImg').onclick = () => {
        const prevImg = it.img;
        it.img = '';
        persist();
        renderAll();
        closeSheet();
        showToast('تم حذف الصورة', {
          undo: () => { it.img = prevImg; persist(); renderAll(); }
        });
      };
      return;
    }
    if (act === 'i') {
      pendingImageCb = url => openImageCropper(openSheet, url, r => { it.img = r; persist(); renderAll(); closeSheet(); showToast('تم حفظ الصورة'); }, closeSheet, { initialAspect: 0 });
      $('imgf').value = '';
      $('imgf').click();
      return;
    }
    if (act === 'p') {
      it.qty = (it.qty || 1) + 1;
      persist();
      renderAll();
      return;
    }
    if (act === 'm') {
      if ((it.qty || 1) <= 1) {
        const prev = items.map(x => ({ ...x }));
        items = items.filter(i => i !== it);
        persist();
        renderAll();
        showToast(`تمت إزالة ${it.name}`, {
          undo: () => { items = prev; persist(); renderAll(); showToast('تم استرجاع الدواء'); }
        });
      } else {
        it.qty--;
        persist();
        renderAll();
      }
    }
  });

  // مركز التنبيهات الذكية (طي/فتح + النقر على شريحة دواء لفتحه مباشرة)
  $('alertsWrap').addEventListener('click', e => {
    const toggle = e.target.closest('#alertsToggleBtn');
    if (toggle) {
      const hub = $('alertsHub');
      if (!hub) return;
      const collapsed = hub.classList.toggle('collapsed');
      toggle.setAttribute('aria-expanded', String(!collapsed));
      try { sessionStorage.setItem('meds-al-collapsed', collapsed ? '1' : '0'); } catch {}
      return;
    }
    const chip = e.target.closest('[data-alert-med]');
    if (chip) {
      const it = items.find(i => i.id === chip.dataset.alertMed);
      if (it) { editingItem = it; currentFullSrc = ''; openMedForm(it, false); }
    }
  });

  // النقر على دواء داخل التصنيفات يفتح التعديل
  $('categoriesWrap').addEventListener('click', e => {
    const el = e.target.closest('[data-edit-id]');
    if (!el) return;
    const it = items.find(i => i.id === el.dataset.editId);
    if (it) { editingItem = it; currentFullSrc = ''; openMedForm(it, false); }
  });

  // تبويب المسح والوصفة (كاميرا مباشرة + مكتبة الصور بالذكاء الاصطناعي)
  $('tileScanAdd').addEventListener('click', () => { scanMode = 'add'; $('fileCam').value = ''; $('fileCam').click(); });
  $('tileScanLib').addEventListener('click', () => { scanMode = 'add'; $('fileLib').value = ''; $('fileLib').click(); });
  $('tileScanRem').addEventListener('click', () => { scanMode = 'rem'; $('fileLib').value = ''; $('fileLib').click(); });
  $('tileManual').addEventListener('click', openManualAdd);
  $('tileRx').addEventListener('click', () => { $('rxf').value = ''; $('rxf').click(); });

  $('fileCam').addEventListener('change', e => { if (e.target.files[0]) handleScanBox(e.target.files[0]); });
  $('fileLib').addEventListener('change', e => { if (e.target.files[0]) handleScanBox(e.target.files[0]); });
  $('rxf').addEventListener('change', e => { if (e.target.files.length) handleScanRx(e.target.files); });
  $('imgf').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f && pendingImageCb) {
      fileToDataUrl(f).then(url => pendingImageCb(url)).catch(() => showToast('تعذّر قراءة الصورة'));
    }
  });

  // تبويب المستشار الصحي العائلي وجسر Gemini الرسمي ومزامنة Google Drive
  $('jumpAssistantBtn').addEventListener('click', () => switchTab('assistant'));
  $('openDriveSyncBtn').addEventListener('click', openDriveSyncSheet);
  $('openDriveSyncSettingsBtn').addEventListener('click', openDriveSyncSheet);
  $('openGeminiBridgeBtn').addEventListener('click', openGeminiBridgeSheet);
  $('openGeminiBridgeSettingsBtn').addEventListener('click', openGeminiBridgeSheet);
  $('clearChatBtn').addEventListener('click', () => {
    chatHistory = [];
    clearChatHistory();
    renderAssistant();
    showToast('بدأت محادثة جديدة');
  });
  $('chatQuickChips').addEventListener('click', e => {
    const btn = e.target.closest('[data-q]');
    if (btn) sendChatMessage(btn.dataset.q);
  });
  $('chatMessages').addEventListener('click', e => {
    if (e.target.closest('[data-open-gemini-key]')) openGeminiSheet();
  });
  $('chatForm').addEventListener('submit', e => {
    e.preventDefault();
    sendChatMessage($('chatInput').value);
  });

  // نسخ قائمة النواقص
  $('copyShoppingBtn').addEventListener('click', () => {
    const shop = computeShoppingList(items);
    if (!shop.length) return;
    const txt = 'قائمة نواقص صيدلية البيت:\n' + shop.map(s => `- ${s.label} (${s.reason})`).join('\n');
    shareOrCopyText(txt, 'تم نسخ قائمة النواقص');
  });

  // أزرار الإعدادات
  $('openSyncBtn').addEventListener('click', openSyncSheet);
  $('openGeminiBtn').addEventListener('click', openGeminiSheet);
  $('openBackupBtn').addEventListener('click', () => openBackupSheet('export'));
  $('openRestoreBtn').addEventListener('click', () => openBackupSheet('import'));

  $('exportIcsBtn').addEventListener('click', () => {
    const ok = exportCalendarIcs(items);
    showToast(ok ? 'تم تنزيل ملف تذكيرات التقويم (.ics)' : 'لا توجد أدوية بتواريخ انتهاء قادمة');
  });

  $('exportPdfBtn').addEventListener('click', async () => {
    if (!items.length) { showToast('القائمة فارغة'); return; }
    openSheet('<h2 style="margin:0 0 6px">جاري إنشاء ملف PDF…</h2><div class="msg">قد يستغرق ذلك لحظات.</div>');
    try {
      const blob = await buildInventoryPdf(items, avatarSrc);
      openSheet(`
        <h2 style="margin:0 0 6px">الملف جاهز ✅</h2>
        <div class="msg">${Math.round(blob.size / 1024)} KB</div>
        <div class="btn-row">
          <button type="button" class="btn" id="pdfSaveBtn" style="flex:1">حفظ / مشاركة</button>
          <button type="button" class="btn ghost" id="cxBtn">إغلاق</button>
        </div>
      `);
      $('cxBtn').onclick = closeSheet;
      $('pdfSaveBtn').onclick = () => {
        const f = new File([blob], 'medicines-list.pdf', { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          navigator.share({ files: [f], title: 'قائمة الأدوية' }).catch(() => {});
        } else {
          downloadFile('medicines-list.pdf', blob, 'application/pdf');
        }
      };
    } catch (err) {
      openSheet(`<h2 style="margin:0 0 6px">تعذّر إنشاء الملف</h2><div class="msg err">${esc(err.message || '')}</div><div class="btn-row"><button type="button" class="btn ghost block" id="cxBtn">إغلاق</button></div>`);
      $('cxBtn').onclick = closeSheet;
    }
  });

  $('pinSetupBtn').addEventListener('click', () => lockCtrl.startSetup());
  $('pinRemoveBtn').addEventListener('click', () => lockCtrl.startRemove());
  $('autoLockSwitch').addEventListener('change', e => {
    securityState.autoLock = e.target.checked;
    saveSecurity(securityState);
  });
}

// تسجيل Service Worker مع شريط التحديث التلقائي
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      const showUpdate = worker => {
        $('updateBanner').classList.add('show');
        $('reloadAppBtn').onclick = () => worker.postMessage({ type: 'SKIP_WAITING' });
      };
      if (reg.waiting) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(nw);
        });
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload());
    } catch {}
  });
}

// ---------- تشغيل التطبيق ----------
document.querySelectorAll('#appVersionBadge, [data-app-version]').forEach(el => { el.textContent = APP_VERSION; });
applyTheme();
renderAvatar();
initI18nObserver();
const lockCtrl = initLockController(securityState, { onToast: showToast });
wireEvents(lockCtrl);
syncCtrl.init();
driveSyncCtrl.init();
setLang(getLang(), renderAll);
registerServiceWorker();

// اختصارات الـ PWA
const startAct = new URLSearchParams(location.search).get('action');
if (startAct === 'add') openManualAdd();
else if (startAct === 'scan') switchTab('scan');
