// 2D plan: an SVG of the wall to scale (1 SVG unit = 1 cm), plus the nail table rows.
// Pure string building, no DOM, so it can be tested in Node.

import { formatLength } from './units.js';
import { nailRows } from './layout.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f1 = (v) => (Math.round(v * 100) / 100).toString();

export function nailTableRows(computed, layout, unit) {
  const W = layout.wall.width;
  return computed.nails.map((n) => ({
    n: n.n,
    label: n.label,
    side: n.side,
    fromLeft: formatLength(n.x, unit),
    fromRight: formatLength(W - n.x, unit),
    height: formatLength(n.y, unit),
    hanger: n.hanger,
  }));
}

// Greedy label tiers: put each label on the first tier where it does not hit the previous one.
function tierLabels(items, minGap) {
  const lastEnd = [];
  return items.map((it) => {
    let t = 0;
    while (lastEnd[t] !== undefined && lastEnd[t] + minGap > it.start) t += 1;
    lastEnd[t] = it.end;
    return t;
  });
}

export function renderPlanSVG(computed, layout, unit) {
  const W = layout.wall.width;
  const { placed, nails, furniture, group } = computed;
  const tops = [0];
  if (group) tops.push(group.top);
  if (furniture) tops.push(furniture.top);
  const autoH = Math.max(200, Math.max(...tops) + 35);
  const H = layout.wall.height || autoH;
  const fs = Math.min(40, Math.max(6, W / 25));
  const fmtN = (cm) => formatLength(cm, unit, { suffix: false });

  // x labels under the floor, in tiers
  const xs = nails
    .map((n) => ({ n, text: fmtN(n.x) }))
    .sort((a, b) => a.n.x - b.n.x)
    .map((o) => {
      const w = o.text.length * fs * 0.58;
      return { ...o, start: o.n.x - w / 2, end: o.n.x + w / 2 };
    });
  const xt = tierLabels(xs, fs * 0.6);
  const tiers = xs.length ? Math.max(...xt) + 1 : 0;

  // height labels on the left, pushed apart when close
  const rows = nailRows(nails).sort((a, b) => b - a); // top first
  const rowLabels = [];
  let lastY = -Infinity;
  for (const y of rows) {
    const text = fmtN(y);
    let sy = H - y; // svg distance from the wall top
    if (sy < lastY + fs * 1.15) sy = lastY + fs * 1.15;
    lastY = sy;
    rowLabels.push({ y, sy, text });
  }
  const maxRowChars = Math.max(3, ...rowLabels.map((r) => r.text.length));

  const ML = fs * (maxRowChars * 0.62 + 1.6);
  const MR = fs * 1.2;
  const MT = fs * 1.4;
  const MB = fs * (1.2 + tiers * 1.25 + 2.8 + 1.6);
  const vbW = W + ML + MR;
  const vbH = H + MT + MB;
  const X = (x) => ML + x;
  const Y = (y) => MT + (H - y);

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(vbW)} ${f1(vbH)}" class="plan-svg" role="img" aria-label="Wall plan with ${nails.length} nails" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">`);
  out.push(`<rect x="0" y="0" width="${f1(vbW)}" height="${f1(vbH)}" fill="#ffffff"/>`);

  // wall
  out.push(`<rect class="wall" x="${f1(X(0))}" y="${f1(Y(H))}" width="${f1(W)}" height="${f1(H)}" fill="#f7f6f3" stroke="none"/>`);
  out.push(`<line x1="${f1(X(0))}" y1="${f1(Y(0))}" x2="${f1(X(0))}" y2="${f1(Y(H))}" stroke="#222" stroke-width="${f1(fs * 0.12)}"/>`);
  out.push(`<line x1="${f1(X(W))}" y1="${f1(Y(0))}" x2="${f1(X(W))}" y2="${f1(Y(H))}" stroke="#222" stroke-width="${f1(fs * 0.12)}"/>`);
  if (layout.wall.height) {
    out.push(`<line x1="${f1(X(0))}" y1="${f1(Y(H))}" x2="${f1(X(W))}" y2="${f1(Y(H))}" stroke="#222" stroke-width="${f1(fs * 0.12)}"/>`);
  } else {
    out.push(`<line x1="${f1(X(0))}" y1="${f1(Y(H))}" x2="${f1(X(W))}" y2="${f1(Y(H))}" stroke="#999" stroke-width="${f1(fs * 0.08)}" stroke-dasharray="${f1(fs * 0.5)} ${f1(fs * 0.5)}"/>`);
  }

  // level lines through each nail row
  for (const r of rowLabels) {
    out.push(`<line class="level" x1="${f1(X(0))}" y1="${f1(Y(r.y))}" x2="${f1(X(W))}" y2="${f1(Y(r.y))}" stroke="#d0021b" stroke-opacity="0.22" stroke-width="${f1(fs * 0.07)}" stroke-dasharray="${f1(fs * 0.6)} ${f1(fs * 0.4)}"/>`);
  }

  // furniture
  if (furniture) {
    const fx = furniture.left;
    out.push(`<rect class="furniture" x="${f1(X(fx))}" y="${f1(Y(furniture.top))}" width="${f1(furniture.width)}" height="${f1(furniture.top)}" fill="#ece6da" stroke="#8a7a5c" stroke-width="${f1(fs * 0.12)}" stroke-dasharray="${f1(fs * 0.5)} ${f1(fs * 0.25)}"/>`);
    out.push(`<text x="${f1(X(fx + furniture.width / 2))}" y="${f1(Y(furniture.top / 2) + fs * 0.35)}" font-size="${f1(fs)}" text-anchor="middle" fill="#6b5d43">${esc(furniture.label)}</text>`);
    out.push(`<text x="${f1(X(fx + furniture.width) - fs * 0.3)}" y="${f1(Y(furniture.top) + fs * 1.1)}" font-size="${f1(fs * 0.8)}" text-anchor="end" fill="#6b5d43">top ${esc(fmtN(furniture.top))}</text>`);
  }

  // paintings
  for (const p of placed) {
    out.push(`<rect class="painting" x="${f1(X(p.left))}" y="${f1(Y(p.top))}" width="${f1(p.width)}" height="${f1(p.height)}" fill="#dfeaf5" stroke="#1d3f66" stroke-width="${f1(fs * 0.14)}"/>`);
    out.push(`<text x="${f1(X(p.cx))}" y="${f1(Y(p.cy) + fs * 0.4)}" font-size="${f1(fs * 1.15)}" font-weight="600" text-anchor="middle" fill="#1d3f66">${esc(p.label)}</text>`);
    const pn = nails.filter((n) => n.paintingIndex === p.index);
    if (p.hanger.type === 'wire' && pn[0]) {
      const n = pn[0];
      const wy = Math.max(p.bottom + p.height * 0.25, n.y - Math.min(p.height * 0.18, 12));
      out.push(`<polyline points="${f1(X(p.left + p.width * 0.08))},${f1(Y(wy))} ${f1(X(n.x))},${f1(Y(n.y))} ${f1(X(p.right - p.width * 0.08))},${f1(Y(wy))}" fill="none" stroke="#1d3f66" stroke-opacity="0.55" stroke-width="${f1(fs * 0.07)}"/>`);
    } else if (p.hanger.type === 'drings') {
      for (const n of pn) out.push(`<circle cx="${f1(X(n.x))}" cy="${f1(Y(n.y) + fs * 0.45)}" r="${f1(fs * 0.45)}" fill="none" stroke="#1d3f66" stroke-opacity="0.6" stroke-width="${f1(fs * 0.08)}"/>`);
    }
  }

  // x ordinate lines and labels
  const floorY = Y(0);
  xs.forEach((o, i) => {
    const ly = floorY + fs * (1.2 + xt[i] * 1.25);
    out.push(`<line class="dim" x1="${f1(X(o.n.x))}" y1="${f1(Y(o.n.y))}" x2="${f1(X(o.n.x))}" y2="${f1(ly - fs * 0.85)}" stroke="#d0021b" stroke-opacity="0.45" stroke-width="${f1(fs * 0.06)}" stroke-dasharray="${f1(fs * 0.3)} ${f1(fs * 0.25)}"/>`);
    out.push(`<text x="${f1(X(o.n.x))}" y="${f1(ly)}" font-size="${f1(fs * 0.9)}" text-anchor="middle" fill="#b00018" font-weight="600">${esc(o.text)}</text>`);
  });

  // height labels and leaders
  for (const r of rowLabels) {
    const firstNail = nails.filter((n) => Math.abs(n.y - r.y) < 0.1).sort((a, b) => a.x - b.x)[0];
    const lx = X(0) - fs * 0.5;
    const ty = MT + r.sy;
    out.push(`<line class="dim" x1="${f1(X(0))}" y1="${f1(Y(r.y))}" x2="${f1(X(firstNail ? firstNail.x : 0))}" y2="${f1(Y(r.y))}" stroke="#d0021b" stroke-opacity="0.55" stroke-width="${f1(fs * 0.07)}"/>`);
    if (Math.abs(ty - Y(r.y)) > 0.01) {
      out.push(`<line x1="${f1(lx + fs * 0.2)}" y1="${f1(ty - fs * 0.3)}" x2="${f1(X(0))}" y2="${f1(Y(r.y))}" stroke="#b00018" stroke-opacity="0.5" stroke-width="${f1(fs * 0.05)}"/>`);
    }
    out.push(`<text x="${f1(lx)}" y="${f1(ty + fs * 0.32)}" font-size="${f1(fs * 0.9)}" text-anchor="end" fill="#b00018" font-weight="600">${esc(r.text)}</text>`);
  }

  // nails on top
  for (const n of nails) {
    const cx = X(n.x);
    const cy = Y(n.y);
    out.push(`<circle class="nail-ring" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(fs * 0.55)}" fill="none" stroke="#d0021b" stroke-width="${f1(fs * 0.09)}"/>`);
    out.push(`<circle class="nail-dot" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(fs * 0.22)}" fill="#d0021b"/>`);
    const bx = cx + fs * 0.95;
    const by = cy - fs * 0.95;
    out.push(`<circle cx="${f1(bx)}" cy="${f1(by)}" r="${f1(fs * 0.62)}" fill="#111"/>`);
    out.push(`<text x="${f1(bx)}" y="${f1(by + fs * 0.27)}" font-size="${f1(fs * 0.75)}" font-weight="700" text-anchor="middle" fill="#fff">${n.n}</text>`);
  }

  // floor and wall width dimension
  out.push(`<line x1="${f1(X(0) - fs)}" y1="${f1(floorY)}" x2="${f1(X(W) + fs * 0.6)}" y2="${f1(floorY)}" stroke="#222" stroke-width="${f1(fs * 0.25)}"/>`);
  const dimY = floorY + fs * (1.2 + tiers * 1.25 + 0.9);
  const arrow = fs * 0.5;
  out.push(`<g class="width-dim" stroke="#222" stroke-width="${f1(fs * 0.08)}" fill="none">`);
  out.push(`<line x1="${f1(X(0))}" y1="${f1(dimY)}" x2="${f1(X(W))}" y2="${f1(dimY)}"/>`);
  out.push(`<polyline points="${f1(X(0) + arrow)},${f1(dimY - arrow * 0.6)} ${f1(X(0))},${f1(dimY)} ${f1(X(0) + arrow)},${f1(dimY + arrow * 0.6)}"/>`);
  out.push(`<polyline points="${f1(X(W) - arrow)},${f1(dimY - arrow * 0.6)} ${f1(X(W))},${f1(dimY)} ${f1(X(W) - arrow)},${f1(dimY + arrow * 0.6)}"/>`);
  out.push(`<line x1="${f1(X(0))}" y1="${f1(floorY)}" x2="${f1(X(0))}" y2="${f1(dimY + fs * 0.6)}" stroke-opacity="0.4"/>`);
  out.push(`<line x1="${f1(X(W))}" y1="${f1(floorY)}" x2="${f1(X(W))}" y2="${f1(dimY + fs * 0.6)}" stroke-opacity="0.4"/>`);
  out.push(`</g>`);
  const wText = formatLength(W, unit);
  const wTextW = wText.length * fs * 0.6 + fs;
  out.push(`<rect x="${f1(X(W / 2) - wTextW / 2)}" y="${f1(dimY - fs * 0.75)}" width="${f1(wTextW)}" height="${f1(fs * 1.5)}" fill="#ffffff"/>`);
  out.push(`<text x="${f1(X(W / 2))}" y="${f1(dimY + fs * 0.35)}" font-size="${f1(fs)}" text-anchor="middle" fill="#222" font-weight="600">${esc(wText)}</text>`);
  const refY = dimY + fs * 1.8;
  out.push(`<text x="${f1(X(0))}" y="${f1(refY)}" font-size="${f1(fs * 0.85)}" text-anchor="start" fill="#444">${esc(layout.wall.leftRef)}</text>`);
  out.push(`<text x="${f1(X(W))}" y="${f1(refY)}" font-size="${f1(fs * 0.85)}" text-anchor="end" fill="#444">${esc(layout.wall.rightRef)}</text>`);

  out.push('</svg>');
  return out.join('\n');
}
