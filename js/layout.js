// Layout model and nail math. Pure module (no DOM), shared by the app, make-link.mjs and the tests.
//
// Coordinates on the wall, all in centimetres:
//   x = distance to the right of the LEFT reference point, measured along the wall
//   y = height above the floor
// See SCHEMA.md for the JSON format.

import { CM_PER_IN, formatLength } from './units.js';

export const SCHEMA_VERSION = 1;
export const DEFAULT_CENTER_HEIGHT = 145; // gallery standard, about 57 in, floor to the middle of the group
export const DEFAULT_GAP = 8;
export const DEFAULT_FURNITURE_GAP = 22;
export const ARRANGEMENTS = ['single', 'row', 'grid', 'custom'];
export const ALIGNS = ['center', 'top', 'bottom'];
export const ANCHORS = ['wall', 'furniture'];
export const HANGERS = ['wire', 'drings', 'sawtooth'];

const HANGER_ALIASES = {
  wire: 'wire',
  drings: 'drings',
  'd-rings': 'drings',
  'd-ring': 'drings',
  dring: 'drings',
  rings: 'drings',
  hooks: 'drings',
  'two-hooks': 'drings',
  twohooks: 'drings',
  sawtooth: 'sawtooth',
  hook: 'sawtooth',
  'single-hook': 'sawtooth',
  singlehook: 'sawtooth',
};

const ALIGN_ALIASES = { center: 'center', centers: 'center', middle: 'center', top: 'top', tops: 'top', bottom: 'bottom', bottoms: 'bottom' };

function num(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function pos(v, fallback = null) {
  const n = num(v, null);
  return n !== null && n > 0 ? n : fallback;
}

function str(v, fallback = '') {
  if (v === null || v === undefined) return fallback;
  const s = String(v).trim();
  return s === '' ? fallback : s;
}

export function letterLabel(i) {
  let s = '';
  let n = i;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export function defaultHanger(type, width) {
  if (type === 'drings') return { type: 'drings', drop: 8, spacing: Math.round(Math.max(width * 0.6, 5)) };
  if (type === 'sawtooth') return { type: 'sawtooth', drop: 2 };
  return { type: 'wire', drop: 10 };
}

export function newPainting(index, overrides = {}) {
  const width = 50;
  return {
    label: letterLabel(index),
    width,
    height: 70,
    hanger: defaultHanger('wire', width),
    x: null,
    y: null,
    ...overrides,
  };
}

function normalizeHanger(raw, width) {
  const h = raw && typeof raw === 'object' ? raw : {};
  const type = HANGER_ALIASES[str(h.type, 'wire').toLowerCase()] || 'wire';
  const def = defaultHanger(type, width);
  const out = { type, drop: num(h.drop, null) };
  if (out.drop === null) out.drop = num(h.top, null); // tolerate "top" as a synonym
  if (out.drop === null || out.drop < 0) out.drop = def.drop;
  if (type === 'drings') out.spacing = pos(h.spacing, def.spacing);
  return out;
}

// Turn any (possibly partial or hand-written) layout object into a complete one, in cm.
// Never throws for missing fields; throws only when the input is not an object.
export function normalizeLayout(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Layout must be a JSON object.');
  }
  // Optional: every length in the file is in inches. Convert once, here.
  const lengthUnit = str(raw.lengthUnit, 'cm').toLowerCase() === 'in' ? 'in' : 'cm';
  const k = lengthUnit === 'in' ? CM_PER_IN : 1;
  const L = (v) => {
    const n = num(v, null);
    return n === null ? null : n * k;
  };

  const wallRaw = raw.wall && typeof raw.wall === 'object' ? raw.wall : {};
  const wall = {
    width: L(wallRaw.width),
    height: L(wallRaw.height),
    leftRef: str(wallRaw.leftRef, 'left corner'),
    rightRef: str(wallRaw.rightRef, 'right corner'),
  };
  if (!(wall.width > 0)) wall.width = 300;
  if (!(wall.height > 0)) wall.height = null;

  let furniture = null;
  const fr = raw.furniture;
  if (fr && typeof fr === 'object') {
    const f = {
      label: str(fr.label, 'Furniture'),
      left: L(fr.left),
      width: L(fr.width),
      top: L(fr.top),
    };
    if (f.width > 0 && f.top > 0) {
      if (f.left === null) f.left = (wall.width - f.width) / 2;
      furniture = f;
    }
  }

  const list = Array.isArray(raw.paintings) ? raw.paintings : [];
  const paintings = list.map((p0, i) => {
    const p = p0 && typeof p0 === 'object' ? p0 : {};
    const width = pos(L(p.width), 50);
    const height = pos(L(p.height), 70);
    const hangerRaw = p.hanger && typeof p.hanger === 'object' ? { ...p.hanger } : {};
    if (hangerRaw.drop !== undefined) hangerRaw.drop = L(hangerRaw.drop);
    if (hangerRaw.top !== undefined) hangerRaw.top = L(hangerRaw.top);
    if (hangerRaw.spacing !== undefined) hangerRaw.spacing = L(hangerRaw.spacing);
    return {
      label: str(p.label, letterLabel(i)),
      width,
      height,
      hanger: normalizeHanger(hangerRaw, width),
      x: L(p.x),
      y: L(p.y),
    };
  });

  const ar = raw.arrangement && typeof raw.arrangement === 'object' ? raw.arrangement : {};
  let type = str(ar.type, paintings.length <= 1 ? 'single' : 'row').toLowerCase();
  if (!ARRANGEMENTS.includes(type)) type = 'row';
  const gap = num(L(ar.gap), DEFAULT_GAP);
  const colsIn = Math.round(num(ar.cols, 0));
  const rowsIn = Math.round(num(ar.rows, 0));
  const cols = colsIn >= 1 ? colsIn : null;
  const rows = rowsIn >= 1 ? rowsIn : null;
  const anchor = str(ar.anchor, 'wall').toLowerCase() === 'furniture' ? 'furniture' : 'wall';
  const arrangement = {
    type,
    gap: Math.max(0, gap),
    rowGap: Math.max(0, num(L(ar.rowGap), Math.max(0, gap))),
    rows: rows || 1,
    cols: cols || 1,
    align: ALIGN_ALIASES[str(ar.align, 'center').toLowerCase()] || 'center',
    anchor,
    centerX: L(ar.centerX),
    centerY: num(L(ar.centerY), DEFAULT_CENTER_HEIGHT),
    furnitureGap: Math.max(0, num(L(ar.furnitureGap), DEFAULT_FURNITURE_GAP)),
  };
  // Fill in a missing side of the grid from the painting count (also for other types,
  // so switching to Grid in the app starts from a sensible shape).
  const n = Math.max(1, paintings.length);
  if (!cols && rows) arrangement.cols = Math.ceil(n / rows);
  if (cols && !rows) arrangement.rows = Math.ceil(n / cols);
  if (!cols && !rows) {
    arrangement.cols = Math.ceil(Math.sqrt(n));
    arrangement.rows = Math.ceil(n / arrangement.cols);
  }

  return {
    v: SCHEMA_VERSION,
    name: str(raw.name, 'My wall'),
    unit: str(raw.unit, 'cm').toLowerCase() === 'in' ? 'in' : 'cm',
    lengthUnit: 'cm',
    wall,
    furniture,
    arrangement,
    paintings,
  };
}

// Position of each painting relative to the group's bounding box centre (0, 0).
// Returns { items: [{ index, lx, ly }], width, height, notes }.
function relativeLayout(paintings, arr) {
  const notes = [];
  const n = paintings.length;
  if (n === 0) return { items: [], width: 0, height: 0, notes };

  if (arr.type === 'single') {
    if (n > 1) notes.push('Single uses only the first painting. Switch to Row or Grid to place the others.');
    const p = paintings[0];
    return { items: [{ index: 0, lx: 0, ly: 0 }], width: p.width, height: p.height, notes };
  }

  if (arr.type === 'grid') {
    const cols = Math.max(1, arr.cols);
    let rows = Math.max(1, arr.rows);
    if (rows * cols < n) {
      rows = Math.ceil(n / cols);
      notes.push(`The grid needs ${rows} rows to fit ${n} paintings.`);
    }
    const colW = new Array(cols).fill(0);
    const rowH = new Array(rows).fill(0);
    paintings.forEach((p, i) => {
      const r = Math.floor(i / cols);
      const c = i % cols;
      colW[c] = Math.max(colW[c], p.width);
      rowH[r] = Math.max(rowH[r], p.height);
    });
    const usedRows = Math.ceil(n / cols);
    const width = colW.reduce((a, b) => a + b, 0) + arr.gap * (cols - 1);
    const height = rowH.slice(0, usedRows).reduce((a, b) => a + b, 0) + arr.rowGap * (usedRows - 1);
    const items = paintings.map((p, i) => {
      const r = Math.floor(i / cols);
      const c = i % cols;
      let x = -width / 2;
      for (let j = 0; j < c; j += 1) x += colW[j] + arr.gap;
      x += colW[c] / 2;
      let rowTop = height / 2;
      for (let j = 0; j < r; j += 1) rowTop -= rowH[j] + arr.rowGap;
      let y;
      if (arr.align === 'top') y = rowTop - p.height / 2;
      else if (arr.align === 'bottom') y = rowTop - rowH[r] + p.height / 2;
      else y = rowTop - rowH[r] / 2;
      return { index: i, lx: x, ly: y };
    });
    return { items, width, height, notes };
  }

  // row (also the fallback for custom paintings that have no position yet)
  const width = paintings.reduce((a, p) => a + p.width, 0) + arr.gap * (n - 1);
  const height = Math.max(...paintings.map((p) => p.height));
  let x = -width / 2;
  const items = paintings.map((p, i) => {
    const lx = x + p.width / 2;
    x += p.width + arr.gap;
    let ly = 0;
    if (arr.align === 'top') ly = height / 2 - p.height / 2;
    else if (arr.align === 'bottom') ly = -height / 2 + p.height / 2;
    return { index: i, lx, ly };
  });
  return { items, width, height, notes };
}

function groupCenter(layout, groupHeight, warnings) {
  const { arrangement: arr, wall, furniture } = layout;
  if (arr.anchor === 'furniture') {
    if (furniture) {
      return {
        cx: furniture.left + furniture.width / 2,
        cy: furniture.top + arr.furnitureGap + groupHeight / 2,
      };
    }
    warnings.push('Over furniture is on, but no furniture is set. Using the wall position instead.');
  }
  const cx = arr.centerX === null || arr.centerX === undefined ? wall.width / 2 : arr.centerX;
  return { cx, cy: arr.centerY };
}

function nailsFor(p, cx, cy) {
  const top = cy + p.height / 2;
  const y = top - p.hanger.drop;
  if (p.hanger.type === 'drings') {
    const half = p.hanger.spacing / 2;
    return [
      { x: cx - half, y, side: 'left' },
      { x: cx + half, y, side: 'right' },
    ];
  }
  return [{ x: cx, y, side: 'center' }];
}

// Compute where every painting and every nail goes.
// Input: a normalized layout. Output (all cm):
// {
//   wall, furniture,
//   placed: [{ index, label, width, height, cx, cy, left, right, top, bottom, hanger, nailNumbers }],
//   nails:  [{ n, paintingIndex, label, x, y, side, hanger }],
//   group:  { left, right, top, bottom, cx, cy, width, height } or null,
//   warnings: [text], notes: [text]
// }
export function computeLayout(layout) {
  const warnings = [];
  const notes = [];
  const { wall, arrangement: arr, furniture } = layout;
  const paintings = layout.paintings;

  let placedRaw = [];
  if (paintings.length > 0) {
    if (arr.type === 'custom') {
      // Absolute positions. Paintings without x or y fall back to their row position.
      const fallbackLayout = relativeLayout(paintings, { ...arr, type: 'row' });
      const anchorWarn = [];
      const gc = groupCenter(layout, fallbackLayout.height, anchorWarn);
      if (arr.anchor === 'furniture') notes.push('Custom uses the positions you typed. Over furniture only places paintings that have no position yet.');
      placedRaw = paintings.map((p, i) => {
        const it = fallbackLayout.items[i];
        const cx = p.x === null || p.x === undefined ? gc.cx + it.lx : p.x;
        const cy = p.y === null || p.y === undefined ? gc.cy + it.ly : p.y;
        return { index: i, cx, cy };
      });
    } else {
      const rel = relativeLayout(paintings, arr);
      notes.push(...rel.notes);
      const gc = groupCenter(layout, rel.height, warnings);
      placedRaw = rel.items.map((it) => ({ index: it.index, cx: gc.cx + it.lx, cy: gc.cy + it.ly }));
    }
  }

  const placed = [];
  const nails = [];
  let n = 1;
  for (const pr of placedRaw) {
    const p = paintings[pr.index];
    const item = {
      index: pr.index,
      label: p.label,
      width: p.width,
      height: p.height,
      cx: pr.cx,
      cy: pr.cy,
      left: pr.cx - p.width / 2,
      right: pr.cx + p.width / 2,
      top: pr.cy + p.height / 2,
      bottom: pr.cy - p.height / 2,
      hanger: p.hanger,
      nailNumbers: [],
    };
    for (const nl of nailsFor(p, pr.cx, pr.cy)) {
      nails.push({ n, paintingIndex: pr.index, label: p.label, x: nl.x, y: nl.y, side: nl.side, hanger: p.hanger.type });
      item.nailNumbers.push(n);
      n += 1;
    }
    placed.push(item);
  }

  let group = null;
  if (placed.length) {
    const left = Math.min(...placed.map((p) => p.left));
    const right = Math.max(...placed.map((p) => p.right));
    const top = Math.max(...placed.map((p) => p.top));
    const bottom = Math.min(...placed.map((p) => p.bottom));
    group = { left, right, top, bottom, width: right - left, height: top - bottom, cx: (left + right) / 2, cy: (top + bottom) / 2 };
  }

  // Warnings, in plain words. Use the layout's display unit.
  const u = layout.unit;
  const fmt = (cm) => formatLength(cm, u);
  const eps = 0.01;
  for (const p of placed) {
    if (p.left < -eps) warnings.push(`${p.label} sticks out ${fmt(-p.left)} past the ${wall.leftRef}.`);
    if (p.right > wall.width + eps) warnings.push(`${p.label} sticks out ${fmt(p.right - wall.width)} past the ${wall.rightRef}.`);
    if (p.bottom < -eps) warnings.push(`${p.label} goes below the floor.`);
    if (wall.height && p.top > wall.height + eps) warnings.push(`${p.label} goes above the wall height.`);
    if (p.hanger.drop > p.height) warnings.push(`${p.label}: the hanger is ${fmt(p.hanger.drop)} from the top, more than the painting height.`);
    if (p.hanger.type === 'drings' && p.hanger.spacing > p.width) warnings.push(`${p.label}: the ring spacing is wider than the painting.`);
  }
  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      const a = placed[i];
      const b = placed[j];
      if (a.left < b.right - eps && b.left < a.right - eps && a.bottom < b.top - eps && b.bottom < a.top - eps) {
        warnings.push(`${a.label} and ${b.label} overlap.`);
      }
    }
  }
  for (const nl of nails) {
    if (nl.x < -eps || nl.x > wall.width + eps) warnings.push(`Nail ${nl.n} is outside the wall width.`);
  }
  if (furniture) {
    if (furniture.left < -eps || furniture.left + furniture.width > wall.width + eps) {
      warnings.push(`The ${furniture.label.toLowerCase()} goes past a reference point. Check its left edge and width.`);
    }
    if (group) {
      const fl = furniture.left;
      const fr = furniture.left + furniture.width;
      if (group.left < fr - eps && fl < group.right - eps && group.bottom < furniture.top - eps) {
        warnings.push(`The paintings come down behind the ${furniture.label.toLowerCase()}.`);
      }
      if (arr.anchor === 'furniture' && arr.type !== 'custom') {
        const pct = Math.round((group.width / furniture.width) * 100);
        notes.push(`The group is ${fmt(group.width)} wide, ${pct}% of the ${furniture.label.toLowerCase()} width. About two thirds usually looks balanced.`);
      }
    }
  }

  return { wall, furniture, placed, nails, group, warnings, notes };
}

// Nail rows: distinct nail heights (within 0.1 cm), lowest first. Used for level lines.
export function nailRows(nails) {
  const rows = [];
  for (const nl of nails) {
    const r = rows.find((y) => Math.abs(y - nl.y) < 0.1);
    if (r === undefined) rows.push(nl.y);
  }
  return rows.sort((a, b) => a - b);
}

// The example from the brief: a row of three wire-hung paintings on a 320 cm wall.
export function exampleLayout() {
  return normalizeLayout({
    v: 1,
    name: 'Row of three',
    unit: 'cm',
    wall: { width: 320, height: 260, leftRef: 'left corner', rightRef: 'right corner' },
    arrangement: { type: 'row', gap: 8, align: 'center', anchor: 'wall', centerX: null, centerY: 145 },
    paintings: [
      { label: 'A', width: 50, height: 70, hanger: { type: 'wire', drop: 12 } },
      { label: 'B', width: 70, height: 90, hanger: { type: 'wire', drop: 15 } },
      { label: 'C', width: 50, height: 70, hanger: { type: 'wire', drop: 12 } },
    ],
  });
}

export function blankLayout() {
  return normalizeLayout({
    name: 'My wall',
    wall: { width: 300 },
    arrangement: { type: 'single' },
    paintings: [newPainting(0)],
  });
}

// Strip derived or default noise so saved and shared JSON stays small and readable.
export function serializeLayout(layout) {
  const out = {
    v: SCHEMA_VERSION,
    name: layout.name,
    unit: layout.unit,
    wall: {
      width: r2(layout.wall.width),
      ...(layout.wall.height ? { height: r2(layout.wall.height) } : {}),
      leftRef: layout.wall.leftRef,
      rightRef: layout.wall.rightRef,
    },
    ...(layout.furniture ? {
      furniture: {
        label: layout.furniture.label,
        left: r2(layout.furniture.left),
        width: r2(layout.furniture.width),
        top: r2(layout.furniture.top),
      },
    } : {}),
    arrangement: {
      type: layout.arrangement.type,
      gap: r2(layout.arrangement.gap),
      align: layout.arrangement.align,
      anchor: layout.arrangement.anchor,
      centerX: layout.arrangement.centerX === null ? null : r2(layout.arrangement.centerX),
      centerY: r2(layout.arrangement.centerY),
    },
    paintings: layout.paintings.map((p) => {
      const h = { type: p.hanger.type, drop: r2(p.hanger.drop) };
      if (p.hanger.type === 'drings') h.spacing = r2(p.hanger.spacing);
      const o = { label: p.label, width: r2(p.width), height: r2(p.height), hanger: h };
      if (layout.arrangement.type === 'custom') {
        if (p.x !== null && p.x !== undefined) o.x = r2(p.x);
        if (p.y !== null && p.y !== undefined) o.y = r2(p.y);
      }
      return o;
    }),
  };
  if (layout.arrangement.type === 'grid') {
    out.arrangement.rows = layout.arrangement.rows;
    out.arrangement.cols = layout.arrangement.cols;
    out.arrangement.rowGap = r2(layout.arrangement.rowGap);
  }
  if (layout.arrangement.anchor === 'furniture' || layout.furniture) {
    out.arrangement.furnitureGap = r2(layout.arrangement.furnitureGap);
  }
  return out;
}

function r2(v) {
  return v === null || v === undefined ? v : Math.round(v * 100) / 100;
}
