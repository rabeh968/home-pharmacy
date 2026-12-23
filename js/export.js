// صيدلية البيت v3 — تصدير PDF (A4) وتذكيرات التقويم (.ics)
import { getLang } from './i18n.js';
import {
  classifyMed,
  computeSummary,
  daysUntilExpiry,
  endOfMonth,
  esc,
  fmtExpiry,
  fnum,
  getPdfStatusStyle
} from './meds.js';
import { downloadFile } from './storage.js';

export function buildIcsText(items) {
  const now = new Date();
  const pad = x => String(x).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//home-pharmacy//AR', 'CALSCALE:GREGORIAN'];
  let count = 0;

  for (const it of items) {
    const end = endOfMonth(it.expiry);
    if (!end || end < now) continue;
    count++;
    const nextDay = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
    const ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    const title = `انتهاء صلاحية: ${it.name}${it.dosage ? ' ' + it.dosage : ''}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${it.id}@home-pharmacy`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(end)}`,
      `DTEND;VALUE=DATE:${ymd(nextDay)}`,
      `SUMMARY:${title}`,
      `DESCRIPTION:${it.lot ? 'Lot ' + it.lot + ' — ' : ''}يُنصح بالتخلص من الدواء بعد هذا التاريخ.`
    );
    for (const [trig, lbl] of [['-P30D', 'بعد 30 يومًا'], ['-P7D', 'بعد 7 أيام'], ['PT9H', 'اليوم']]) {
      lines.push('BEGIN:VALARM', `TRIGGER:${trig}`, 'ACTION:DISPLAY', `DESCRIPTION:${title} (${lbl})`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return count ? lines.join('\r\n') : '';
}

export function exportCalendarIcs(items) {
  const text = buildIcsText(items);
  if (!text) return false;
  downloadFile('medicines-expiry.ics', text, 'text/calendar');
  return true;
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing && existing.dataset.loaded === '1') return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => { s.dataset.loaded = '1'; resolve(); };
    s.onerror = () => reject(new Error('تعذّر تحميل أداة PDF'));
    document.head.appendChild(s);
  });
}

export async function buildInventoryPdf(items, avatarSrc) {
  if (!window.html2canvas) {
    await loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js').catch(() => {});
  }
  if (!window.jspdf) {
    await loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js').catch(() => {});
  }
  if (!window.html2canvas || !window.jspdf) {
    throw new Error('تعذّر تحميل أداة PDF. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.');
  }

  const list = [...items].sort((a, b) => String(a.expiry || '9999').localeCompare(String(b.expiry || '9999')));
  const summary = computeSummary(list);
  const W = 794;
  const H = 1123;
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:absolute;left:-10000px;top:0';
  document.body.appendChild(wrap);

  const counts = [0, 0, 0, 0];
  for (const it of list) {
    const d = daysUntilExpiry(it.expiry);
    if (d === null) counts[3]++;
    else if (d < 0) counts[0]++;
    else if (d <= 90) counts[1]++;
    else counts[2]++;
  }

  const dir = getLang() === 'ar' ? 'rtl' : 'ltr';
  const fontCss = `font-family:Tajawal,system-ui,-apple-system,'Segoe UI',Tahoma,Arial,sans-serif;direction:${dir};color:#172721;`;
  const dt = new Date().toLocaleDateString('fr-FR');
  const chip = (n, t, c, b) =>
    `<div style="flex:1;background:${b};color:${c};border-radius:12px;padding:10px;text-align:center"><div style="font-size:22px;font-weight:800">${n}</div><div style="font-size:12px">${t}</div></div>`;

  const valLine = summary.totalValue
    ? `<div style="margin:0 0 10px;font-size:13px">💰 قيمة الأدوية: <bdi>${fnum(summary.totalValue)} دج</bdi>${summary.expiredValue ? ` · منتهية: <bdi>${fnum(summary.expiredValue)} دج</bdi>` : ''}</div>`
    : '';

  const HEAD = `
    <div style="background:#14795c;color:#fff;border-radius:14px;padding:18px 22px;display:flex;justify-content:space-between;align-items:center">
      <div style="display:flex;align-items:center;gap:12px">
        ${avatarSrc ? `<img src="${avatarSrc}" style="width:62px;height:72px;border-radius:12px;object-fit:cover;object-position:top;border:3px solid #fff">` : ''}
        <div>
          <div style="font-size:24px;font-weight:800">صيدلية البيت — قائمة الأدوية</div>
          <div style="font-size:13px;opacity:.9;margin-top:4px">تاريخ التقرير: <bdi>${dt}</bdi></div>
        </div>
      </div>
      <div style="text-align:center">
        <div style="font-size:32px;font-weight:800">${list.length}</div>
        <div style="font-size:12px">دواء</div>
      </div>
    </div>
    <div style="display:flex;gap:8px;margin:12px 0">
      ${chip(counts[2], 'صالحة', '#14795c', '#e4f3ee')}
      ${chip(counts[1], 'تنتهي خلال 90 يوماً', '#c27608', '#fdf1de')}
      ${chip(counts[0], 'منتهية', '#c53b2d', '#fbe9e6')}
      ${chip(counts[3], 'بلا تاريخ', '#61786e', '#eef3f0')}
    </div>
    ${valLine}`;

  const cs = 'padding:0 6px;text-align:center;';
  const COLS = `<div style="display:flex;align-items:center;background:#f1f5f3;border-radius:8px;padding:7px 10px;font-size:11px;color:#556960;font-weight:700">
    <div style="width:88px;${cs}">الصورة</div>
    <div style="flex:1;padding:0 6px">الدواء</div>
    <div style="width:80px;${cs}">الدفعة</div>
    <div style="width:80px;${cs}">الانتهاء</div>
    <div style="width:44px;${cs}">العدد</div>
    <div style="width:112px;${cs}">الحالة</div>
  </div>`;

  const rowHtml = it => {
    const ml = [it.loc ? `📍 ${it.loc}` : '', it.who ? `👤 ${it.who}` : '', it.price ? `💰 ${fnum(it.price)} دج` : ''].filter(Boolean).join(' · ');
    const c = classifyMed(it);
    const s = getPdfStatusStyle(it.expiry);
    const ex = it.expiry ? fmtExpiry(it.expiry) : '—';
    const im = it.img
      ? `<img src="${it.img}" style="height:60px;max-width:84px;border-radius:7px;object-fit:cover">`
      : '<div style="height:60px;width:60px;border-radius:7px;background:#eef3f0;margin:0 auto"></div>';
    return `<div style="display:flex;align-items:center;padding:8px 10px;border-bottom:1px solid #e4ebe7;min-height:74px">
      <div style="width:88px;text-align:center">${im}</div>
      <div style="flex:1;padding:0 6px">
        <div style="font-size:15px;font-weight:800"><bdi>${esc(it.name)}${it.dosage ? ' ' + esc(it.dosage) : ''}</bdi></div>
        <div style="font-size:12px;color:#556960;margin-top:2px"><bdi>${esc([it.dci, it.form].filter(Boolean).join(' · '))}</bdi></div>
        ${c ? `<div style="font-size:12px;color:#14795c;font-weight:700;margin-top:2px"><bdi>${esc(c.u)}</bdi></div>` : ''}
        ${ml ? `<div style="font-size:11px;color:#556960;margin-top:2px"><bdi>${esc(ml)}</bdi></div>` : ''}
      </div>
      <div style="width:80px;font-size:12px;${cs}"><bdi>${esc(it.lot || '—')}</bdi></div>
      <div style="width:80px;font-size:13.5px;font-weight:800;${cs}"><bdi>${ex}</bdi></div>
      <div style="width:44px;font-size:14px;${cs}">${it.qty || 1}</div>
      <div style="width:112px;${cs}"><span style="display:inline-block;background:${s[1]};color:${s[0]};border-radius:999px;padding:4px 10px;font-size:11.5px;font-weight:700">${s[2]}</span></div>
    </div>`;
  };

  const pages = [];
  const newPage = first => {
    const p = document.createElement('div');
    p.style.cssText = `width:${W}px;height:${H}px;box-sizing:border-box;padding:34px 36px 56px;background:#fff;position:relative;overflow:hidden;${fontCss}`;
    p.innerHTML = (first ? HEAD : '') + COLS;
    wrap.appendChild(p);
    pages.push(p);
    return p;
  };

  let page = newPage(true);
  for (const it of list) {
    page.insertAdjacentHTML('beforeend', rowHtml(it));
    const lastRow = page.lastElementChild;
    if (lastRow.getBoundingClientRect().bottom - page.getBoundingClientRect().top > H - 60) {
      lastRow.remove();
      page = newPage(false);
      page.insertAdjacentHTML('beforeend', rowHtml(it));
    }
  }

  pages.forEach((pg, i) => {
    pg.insertAdjacentHTML(
      'beforeend',
      `<div style="position:absolute;bottom:20px;left:36px;right:36px;display:flex;justify-content:space-between;font-size:11px;color:#82948c;border-top:1px solid #e4ebe7;padding-top:8px">
        <span>صيدلية البيت</span><span><bdi>${i + 1} / ${pages.length}</bdi></span>
      </div>`
    );
  });

  await Promise.all(Array.from(wrap.querySelectorAll('img')).map(img => (img.decode ? img.decode().catch(() => {}) : 0)));
  const pdf = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
  for (let i = 0; i < pages.length; i++) {
    const canvas = await window.html2canvas(pages[i], { scale: 2, backgroundColor: '#ffffff', useCORS: true });
    if (i) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 595.28, 841.89);
  }
  wrap.remove();
  return pdf.output('blob');
}
