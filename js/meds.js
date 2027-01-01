// صيدلية البيت v3 — محرك الأدوية، الصلاحية، التصنيف، التداخلات، وقائمة النواقص
import { loadClsMap } from './storage.js';

export const GROUPS = [
  'ألم وحمى',
  'حساسية',
  'المعدة والهضم',
  'الجلد والفطريات',
  'عدوى (مضادات حيوية)',
  'الجهاز التنفسي والسعال',
  'فيتامينات ومكملات',
  'أخرى'
];

// قاموس محلي موسّع للأدوية الشائعة في الصيدلية المنزلية (خاصة الجزائر والمغرب العربي)
export const DICT = [
  [/parac[eé]tamol|doliprane|paralgan|sabramol|efferalgan|dafalgan|panadol|cetamyl/i, ['ألم وحمى', 'مسكن للألم وخافض للحرارة', 'لا تجمعه مع دواء آخر يحتوي باراسيتامول، والإفراط يضر الكبد']],
  [/ibuprof[eè]ne|xydol|brufen|advil|nurofen|upfen|diclof[eé]nac|voltar[eè]ne|k[eé]toprof[eè]ne|prof[eé]nid/i, ['ألم وحمى', 'مضاد التهاب ومسكن وخافض للحرارة', 'يؤخذ مع الأكل، ويتجنب في قرحة المعدة والحمل وأمراض الكلى إلا بإذن الطبيب']],
  [/aspirin|ac[ei]de ac[eé]tylsalicylique|aspegic/i, ['ألم وحمى', 'مسكن وخافض للحرارة ومميّع للدم', 'لا يعطى للأطفال دون استشارة الطبيب، وقد يهيّج المعدة']],
  [/om[eé]prazole|pantoprazole|[eé]som[eé]prazole|zimor|mopral|inexium|gaviscon|maalox/i, ['المعدة والهضم', 'يخفف حموضة المعدة والارتجاع وحرقة المعدة', 'للاستعمال لمدة محددة بتوجيه طبي']],
  [/smecta|diosmectite|spasfon|phloroglucinol|domp[eé]ridone|motilium|lop[eé]ramide|imodium|charbon|eucarbon/i, ['المعدة والهضم', 'للإسهال أو التقلصات أو الغثيان حسب الدواء', 'إن استمرت الأعراض أكثر من يومين راجع الطبيب']],
  [/desloratadine|loratadine|c[eé]tirizine|deslor|aerius|clarityne|zyrtec|hismanal|telfast/i, ['حساسية', 'مضاد للهستامين لأعراض الحساسية والرشح التحسسي والحكة', 'قد يسبب نعاساً خفيفاً عند بعض الأشخاص']],
  [/miconazole|daktazol|clotrimazole|fluconazole|k[eé]toconazole|terbinafine|lamisil|p[eé]varyl/i, ['الجلد والفطريات', 'مضاد فطري لفطريات الفم أو الجلد حسب شكل الدواء', 'قد يتداخل مع بعض الأدوية مثل مميعات الدم، استشر الصيدلي']],
  [/b[eé]tam[eé]thasone|betasone|hydrocortisone|clobetasol|diprosone|biafine|b[eé]tadine|cicatryl|m[eé]bo/i, ['الجلد والفطريات', 'عناية جلدية أو كورتيكوستيرويد موضعي أو مطهّر حسب الدواء', 'للكورتيكوستيرويدات: لا توضع على الوجه أو لمدة طويلة دون إشراف طبي']],
  [/amoxicilline|augmentin|clamoxyl|azithromycine|zithromax|ciprofloxacine|clarithromycine|c[eé]fixime|oroken|ofloxacine/i, ['عدوى (مضادات حيوية)', 'مضاد حيوي للعدوى البكتيرية', 'بوصفة طبية فقط، ويكمل كامل المدة']],
  [/ambroxol|bromhexine|ac[eé]tylcyst[eé]ine|carbocist[eé]ine|dextrom[eé]thorphane|salbutamol|ventoline|sirop|strepsils|rhinofebral|humex/i, ['الجهاز التنفسي والسعال', 'لتخفيف السعال أو الإفرازات أو احتقان الأنف وضيق التنفس', 'إن استمر السعال أكثر من أسبوع أو صاحبته حمى شديدة راجع الطبيب']],
  [/vitamine|zinc|\bfer\b|tardyferon|calcium|magn[eé]sium|magne\s?b6|om[eé]ga|d3|uvedose/i, ['فيتامينات ومكملات', 'مكمل غذائي وفيتامينات', 'لا تتجاوز الجرعة المكتوبة على العلبة']]
];

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u064b-\u065f\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]/g, '');
}

export function endOfMonth(ym) {
  const parts = String(ym || '').split('-');
  if (parts.length < 2) return null;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  if (!y || !m) return null;
  return new Date(y, m, 0, 23, 59, 59);
}

export function daysUntilExpiry(ym) {
  const end = endOfMonth(ym);
  return end ? Math.floor((end.getTime() - Date.now()) / 86400000) : null;
}

export function fmtExpiry(ym) {
  const parts = String(ym || '').split('-');
  return parts.length < 2 ? '—' : `${parts[1]}/${parts[0]}`;
}

export function fnum(v) {
  return Math.round(Number(v) || 0).toLocaleString('fr-FR');
}

export function getStatus(ym) {
  const d = daysUntilExpiry(ym);
  if (d === null) return { code: 'unknown', cls: 'b-n', label: 'غير معروف', days: null };
  if (d < 0) return { code: 'expired', cls: 'b-r', label: `منتهي منذ ${Math.abs(d)} يوم`, days: d };
  if (d <= 90) return { code: 'soon', cls: 'b-o', label: `ينتهي بعد ${d} يوم`, days: d };
  return { code: 'valid', cls: 'b-g', label: 'صالح', days: d };
}

export function getPdfStatusStyle(ym) {
  const d = daysUntilExpiry(ym);
  if (d === null) return ['#61786e', '#eef3f0', 'غير معروف'];
  if (d < 0) return ['#c53b2d', '#fbe9e6', 'منتهي'];
  if (d <= 90) return ['#c27608', '#fdf1de', `ينتهي بعد ${d} يوم`];
  return ['#14795c', '#e4f3ee', 'صالح'];
}

export function ckey(it) {
  return norm((it.dci || '') + (it.name || ''));
}

export function classifyMed(it) {
  const text = `${it.dci || ''} ${it.name || ''}`;
  for (const [regex, data] of DICT) {
    if (regex.test(text)) return { g: data[0], u: data[1], c: data[2] };
  }
  const map = loadClsMap();
  return map[ckey(it)] || null;
}

export function getDuplicatesOf(items, target) {
  const d = norm(target.dci);
  if (d.length <= 3) return [];
  const tn = norm(target.name);
  const seen = new Set();
  const out = [];
  for (const o of items) {
    if (o.id === target.id) continue;
    if (norm(o.dci) !== d) continue;
    const on = norm(o.name);
    if (!on || on === tn || seen.has(on)) continue;
    seen.add(on);
    out.push(o);
  }
  return out;
}

export function getDuplicateDciGroups(items) {
  const map = new Map();
  for (const it of items) {
    const d = norm(it.dci);
    if (d.length <= 3) continue;
    const exp = daysUntilExpiry(it.expiry);
    if (exp !== null && exp < 0) continue; // لا نجمع الأدوية المنتهية مع الصالحة
    const list = map.get(d) || [];
    list.push(it);
    map.set(d, list);
  }
  const alerts = [];
  for (const [dciKey, arr] of map) {
    const byName = new Map();
    for (const it of arr) {
      const nk = norm(it.name);
      if (!nk || byName.has(nk)) continue;
      byName.set(nk, { id: it.id, name: String(it.name || '').trim() });
    }
    if (byName.size > 1) {
      // نختار الصيغة الأوضح لاسم المادة الفعالة (تفضيل الشكل القياسي بدون أحرف كبيرة مفرطة)
      const bestDci = arr
        .map(i => String(i.dci || '').trim())
        .sort((a, b) => a.length - b.length)[0];
      const meds = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
      alerts.push({
        dciKey,
        dci: bestDci,
        names: meds.map(m => m.name),
        meds
      });
    }
  }
  return alerts;
}

export function computeSummary(items) {
  let expiredQty = 0;
  let soonQty = 0;
  let validQty = 0;
  let totalValue = 0;
  let expiredValue = 0;
  let soonValue = 0;
  const expiredItems = [];
  const soonItems = [];

  for (const it of items) {
    const qty = it.qty || 1;
    const val = (it.price || 0) * qty;
    totalValue += val;
    const d = daysUntilExpiry(it.expiry);
    if (d !== null && d < 0) {
      expiredQty += qty;
      expiredValue += val;
      expiredItems.push({ id: it.id, name: it.name, days: Math.abs(d) });
    } else if (d !== null && d <= 90) {
      soonQty += qty;
      soonValue += val;
      soonItems.push({ id: it.id, name: it.name, days: d });
    } else {
      validQty += qty;
    }
  }

  expiredItems.sort((a, b) => b.days - a.days);
  soonItems.sort((a, b) => a.days - b.days);

  return {
    expiredQty,
    soonQty,
    validQty,
    totalBoxes: expiredQty + soonQty + validQty,
    totalValue,
    expiredValue,
    soonValue,
    expiredItems,
    soonItems,
    expiredNames: expiredItems.map(x => x.name),
    soonNames: soonItems.map(x => `${x.name} (${x.days} يوم)`)
  };
}

export function computeExpiryBuckets(items) {
  const buckets = [
    { key: 'expired', label: 'منتهي', count: 0, color: 'var(--red)' },
    { key: 'd30', label: '< 30ي', count: 0, color: 'var(--org)' },
    { key: 'd90', label: '30-90ي', count: 0, color: '#df9a26' },
    { key: 'y1', label: '3-12ش', count: 0, color: 'var(--pri)' },
    { key: 'more', label: '> سنة', count: 0, color: 'var(--grn)' }
  ];
  for (const it of items) {
    const qty = it.qty || 1;
    const d = daysUntilExpiry(it.expiry);
    if (d === null) continue;
    if (d < 0) buckets[0].count += qty;
    else if (d <= 30) buckets[1].count += qty;
    else if (d <= 90) buckets[2].count += qty;
    else if (d <= 365) buckets[3].count += qty;
    else buckets[4].count += qty;
  }
  return buckets;
}

export function computeLocationBreakdown(items) {
  const map = new Map();
  for (const it of items) {
    const loc = it.loc || 'غير محدد';
    map.set(loc, (map.get(loc) || 0) + (it.qty || 1));
  }
  const total = items.reduce((s, i) => s + (i.qty || 1), 0) || 1;
  return [...map.entries()]
    .map(([label, count]) => ({ label, count, pct: Math.round((count / total) * 100) }))
    .sort((a, b) => b.count - a.count);
}

// قائمة النواقص للتسوق (المنتهي الصلاحية أو الذي بقي منه علبة واحدة أو تنتهي خلال 30 يومًا)
export function computeShoppingList(items) {
  const out = [];
  for (const it of items) {
    const d = daysUntilExpiry(it.expiry);
    const label = `${it.name}${it.dosage ? ' ' + it.dosage : ''}`;
    if (d !== null && d < 0) {
      out.push({ id: it.id, label, reason: 'منتهي الصلاحية — يحتاج استبدال', cls: 'b-r' });
    } else if (d !== null && d <= 30) {
      out.push({ id: it.id, label, reason: `ينتهي خلال ${d} يوم`, cls: 'b-o' });
    } else if ((it.qty || 1) <= 1) {
      out.push({ id: it.id, label, reason: 'متبقي علبة واحدة فقط', cls: 'b-n' });
    }
  }
  return out;
}

export function uniqueFieldValues(items, field) {
  return [...new Set(items.map(i => i[field]).filter(Boolean))].sort();
}

export function findMatchingItem(items, d) {
  const n = norm(d.name);
  const l = norm(d.lot);
  const cands = items.filter(i => norm(i.name) === n && norm(i.dosage) === norm(d.dosage));
  return (
    cands.find(i => l && norm(i.lot) === l) ||
    cands.find(i => i.expiry === d.expiry) ||
    cands[0] ||
    null
  );
}

// مطابقة أدوية الوصفة الطبية (Ordonnance) مع المخزون المنزلي
function matchSub(a, b) {
  return Boolean(a && b && (a.includes(b) || b.includes(a)));
}

function extractNums(s) {
  return (String(s || '').match(/\d+(?:[.,]\d+)?/g) || []).join('|');
}

export function rxMatch(items, presc) {
  const nn = norm(presc.name);
  const nd = norm(presc.dci);
  let best = null;
  for (const it of items) {
    const d = daysUntilExpiry(it.expiry);
    const expired = d !== null && d < 0;
    const ni = norm(it.name);
    const id = norm(it.dci);
    let kind = null;
    if (nn.length > 2 && matchSub(nn, ni)) kind = 'same';
    else if (nd.length > 3 && matchSub(nd, id)) kind = 'alt';
    else if (nn.length > 3 && matchSub(nn, id)) kind = 'alt';
    if (!kind) continue;
    const diffDose = presc.dosage && it.dosage && extractNums(presc.dosage) !== extractNums(it.dosage) ? 1 : 0;
    const score = (kind === 'same' ? 20 : 10) + (expired ? 0 : 5) + (diffDose ? 0 : 2);
    if (!best || score > best.score) {
      best = { it, kind, expired, diffDose, score };
    }
  }
  return best;
}

export function rxStatus(items, presc) {
  const m = rxMatch(items, presc);
  if (!m) return ['b-r', '❌ غير متوفر، تحتاج شراءه'];
  const nm = m.it.name + (m.it.dosage ? ' ' + m.it.dosage : '');
  if (m.expired) return ['b-o', `⚠️ موجود (${nm}) لكنه منتهي الصلاحية، لا تستعمله`];
  if (m.kind === 'same' && !m.diffDose) return ['b-g', `✅ متوفر: ${nm} · ينتهي ${fmtExpiry(m.it.expiry)}`];
  if (m.kind === 'same') return ['b-o', `🔶 متوفر بتركيز مختلف: ${nm}، اسأل الصيدلي`];
  return ['b-o', `🔄 بديل بنفس المادة الفعالة: ${nm}${m.diffDose ? ' (تركيز مختلف)' : ''}، استشر الصيدلي قبل الاستبدال`];
}
