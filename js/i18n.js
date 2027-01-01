// صيدلية البيت v3 — دعم اللغات الثلاث (العربية / الفرنسية / الإنجليزية)
import { KEYS } from './storage.js';

let currentLang = 'ar';
try {
  const saved = localStorage.getItem(KEYS.lang);
  if (saved === 'ar' || saved === 'fr' || saved === 'en') currentLang = saved;
} catch {}

const TR = [
  ['صيدلية البيت — قائمة الأدوية', 'Pharmacie de la Maison — Liste des médicaments', 'Home Pharmacy — Medicine list'],
  ['صيدلية البيت', 'Pharmacie de la Maison', 'Home Pharmacy'],
  ['متابعة ذكية للأدوية وتواريخ الصلاحية', 'Suivi intelligent des médicaments et péremptions', 'Smart medicine & expiry tracker'],
  ['الصيدلية', 'Pharmacie', 'Pharmacy'],
  ['المسح والوصفة', 'Scan & Ordo', 'Scan & Rx'],
  ['المسح', 'Scan', 'Scan'],
  ['المستشار الصحي العائلي', 'Assistant santé familiale', 'Family health assistant'],
  ['المستشار', 'Assistant', 'Assistant'],
  ['محادثة جديدة', 'Nouvelle discussion', 'New chat'],
  ['فتح المحادثة', 'Ouvrir la discussion', 'Open chat'],
  ['إرسال', 'Envoyer', 'Send'],
  ['ربط ومزامنة مع تطبيق Gemini الرسمي', 'Connecter et synchroniser avec Gemini', 'Connect & sync with official Gemini'],
  ['ربط مع تطبيق Gemini الرسمي', 'Connecter à l’app Gemini officielle', 'Connect to official Gemini app'],
  ['مزامنة Google Drive التلقائية لـ Gemini', 'Sync auto Google Drive pour Gemini', 'Auto Google Drive sync for Gemini'],
  ['مزامنة Google Drive', 'Sync Google Drive', 'Google Drive sync'],
  ['نسخ سريع لـ Gemini', 'Copie rapide Gemini', 'Quick copy for Gemini'],
  ['حفظ ومزامنة الآن', 'Enregistrer et synchroniser', 'Save & sync now'],
  ['نسخ الكود وفتح Apps Script', 'Copier le code et ouvrir Apps Script', 'Copy code & open Apps Script'],
  ['نسخ التعليمة الدائمة وفتح Gemini', 'Copier l’instruction et ouvrir Gemini', 'Copy permanent instruction & open Gemini'],
  ['نسخ القائمة وفتح Gemini', 'Copier la liste et ouvrir Gemini', 'Copy list & open Gemini'],
  ['تنزيل ملف (.md)', 'Télécharger le fichier (.md)', 'Download file (.md)'],
  ['مشاركة', 'Partager', 'Share'],
  ['مزامنة', 'Synchroniser', 'Sync'],
  ['التحليلات', 'Analyses', 'Insights'],
  ['الإعدادات', 'Réglages', 'Settings'],
  ['تنتهي خلال 90 يوماً', 'Expirent sous 90 j', 'Expire within 90d'],
  ['تنتهي قريبًا', 'Bientôt expirés', 'Expiring soon'],
  ['منتهية', 'Périmés', 'Expired'],
  ['صالحة', 'Valides', 'Valid'],
  ['صالح', 'Valide', 'Valid'],
  ['غير معروف', 'Inconnu', 'Unknown'],
  ['بحث باسم الدواء أو المادة الفعالة…', 'Rechercher un médicament ou un principe actif…', 'Search by medicine or active ingredient…'],
  ['الأقرب انتهاءً', 'Expiration proche', 'Expiry soonest'],
  ['الاسم (أ-ي)', 'Nom (A-Z)', 'Name (A-Z)'],
  ['الأعلى قيمة', 'Valeur décroissante', 'Highest value'],
  ['الأقل كمية', 'Stock faible', 'Lowest stock'],
  ['كل الأماكن', 'Tous les lieux', 'All places'],
  ['كل الأفراد', 'Toutes les personnes', 'Everyone'],
  ['مسح بالكاميرا', 'Scanner (Caméra)', 'Scan (Camera)'],
  ['من مكتبة الصور', 'Depuis la galerie', 'From photo library'],
  ['مسح وإضافة', 'Scanner et ajouter', 'Scan & add'],
  ['مسح وإزالة', 'Scanner et retirer', 'Scan & remove'],
  ['قص وتعديل الحواف', 'Recadrer les bords', 'Crop & trim edges'],
  ['حفظ القص', 'Enregistrer le recadrage', 'Save crop'],
  ['حذف الصورة', 'Supprimer la photo', 'Remove photo'],
  ['إدخال يدوي', 'Saisie manuelle', 'Manual entry'],
  ['وصفة طبية', 'Ordonnance', 'Prescription'],
  ['مسح وصفة طبية', 'Scanner une ordonnance', 'Scan prescription'],
  ['تصنيف الأدوية', 'Classer les médicaments', 'Classify medicines'],
  ['تصدير PDF', 'Exporter en PDF', 'Export PDF'],
  ['تذكيرات التقويم', 'Rappels calendrier', 'Calendar reminders'],
  ['المزامنة العائلية', 'Synchronisation famille', 'Family sync'],
  ['مشاركة القائمة', 'Partager la liste', 'Share list'],
  ['مفتاح Gemini', 'Clé Gemini', 'Gemini key'],
  ['اختبار الاتصال', 'Tester la connexion', 'Test connection'],
  ['نسخ احتياطي', 'Sauvegarde', 'Backup'],
  ['استعادة', 'Restaurer', 'Restore'],
  ['قائمة النواقص للتسوق', 'Liste de réapprovisionnement', 'Restock shopping list'],
  ['نسخ / مشاركة القائمة', 'Copier / partager la liste', 'Copy / share list'],
  ['توزيع الصلاحية', 'Horizon de péremption', 'Expiry horizon'],
  ['حسب مكان التخزين', 'Par lieu de stockage', 'By storage place'],
  ['تأكيد بيانات الدواء', 'Confirmer les données', 'Confirm medicine details'],
  ['إزالة دواء', 'Retirer un médicament', 'Remove medicine'],
  ['تعديل بيانات الدواء', 'Modifier le médicament', 'Edit medicine'],
  ['اسم الدواء', 'Nom du médicament', 'Medicine name'],
  ['المادة الفعالة', 'Principe actif', 'Active ingredient'],
  ['الجرعة', 'Dosage', 'Dosage'],
  ['الشكل', 'Forme', 'Form'],
  ['رقم الدفعة (Lot)', 'N° de lot', 'Lot number'],
  ['تاريخ الانتهاء', 'Date de péremption', 'Expiry date'],
  ['عدد العلب', 'Nombre de boîtes', 'Boxes'],
  ['السعر (دج)', 'Prix (DA)', 'Price (DZD)'],
  ['مكان التخزين', 'Lieu de stockage', 'Storage place'],
  ['الفرد (لمن الدواء)', 'Personne concernée', 'Family member'],
  ['صورة العلبة', 'Photo de la boîte', 'Box photo'],
  ['ضبط الإطار', 'Cadrer', 'Adjust frame'],
  ['أدخل اسم الدواء', 'Saisissez le nom du médicament', 'Enter medicine name'],
  ['هذا الدواء غير موجود في القائمة', 'Ce médicament est absent de la liste', 'Medicine not found in inventory'],
  ['قيمة الأدوية:', 'Valeur totale :', 'Total value:'],
  ['منتهية الصلاحية:', 'Périmés :', 'Expired:'],
  ['تنتهي قريباً:', 'Expirent bientôt :', 'Expiring soon:'],
  ['نفس المادة الفعالة أيضاً في:', 'Même principe actif dans :', 'Same active ingredient in:'],
  ['تكرار المادة الفعالة', 'Doublon de principe actif', 'Duplicate active ingredient'],
  ['تنبيهات ذكية', 'Alertes intelligentes', 'Smart alerts'],
  ['قريبة الانتهاء', 'Bientôt expirés', 'Expiring soon'],
  ['تكرار مادة فعالة', 'Doublon DCI', 'Duplicate DCI'],
  ['لا تجمع بين أدوية نفس المادة الفعالة في اليوم نفسه دون استشارة الصيدلي.', 'Ne cumulez pas ces médicaments le même jour sans avis du pharmacien.', 'Do not combine medicines with the same active ingredient on the same day without pharmacist advice.'],
  ['لا تجمع بينها في اليوم نفسه دون استشارة الصيدلي.', "Ne les associez pas sans avis du pharmacien.", 'Do not combine without pharmacist advice.'],
  ['الخصوصية والأمان', 'Confidentialité et sécurité', 'Privacy & security'],
  ['حول التطبيق', 'À propos de l’application', 'About the app'],
  ['تطوير وتصميم', 'Développé par', 'Developed by'],
  ['تطوير', 'Développé par', 'By'],
  ['الإصدار', 'Version', 'Version'],
  ['قفل التطبيق برمز PIN', 'Verrouillage par code PIN', 'App PIN lock'],
  ['تفعيل رمز القفل', 'Activer le code PIN', 'Enable PIN'],
  ['تغيير الرمز', 'Changer le code', 'Change PIN'],
  ['القفل التلقائي عند المغادرة', 'Verrouillage automatique', 'Auto-lock on leave'],
  ['يطلب الرمز تلقائيًا عند العودة للتطبيق', 'Demande le code au retour dans l’application', 'Requires PIN when returning to the app'],
  ['غير مفعّل', 'Désactivé', 'Disabled'],
  ['مفعّل — يُطلب الرمز عند الفتح', 'Activé — code requis à l’ouverture', 'Enabled — PIN required on open'],
  ['المزامنة العائلية والذكاء الاصطناعي', 'Synchronisation et IA', 'Family sync & AI'],
  ['المزامنة العائلية (Firebase)', 'Synchronisation famille (Firebase)', 'Family sync (Firebase)'],
  ['محلي على هذا الجهاز', 'Local sur cet appareil', 'Local on this device'],
  ['مفتاح Gemini AI', 'Clé Gemini AI', 'Gemini AI key'],
  ['غير مضبوط — يعتمد حاليًا على OCR المحلي', 'Non configurée — OCR local utilisé', 'Not set — using local OCR'],
  ['التصدير والتذكيرات والنسخ الاحتياطي', 'Export, rappels et sauvegarde', 'Export, reminders & backup'],
  ['نسخ احتياطي مشفّر', 'Sauvegarde chiffrée', 'Encrypted backup'],
  ['المظهر واللغة', 'Apparence et langue', 'Appearance & language'],
  ['مريح للعين في الإضاءة المنخفضة', 'Confortable en faible luminosité', 'Comfortable in low light'],
  ['خلفية شفافة ناعمة (Liquid Glass)', 'Effet verre translucide (Liquid Glass)', 'Translucent Liquid Glass style'],
  ['إعداد', 'Configurer', 'Configure'],
  ['الوضع الداكن', 'Mode sombre', 'Dark mode'],
  ['التأثير الزجاجي', 'Effet verre', 'Glass effect'],
  ['لغة التطبيق', 'Langue de l’application', 'App language'],
  ['تراجع', 'Annuler', 'Undo'],
  ['نعم', 'Oui', 'Yes'],
  ['لا', 'Non', 'No'],
  ['تم', 'OK', 'Done'],
  ['إلغاء', 'Annuler', 'Cancel'],
  ['إغلاق', 'Fermer', 'Close'],
  ['حفظ', 'Enregistrer', 'Save'],
  ['حذف', 'Supprimer', 'Delete'],
  ['إضافة', 'Ajouter', 'Add'],
  ['إزالة', 'Retirer', 'Remove'],
  ['اسأل', 'Demander', 'Ask'],
  ['ربط', 'Lier', 'Link'],
  ['أخرى', 'Autres', 'Other'],
  ['ألم وحمى', 'Douleur et fièvre', 'Pain & fever'],
  ['حساسية', 'Allergie', 'Allergy'],
  ['المعدة والهضم', 'Estomac et digestion', 'Stomach & digestion'],
  ['الجلد والفطريات', 'Peau et mycoses', 'Skin & fungal'],
  ['عدوى (مضادات حيوية)', 'Infections (antibiotiques)', 'Infections (antibiotics)'],
  ['الجهاز التنفسي والسعال', 'Respiratoire et toux', 'Respiratory & cough'],
  ['فيتامينات ومكملات', 'Vitamines et compléments', 'Vitamins & supplements'],
  ['ماذا أستعمل لـ… (صداع، حساسية، حرقة)؟', 'Que prendre pour… (maux de tête, allergie) ?', 'What can I use for… (headache, allergy)?'],
  ['لا توجد أدوية مطابقة.', 'Aucun médicament trouvé.', 'No matching medicines.'],
  ['غير مصنّف', 'Non classé', 'Unclassified'],
  ['الصلاحية:', 'Péremption :', 'Expiry:']
];

const EXACT = {};
const PHRASES = [];
for (const entry of TR) {
  if (/[\s:]/.test(entry[0]) || entry[0].length >= 8) PHRASES.push(entry);
  else EXACT[entry[0]] = entry;
}
PHRASES.sort((a, b) => b[0].length - a[0].length);

const REGEX_RULES = [
  [/حذف (.*) نهائياً؟/g, 'Supprimer $1 définitivement ?', 'Delete $1 permanently?'],
  [/إزالة (.*) من القائمة؟/g, 'Retirer $1 de la liste ?', 'Remove $1 from list?'],
  [/ينتهي بعد (\d+) يوم/g, 'expire dans $1 j', 'expires in $1 d'],
  [/منتهي منذ (\d+) يوم/g, 'périmé depuis $1 j', 'expired $1 d ago'],
  [/لديك (\d+) من (\d+)\./g, 'Vous avez $1 sur $2.', 'You have $1 of $2.'],
  [/\((\d+) يوم\)/g, '($1 j)', '($1 d)'],
  [/ دج/g, ' DA', ' DZD'],
  [/ينتهي (\d{2}\/\d{4})/g, 'expire $1', 'expires $1']
];

export function getLang() {
  return currentLang;
}

export function getAiLangName() {
  return currentLang === 'fr' ? 'الفرنسية' : currentLang === 'en' ? 'الإنجليزية' : 'العربية';
}

export function tr(s) {
  if (currentLang === 'ar' || !s) return s;
  const col = currentLang === 'fr' ? 1 : 2;
  let txt = String(s);
  const trimmed = txt.trim();
  if (EXACT[trimmed]) return txt.replace(trimmed, EXACT[trimmed][col]);
  for (const rule of REGEX_RULES) txt = txt.replace(rule[0], rule[col]);
  for (const pair of PHRASES) {
    if (txt.includes(pair[0])) txt = txt.split(pair[0]).join(pair[col]);
  }
  return txt;
}

function translateTextNode(node) {
  if (node._origAr === undefined) node._origAr = node.nodeValue;
  const next = currentLang === 'ar' ? node._origAr : tr(node._origAr);
  if (node.nodeValue !== next) node.nodeValue = next;
}

export function translateSubtree(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  nodes.forEach(translateTextNode);
  if (root.querySelectorAll) {
    root.querySelectorAll('[placeholder]').forEach(el => {
      if (el._origPh === undefined) el._origPh = el.getAttribute('placeholder');
      el.setAttribute('placeholder', currentLang === 'ar' ? el._origPh : tr(el._origPh));
    });
  }
}

export function initI18nObserver() {
  const obs = new MutationObserver(mutations => {
    if (currentLang === 'ar') return;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType === 3) translateTextNode(node);
        else if (node.nodeType === 1) translateSubtree(node);
      }
    }
  });
  obs.observe(document.body, { childList: true, subtree: true });
}

export function setLang(lang, onAfter) {
  currentLang = lang === 'fr' || lang === 'en' ? lang : 'ar';
  try { localStorage.setItem(KEYS.lang, currentLang); } catch {}
  document.documentElement.lang = currentLang;
  document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
  document.title = currentLang === 'fr' ? 'Pharmacie de la Maison' : currentLang === 'en' ? 'Home Pharmacy' : 'صيدلية البيت';
  const btn = document.getElementById('langTopBtn');
  if (btn) btn.textContent = currentLang === 'fr' ? 'FR' : currentLang === 'en' ? 'EN' : 'ع';
  const sel = document.getElementById('langSelect');
  if (sel) sel.value = currentLang;
  if (typeof onAfter === 'function') onAfter();
  translateSubtree(document.body);
}
