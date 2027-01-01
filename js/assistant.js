// صيدلية البيت v3.3 — المستشار الصحي العائلي + جسر الربط مع حساب Gemini الرسمي
import { getAiLangName } from './i18n.js';
import {
  classifyMed,
  daysUntilExpiry,
  esc,
  fmtExpiry,
  getDuplicateDciGroups,
  norm
} from './meds.js';
import { KEYS, downloadFile } from './storage.js';
import { aiChat } from './scanner.js';

const CHAT_KEY = 'meds-chat-v3';
const MAX_MESSAGES = 30;

export const QUICK_PROMPTS = [
  'ما الذي يناسب الصداع أو الحمى من صيدلية البيت؟',
  'هل يوجد تداخل دوائي بين أدويتي الحالية؟',
  'ماذا أستعمل لحرقة المعدة أو ألم البطن؟',
  'ما الأدوية المناسبة للحساسية أو الرشح عندي؟',
  'أعطني ملخصًا سريعًا لصيدلية بيتي وما ينقصها الأساسي'
];

export function loadChatHistory() {
  try {
    const raw = localStorage.getItem(CHAT_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.slice(-MAX_MESSAGES) : [];
  } catch {
    return [];
  }
}

export function saveChatHistory(messages) {
  try {
    localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-MAX_MESSAGES)));
  } catch {}
}

export function clearChatHistory() {
  try { localStorage.removeItem(CHAT_KEY); } catch {}
}

// بناء سياق مخزون صيدلية البيت الحيّ بدقة للذكاء الاصطناعي
export function buildInventoryContext(items) {
  const valid = [];
  const soon = [];
  const expired = [];

  for (const it of items) {
    const d = daysUntilExpiry(it.expiry);
    const c = classifyMed(it);
    const parts = [
      `${it.name}${it.dosage ? ' ' + it.dosage : ''}`,
      it.dci ? `المادة الفعالة: ${it.dci}` : '',
      it.form ? `الشكل: ${it.form}` : '',
      `العدد: ${it.qty || 1}`,
      it.expiry ? `الانتهاء: ${fmtExpiry(it.expiry)}` : 'الانتهاء: غير محدد',
      c?.g ? `الفئة: ${c.g}` : '',
      it.who ? `مخصّص لـ: ${it.who}` : '',
      it.loc ? `المكان: ${it.loc}` : ''
    ].filter(Boolean);

    const line = '- ' + parts.join(' | ');
    if (d !== null && d < 0) expired.push(line + ` [منتهي منذ ${Math.abs(d)} يوم — ممنوع الاستعمال]`);
    else if (d !== null && d <= 90) soon.push(line + ` [ينتهي بعد ${d} يوم]`);
    else valid.push(line);
  }

  const dups = getDuplicateDciGroups(items);
  const dupLines = dups.map(g => `- تكرار المادة الفعالة (${g.dci}): ${g.names.join('، ')}`);

  return {
    validCount: valid.length + soon.length,
    expiredCount: expired.length,
    text: [
      `تاريخ التحديث: ${new Date().toLocaleDateString('ar-DZ', { year: 'numeric', month: 'long', day: 'numeric' })}`,
      '',
      `## الأدوية الصالحة المتوفرة (${valid.length}):`,
      valid.length ? valid.join('\n') : '- لا توجد أدوية مسجّلة.',
      '',
      ...(soon.length ? [`## أدوية صالحة لكنها تنتهي خلال 90 يومًا (${soon.length}):`, soon.join('\n'), ''] : []),
      ...(expired.length ? [`## أدوية منتهية الصلاحية — يُمنع اقتراحها (${expired.length}):`, expired.join('\n'), ''] : []),
      ...(dupLines.length ? ['## تنبيهات تكرار المادة الفعالة:', dupLines.join('\n'), ''] : [])
    ].join('\n')
  };
}

function buildSystemInstruction(items) {
  const ctx = buildInventoryContext(items);
  return `أنت «مستشار صيدلية البيت»، مساعد صيدلاني عائلي ذكي وحريص على السلامة.
المستخدم يتحدث معك حول الصحة العائلية، ولديك القائمة الحيّة المحدّثة لأدوية بيته في الأسفل.

قواعد صارمة يجب الالتزام بها دائمًا:
1. اعتمد على القائمة الحيّة أدناه عند ذكر ما هو متوفر في المنزل؛ لا تدّعِ توفر دواء غير موجود فيها.
2. يُمنع منعًا باتًا اقتراح استعمال أي دواء منتهي الصلاحية، بل نبّه المستخدم إذا سأل عنه بضرورة التخلص منه.
3. راقب تكرار المادة الفعالة (DCI) والتداخلات الدوائية المحتملة بين الأدوية الموجودة في البيت وحذّر منها بوضوح.
4. هذه إرشادات تثقيفية عامة وليست وصفة طبية: لا تصف جرعات مخصّصة للأطفال الصغار أو الحوامل أو المرضعات أو مرضى الكبد/الكلى، وانصح دائمًا باستشارة الطبيب أو الصيدلي في الأعراض الشديدة أو المستمرة أو المضادات الحيوية.
5. أجب بلغة ${getAiLangName()} بأسلوب واضح، منظّم بنقاط مختصرة، ودافئ ومطمئن للعائلة.

=== مخزون صيدلية البيت الحالي ===
${ctx.text}`;
}

// إرسال رسالة في المحادثة العائلية (مع بديل محلي عند غياب مفتاح Gemini)
export async function askFamilyAssistant(history, userMessage, items) {
  const hasKey = Boolean((localStorage.getItem(KEYS.gkey) || '').trim());
  if (!hasKey) {
    const nq = norm(userMessage);
    const hits = items.filter(it => {
      const d = daysUntilExpiry(it.expiry);
      if (d !== null && d < 0) return false;
      const c = classifyMed(it);
      return norm(`${it.name} ${it.dci} ${c?.g || ''} ${c?.u || ''}`).includes(nq);
    });
    const text = hits.length
      ? 'نتيجة البحث المحلي في صيدلية بيتك (بدون مفتاح Gemini):\n' +
        hits.map(it => {
          const c = classifyMed(it);
          return `• **${it.name}${it.dosage ? ' ' + it.dosage : ''}**: ${c?.u || it.dci || 'متوفر'}${c?.c ? ` — ⚠️ ${c.c}` : ''}`;
        }).join('\n') +
        '\n\nللمحادثة الذكية الكاملة وتحليل التداخلات، أضف مفتاح Gemini من تبويب «الإعدادات».'
      : 'لم يُعثر على تطابق محلي مباشر. أضف مفتاح Gemini في تبويب «الإعدادات» لتفعيل المحادثة الصحية العائلية الذكية.';
    return { reply: text, model: 'محلي' };
  }

  const systemInstruction = buildSystemInstruction(items);
  const recentTurns = [...history.slice(-12), { role: 'user', text: userMessage }];
  return aiChat(systemInstruction, recentTurns, { temperature: 0.3, fast: true });
}

// ---------- جسر الربط مع حساب Gemini الرسمي (gemini.google.com / Skills / Drive) ----------
export function buildGeminiMemoryPrompt(items) {
  const ctx = buildInventoryContext(items);
  return [
    'احفظ هذه القائمة كمرجع دائم لصيدلية بيتي واستعملها تلقائيًا في كل محادثاتنا المتعلقة بالصحة العائلية، مع التحذير من أي تداخل دوائي أو تكرار للمادة الفعالة، وعدم اقتراح أي دواء منتهي الصلاحية أبدًا:',
    '',
    ctx.text
  ].join('\n');
}

export function buildGeminiMarkdownFile(items) {
  const ctx = buildInventoryContext(items);
  return [
    '# صيدلية البيت — قائمة الأدوية المحدّثة لـ Gemini',
    '',
    '> استخدم هذا الملف كمرجع دائم في محادثات الصحة العائلية (عبر Gemini Skills أو Google Drive). لا تقترح أبدًا أي دواء منتهي الصلاحية، ونبّه لتكرار المادة الفعالة.',
    '',
    ctx.text
  ].join('\n');
}

export function downloadGeminiMarkdown(items) {
  const stamp = new Date().toISOString().slice(0, 10);
  downloadFile(`home-pharmacy-gemini-${stamp}.md`, buildGeminiMarkdownFile(items), 'text/markdown;charset=utf-8');
}

// تنسيق آمن وخفيف لردود Gemini (نقاط وعريض وفقرات بدون ثغرات XSS)
export function formatAssistantHtml(text) {
  const safe = esc(text || '');
  return safe
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^\s*[-•*]\s+(.+)$/gm, '<div class="chat-bullet">• $1</div>')
    .replace(/\n{2,}/g, '<br><br>')
    .replace(/\n/g, '<br>');
}
