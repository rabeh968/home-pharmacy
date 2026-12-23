// صيدلية البيت v3 — الرسوم البيانية (SVG) ومؤشرات التوزيع
import { esc } from './meds.js';

export function drawExpiryChart(container, buckets) {
  if (!container) return;
  const total = buckets.reduce((s, b) => s + b.count, 0);
  if (!total) {
    container.innerHTML = '<p class="empty">أضف أدوية بتواريخ انتهاء ليظهر مخطط الصلاحية.</p>';
    return;
  }

  const maxVal = Math.max(1, ...buckets.map(b => b.count));
  const W = 340;
  const H = 132;
  const bw = 44;
  const gap = (W - buckets.length * bw) / (buckets.length + 1);

  const bars = buckets.map((b, i) => {
    const h = (b.count / maxVal) * 76;
    const x = gap + i * (bw + gap);
    const barH = Math.max(h, b.count ? 6 : 3);
    const y = 96 - barH;
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${barH.toFixed(1)}" rx="9" fill="${b.color}" opacity="${b.count ? 0.92 : 0.22}"/>
      <text x="${(x + bw / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" font-size="11" font-weight="700" fill="var(--ink)" text-anchor="middle">${b.count}</text>
      <text x="${(x + bw / 2).toFixed(1)}" y="${H - 12}" font-size="9.5" fill="var(--mute)" text-anchor="middle">${esc(b.label)}</text>
    `;
  }).join('');

  container.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="توزيع صلاحية الأدوية">${bars}</svg>`;
}

export function renderMeters(container, rows, emptyText) {
  if (!container) return;
  if (!rows.length) {
    container.innerHTML = `<p class="empty">${esc(emptyText)}</p>`;
    return;
  }
  container.innerHTML = `<div class="meter-list">${rows.map(r => `
    <div class="meter-row">
      <div class="meter-head">
        <span>${esc(r.label)}</span>
        <span class="muted">${r.count} (${r.pct}%)</span>
      </div>
      <div class="meter-track"><div class="meter-fill" style="width:${r.pct}%"></div></div>
    </div>
  `).join('')}</div>`;
}
