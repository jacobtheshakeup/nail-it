// Nail It: setup screen, 2D plan, saved layouts, share links, and the AR launcher.

import { parseLength, formatInput, formatLength, unitLabel } from './units.js';
import {
  normalizeLayout, computeLayout, serializeLayout, exampleLayout, blankLayout, newPainting,
  defaultHanger, DEFAULT_CENTER_HEIGHT, DEFAULT_FURNITURE_GAP,
} from './layout.js';
import { decodeLayoutHash, makeShareUrl } from './share.js';
import { renderPlanSVG, nailTableRows } from './plan2d.js';
import * as store from './storage.js';
import { log, logText, clearLog, onLog, installGlobalHandlers } from './debuglog.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let layout = null; // normalized layout, all lengths in cm
let computed = null;
let furnitureStash = null; // keeps furniture values while the switch is off
let arSupport = { ok: false, reason: 'Checking for AR...' };
let arRunning = false;

installGlobalHandlers();

// == state ==

function setLayout(next, { save = true } = {}) {
  layout = normalizeLayout(next);
  furnitureStash = layout.furniture ? { ...layout.furniture } : furnitureStash;
  if (save) persist();
  renderAll();
}

function persist() {
  store.saveCurrent(serializeLayout(layout));
}

let updateTimer = null;
function changed({ rerenderSetup = false } = {}) {
  persist();
  if (rerenderSetup) renderSetup();
  clearTimeout(updateTimer);
  updateTimer = setTimeout(renderPlan, 60);
}

// Replace the current layout with one from outside (link, file, saved list).
// The current one is kept in a single backup slot so nothing is lost by accident.
function replaceLayout(raw, sourceText) {
  const next = normalizeLayout(raw);
  const before = layout ? JSON.stringify(serializeLayout(layout)) : null;
  const saved = store.listSaved();
  if (before && before !== JSON.stringify(serializeLayout(next)) && !saved.some((s) => JSON.stringify(s.layout) === before)) {
    store.saveNamed('Previous layout (auto backup)', JSON.parse(before));
  }
  setLayout(next);
  log('info', `Loaded layout from ${sourceText}: ${next.name}, ${next.paintings.length} paintings`);
}

// == helpers ==

function toast(text, ms = 2200) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e2) {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

function baseUrl() {
  return location.href.split('#')[0].split('?')[0];
}

function shareUrl() {
  return makeShareUrl(baseUrl(), serializeLayout(layout));
}

// Wire a length input: parse on every keystroke, keep the last valid value.
function bindLength(input, { get, set, optional = false, positive = false }) {
  input.value = formatInput(get(), layout.unit);
  input.oninput = () => {
    const cm = parseLength(input.value, layout.unit);
    let ok = true;
    if (cm === null) ok = optional;
    else if (Number.isNaN(cm)) ok = false;
    else if (positive && cm <= 0) ok = false;
    input.classList.toggle('bad', !ok);
    if (!ok) return;
    set(cm);
    changed();
  };
}

function bindText(input, { get, set }) {
  input.value = get() || '';
  input.oninput = () => {
    set(input.value);
    changed();
  };
}

function setSeg(container, value) {
  container.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === value)));
}

function bindSeg(container, { get, set }) {
  setSeg(container, get());
  container.onclick = (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    set(b.dataset.v);
    setSeg(container, b.dataset.v);
  };
}

// == hanger diagrams ==

const PIC = {
  wire: `<svg class="hanger-pic" viewBox="0 0 72 62" aria-hidden="true">
    <rect x="8" y="12" width="48" height="44" fill="#eef3f9" stroke="#1d3f66" stroke-width="2"/>
    <polyline points="13,34 32,22 51,34" fill="none" stroke="#1d3f66" stroke-width="1.5"/>
    <circle cx="32" cy="22" r="2.6" fill="#d0021b"/>
    <line x1="64" y1="12" x2="64" y2="22" stroke="#d0021b" stroke-width="1.6"/>
    <line x1="60" y1="12" x2="68" y2="12" stroke="#d0021b" stroke-width="1.6"/>
    <line x1="60" y1="22" x2="68" y2="22" stroke="#d0021b" stroke-width="1.6"/>
    <line x1="32" y1="22" x2="60" y2="22" stroke="#d0021b" stroke-width="0.8" stroke-dasharray="2 2"/>
  </svg>`,
  drings: `<svg class="hanger-pic" viewBox="0 0 72 62" aria-hidden="true">
    <rect x="8" y="12" width="48" height="44" fill="#eef3f9" stroke="#1d3f66" stroke-width="2"/>
    <path d="M17 26 a4 4 0 0 1 8 0 z" fill="none" stroke="#1d3f66" stroke-width="1.6"/>
    <path d="M39 26 a4 4 0 0 1 8 0 z" fill="none" stroke="#1d3f66" stroke-width="1.6"/>
    <circle cx="21" cy="22" r="2.2" fill="#d0021b"/><circle cx="43" cy="22" r="2.2" fill="#d0021b"/>
    <line x1="64" y1="12" x2="64" y2="22" stroke="#d0021b" stroke-width="1.6"/>
    <line x1="60" y1="12" x2="68" y2="12" stroke="#d0021b" stroke-width="1.6"/>
    <line x1="60" y1="22" x2="68" y2="22" stroke="#d0021b" stroke-width="1.6"/>
    <line x1="43" y1="22" x2="60" y2="22" stroke="#d0021b" stroke-width="0.8" stroke-dasharray="2 2"/>
    <line x1="21" y1="40" x2="43" y2="40" stroke="#1d3f66" stroke-width="1.4"/>
    <line x1="21" y1="36" x2="21" y2="44" stroke="#1d3f66" stroke-width="1.4"/>
    <line x1="43" y1="36" x2="43" y2="44" stroke="#1d3f66" stroke-width="1.4"/>
  </svg>`,
  sawtooth: `<svg class="hanger-pic" viewBox="0 0 72 62" aria-hidden="true">
    <rect x="8" y="12" width="48" height="44" fill="#eef3f9" stroke="#1d3f66" stroke-width="2"/>
    <polyline points="24,17 26,20 28,17 30,20 32,17 34,20 36,17 38,20 40,17" fill="none" stroke="#1d3f66" stroke-width="1.5"/>
    <circle cx="32" cy="18" r="2.4" fill="#d0021b"/>
    <line x1="64" y1="12" x2="64" y2="18" stroke="#d0021b" stroke-width="1.6"/>
    <line x1="60" y1="12" x2="68" y2="12" stroke="#d0021b" stroke-width="1.6"/>
    <line x1="60" y1="18" x2="68" y2="18" stroke="#d0021b" stroke-width="1.6"/>
  </svg>`,
};

const DROP_LABEL = {
  wire: 'Top of frame down to the wire, pulled up tight',
  drings: 'Top of frame down to the top of the rings',
  sawtooth: 'Top of frame down to the hook',
};

// == setup screen ==

function renderSetup() {
  const u = layout.unit;
  $$('.u').forEach((el) => { el.textContent = unitLabel(u); });

  const w = layout.wall;
  bindLength($('#wall-width'), { get: () => w.width, set: (v) => { w.width = v; }, positive: true });
  bindLength($('#wall-height'), { get: () => w.height, set: (v) => { w.height = v && v > 0 ? v : null; }, optional: true });
  bindText($('#wall-left-ref'), { get: () => w.leftRef, set: (v) => { w.leftRef = v.trim() || 'left corner'; } });
  bindText($('#wall-right-ref'), { get: () => w.rightRef, set: (v) => { w.rightRef = v.trim() || 'right corner'; } });

  // furniture
  const fOn = $('#furn-on');
  fOn.checked = !!layout.furniture;
  $('#furn-fields').hidden = !layout.furniture;
  fOn.onchange = () => {
    if (fOn.checked) {
      layout.furniture = furnitureStash ? { ...furnitureStash } : { label: 'Couch', left: Math.max(0, (w.width - 190) / 2), width: 190, top: 85 };
    } else {
      furnitureStash = layout.furniture;
      layout.furniture = null;
      if (layout.arrangement.anchor === 'furniture') layout.arrangement.anchor = 'wall';
    }
    changed({ rerenderSetup: true });
  };
  if (layout.furniture) {
    const f = layout.furniture;
    bindText($('#furn-label'), { get: () => f.label, set: (v) => { f.label = v.trim() || 'Furniture'; furnitureStash = { ...f }; } });
    bindLength($('#furn-left'), { get: () => f.left, set: (v) => { f.left = v; furnitureStash = { ...f }; } });
    bindLength($('#furn-width'), { get: () => f.width, set: (v) => { f.width = v; furnitureStash = { ...f }; }, positive: true });
    bindLength($('#furn-top'), { get: () => f.top, set: (v) => { f.top = v; furnitureStash = { ...f }; }, positive: true });
  }

  renderPaintings();

  // arrangement
  const a = layout.arrangement;
  bindSeg($('#arr-type'), {
    get: () => a.type,
    set: (v) => {
      if (v === 'custom' && a.type !== 'custom') {
        // Start custom from where the paintings are now.
        const c = computeLayout(layout);
        c.placed.forEach((p) => {
          const lp = layout.paintings[p.index];
          if (lp.x === null || lp.x === undefined) lp.x = Math.round(p.cx * 10) / 10;
          if (lp.y === null || lp.y === undefined) lp.y = Math.round(p.cy * 10) / 10;
        });
      }
      a.type = v;
      changed({ rerenderSetup: true });
    },
  });
  bindSeg($('#arr-align'), { get: () => a.align, set: (v) => { a.align = v; changed(); } });
  bindSeg($('#arr-anchor'), {
    get: () => a.anchor,
    set: (v) => {
      a.anchor = v;
      if (v === 'furniture' && !layout.furniture) {
        layout.furniture = furnitureStash ? { ...furnitureStash } : { label: 'Couch', left: Math.max(0, (w.width - 190) / 2), width: 190, top: 85 };
        toast('Furniture switched on. Check its size above.');
      }
      changed({ rerenderSetup: true });
    },
  });
  $('#grid-fields').hidden = a.type !== 'grid';
  $('#rowgap-field').hidden = a.type !== 'grid';
  $('#gap-fields').hidden = !(a.type === 'row' || a.type === 'grid');
  $('#align-fields').hidden = !(a.type === 'row' || a.type === 'grid');
  $('#custom-hint').hidden = a.type !== 'custom';
  $('#order-hint').textContent = a.type === 'grid' ? 'Filled row by row, left to right.' : a.type === 'single' ? 'Single uses the first painting.' : a.type === 'custom' ? 'Each painting has its own position.' : 'Listed left to right.';

  const intInput = (el, get, set) => {
    el.value = String(get());
    el.oninput = () => {
      const n = parseInt(el.value, 10);
      const ok = Number.isInteger(n) && n >= 1 && n <= 20;
      el.classList.toggle('bad', !ok);
      if (ok) {
        set(n);
        changed();
      }
    };
  };
  intInput($('#grid-rows'), () => a.rows, (n) => { a.rows = n; });
  intInput($('#grid-cols'), () => a.cols, (n) => { a.cols = n; });
  bindLength($('#arr-gap'), { get: () => a.gap, set: (v) => { a.gap = Math.max(0, v); } });
  bindLength($('#arr-rowgap'), { get: () => a.rowGap, set: (v) => { a.rowGap = Math.max(0, v); } });
  bindLength($('#arr-centery'), { get: () => a.centerY, set: (v) => { a.centerY = v; } });
  bindLength($('#arr-centerx'), { get: () => a.centerX, set: (v) => { a.centerX = v; }, optional: true });
  bindLength($('#arr-furngap'), { get: () => a.furnitureGap, set: (v) => { a.furnitureGap = Math.max(0, v); } });

  const gal = $('#gallery-height');
  gal.textContent = u === 'in' ? 'Use gallery height (57 in)' : `Use gallery height (${DEFAULT_CENTER_HEIGHT} cm)`;
  gal.onclick = () => {
    a.centerY = u === 'in' ? 57 * 2.54 : DEFAULT_CENTER_HEIGHT;
    $('#arr-centery').value = formatInput(a.centerY, u);
    $('#arr-centery').classList.remove('bad');
    changed();
  };
  $('#anchor-wall-fields').hidden = a.anchor !== 'wall';
  $('#anchor-furn-fields').hidden = a.anchor !== 'furniture';
  $('#furn-anchor-hint').textContent = layout.furniture
    ? `The group is centered on the ${layout.furniture.label.toLowerCase()}. Default gap ${formatLength(DEFAULT_FURNITURE_GAP, u)}.`
    : 'Switch on Furniture above and enter its size.';
}

function renderPaintings() {
  const list = $('#paintings');
  const u = layout.unit;
  const custom = layout.arrangement.type === 'custom';
  list.innerHTML = '';
  layout.paintings.forEach((p, i) => {
    const card = document.createElement('div');
    card.className = 'pcard';
    const h = p.hanger;
    card.innerHTML = `
      <div class="pcard-head">
        <input type="text" class="p-label" aria-label="Painting name" value="${escapeHtml(p.label)}">
        <div class="pcard-actions">
          <button type="button" class="icon-btn" data-act="up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>&#8593;</button>
          <button type="button" class="icon-btn" data-act="down" aria-label="Move down" ${i === layout.paintings.length - 1 ? 'disabled' : ''}>&#8595;</button>
          <button type="button" class="icon-btn" data-act="dup" aria-label="Duplicate">Copy</button>
          <button type="button" class="icon-btn danger" data-act="del" aria-label="Delete">&#10005;</button>
        </div>
      </div>
      <div class="two">
        <label class="field"><span class="lbl">Width</span><span class="inp"><input type="text" inputmode="decimal" class="p-width"><span class="u">${unitLabel(u)}</span></span></label>
        <label class="field"><span class="lbl">Height</span><span class="inp"><input type="text" inputmode="decimal" class="p-height"><span class="u">${unitLabel(u)}</span></span></label>
      </div>
      <span class="lbl">Hanging hardware</span>
      <div class="seg wide p-hanger" role="group" aria-label="Hanging hardware">
        <button type="button" data-v="wire">Wire</button>
        <button type="button" data-v="drings">D-rings</button>
        <button type="button" data-v="sawtooth">Sawtooth</button>
      </div>
      <div class="hanger-row">
        ${PIC[h.type]}
        <div class="hanger-fields">
          <label class="field"><span class="lbl">${DROP_LABEL[h.type]}</span><span class="inp"><input type="text" inputmode="decimal" class="p-drop"><span class="u">${unitLabel(u)}</span></span></label>
          ${h.type === 'drings' ? `<label class="field"><span class="lbl">Ring spacing, center to center</span><span class="inp"><input type="text" inputmode="decimal" class="p-spacing"><span class="u">${unitLabel(u)}</span></span></label>` : ''}
        </div>
      </div>
      ${custom ? `<div class="two">
        <label class="field"><span class="lbl">Center, from left reference</span><span class="inp"><input type="text" inputmode="decimal" class="p-x"><span class="u">${unitLabel(u)}</span></span></label>
        <label class="field"><span class="lbl">Center, height from floor</span><span class="inp"><input type="text" inputmode="decimal" class="p-y"><span class="u">${unitLabel(u)}</span></span></label>
      </div>` : ''}
    `;
    list.appendChild(card);
    const q = (s) => card.querySelector(s);
    bindText(q('.p-label'), { get: () => p.label, set: (v) => { p.label = v.trim() || String.fromCharCode(65 + i); } });
    bindLength(q('.p-width'), { get: () => p.width, set: (v) => { p.width = v; }, positive: true });
    bindLength(q('.p-height'), { get: () => p.height, set: (v) => { p.height = v; }, positive: true });
    bindLength(q('.p-drop'), { get: () => p.hanger.drop, set: (v) => { p.hanger.drop = Math.max(0, v); } });
    if (q('.p-spacing')) bindLength(q('.p-spacing'), { get: () => p.hanger.spacing, set: (v) => { p.hanger.spacing = v; }, positive: true });
    if (q('.p-x')) bindLength(q('.p-x'), { get: () => p.x, set: (v) => { p.x = v; } });
    if (q('.p-y')) bindLength(q('.p-y'), { get: () => p.y, set: (v) => { p.y = v; } });
    bindSeg(q('.p-hanger'), {
      get: () => p.hanger.type,
      set: (v) => {
        if (v === p.hanger.type) return;
        const keepDrop = p.hanger.drop;
        p.hanger = defaultHanger(v, p.width);
        if (v !== 'sawtooth' && keepDrop) p.hanger.drop = keepDrop;
        changed({ rerenderSetup: true });
      },
    });
    card.querySelector('.pcard-actions').onclick = (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const arr = layout.paintings;
      if (b.dataset.act === 'up' && i > 0) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
      if (b.dataset.act === 'down' && i < arr.length - 1) [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
      if (b.dataset.act === 'dup') {
        const copy = JSON.parse(JSON.stringify(p));
        copy.label = nextLabel();
        if (custom && copy.x !== null) copy.x += p.width + layout.arrangement.gap;
        arr.splice(i + 1, 0, copy);
      }
      if (b.dataset.act === 'del') {
        if (!confirm(`Delete ${p.label}?`)) return;
        arr.splice(i, 1);
      }
      changed({ rerenderSetup: true });
    };
  });
  if (!layout.paintings.length) {
    list.innerHTML = '<p class="hint">No paintings yet. Add one below.</p>';
  }
}

function nextLabel() {
  const used = new Set(layout.paintings.map((p) => p.label));
  for (let i = 0; i < 702; i += 1) {
    const l = newPainting(i).label;
    if (!used.has(l)) return l;
  }
  return 'New';
}

$('#add-painting').onclick = () => {
  const prev = layout.paintings[layout.paintings.length - 1];
  const p = newPainting(layout.paintings.length, { label: nextLabel() });
  if (prev) {
    p.width = prev.width;
    p.height = prev.height;
    p.hanger = JSON.parse(JSON.stringify(prev.hanger));
  }
  if (layout.arrangement.type === 'custom') {
    const c = computeLayout(layout);
    const right = c.group ? c.group.right : layout.wall.width / 2 - p.width / 2;
    p.x = right + layout.arrangement.gap + p.width / 2;
    p.y = layout.arrangement.centerY;
  }
  if (layout.paintings.length === 1 && layout.arrangement.type === 'single') layout.arrangement.type = 'row';
  layout.paintings.push(p);
  changed({ rerenderSetup: true });
  setTimeout(() => {
    const cards = $$('.pcard');
    const last = cards[cards.length - 1];
    if (last) last.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 50);
};

// == plan screen ==

function renderPlan() {
  computed = computeLayout(layout);
  const u = layout.unit;
  $('#plan-title').textContent = layout.name || 'Plan';
  $('#plan-svg').innerHTML = renderPlanSVG(computed, layout, u);
  $('#plan-caption').textContent = `Sizes in ${unitLabel(u)}. Nail positions are measured from the ${layout.wall.leftRef} along the floor, and up from the floor.`;

  const tbody = $('#nail-table tbody');
  const rows = nailTableRows(computed, layout, u);
  tbody.innerHTML = rows.length
    ? rows.map((r) => `<tr><td class="num"><span class="badge">${r.n}</span></td><td>${escapeHtml(r.label)}${r.side === 'left' ? ' (L ring)' : r.side === 'right' ? ' (R ring)' : ''}</td><td class="num">${r.fromLeft}</td><td class="num">${r.height}</td><td class="dim">${r.fromRight}</td></tr>`).join('')
    : '<tr><td colspan="5" class="dim">No nails yet. Add a painting in Setup.</td></tr>';
  $('#table-hint').textContent = `Tape backup: measure along the floor from the ${layout.wall.leftRef}, then straight up from the floor with a level. Rounded to ${u === 'in' ? '1/8 in' : '0.5 cm'}.`;

  const warn = $('#warnings');
  warn.innerHTML = computed.warnings.length
    ? `<div class="warn-box"><b>Check this</b><ul>${computed.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>`
    : '';
  $('#notes').innerHTML = computed.notes.map((n) => `<div class="note-box">${escapeHtml(n)}</div>`).join('');

  $('#share-url').value = shareUrl();
  renderArStatus();
}

function renderArStatus() {
  const btn = $('#start-ar');
  btn.disabled = !arSupport.ok || arRunning || !computed || !computed.nails.length;
  let text = arSupport.reason;
  if (arSupport.ok && computed && !computed.nails.length) text = 'Add a painting first.';
  $('#ar-status').textContent = text;
}

// == tabs, units ==

function showTab(name) {
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  $$('.tab').forEach((s) => { s.hidden = s.id !== `tab-${name}`; });
  if (name === 'plan') renderPlan();
  if (name === 'layouts') renderLayouts();
  window.scrollTo(0, 0);
}

$('.tabs').onclick = (e) => {
  const b = e.target.closest('button[data-tab]');
  if (b) showTab(b.dataset.tab);
};
$('#go-plan').onclick = () => showTab('plan');

function renderUnitToggle() {
  $$('.unit-toggle button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unit === layout.unit)));
}
$('.unit-toggle').onclick = (e) => {
  const b = e.target.closest('button[data-unit]');
  if (!b || b.dataset.unit === layout.unit) return;
  layout.unit = b.dataset.unit;
  renderUnitToggle();
  changed({ rerenderSetup: true });
  renderPlan();
};

// == layouts screen ==

function renderLayouts() {
  bindText($('#layout-name'), { get: () => layout.name, set: (v) => { layout.name = v.trim() || 'My wall'; } });
  const ul = $('#saved-list');
  const saved = store.listSaved();
  ul.innerHTML = saved.length
    ? saved.map((s, i) => `<li><div class="meta"><b>${escapeHtml(s.name)}</b><span>${new Date(s.savedAt).toLocaleString()}</span></div><button type="button" class="btn" data-open="${i}">Open</button><button type="button" class="icon-btn danger" data-del="${i}" aria-label="Delete">&#10005;</button></li>`).join('')
    : '<li class="empty">Nothing saved yet.</li>';
  ul.onclick = (e) => {
    const o = e.target.closest('[data-open]');
    const d = e.target.closest('[data-del]');
    if (o) {
      const s = saved[+o.dataset.open];
      replaceLayout(s.layout, `saved "${s.name}"`);
      toast(`Opened ${s.name}`);
      showTab('plan');
    } else if (d) {
      const s = saved[+d.dataset.del];
      if (confirm(`Delete saved layout "${s.name}"?`)) {
        store.deleteSaved(s.name);
        renderLayouts();
      }
    }
  };
  renderEnvInfo();
  renderLogView();
}

$('#save-layout').onclick = () => {
  const name = (layout.name || 'My wall').trim();
  if (store.saveNamed(name, serializeLayout(layout))) toast(`Saved "${name}"`);
  else toast('Could not save on this device.');
  renderLayouts();
};
$('#new-layout').onclick = () => {
  if (!confirm('Start a new layout? The current one stays in Saved as a backup.')) return;
  replaceLayout(serializeLayout(blankLayout()), 'new');
  showTab('setup');
};
$('#example-layout').onclick = () => {
  replaceLayout(serializeLayout(exampleLayout()), 'example');
  toast('Example loaded: a row of three');
  showTab('plan');
};
$('#export-json').onclick = () => {
  const text = JSON.stringify(serializeLayout(layout), null, 2);
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `nail-it-${(layout.name || 'layout').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$('#copy-json').onclick = async () => {
  toast((await copyText(JSON.stringify(serializeLayout(layout), null, 2))) ? 'JSON copied' : 'Could not copy');
};
function importFromText(text, source) {
  const t = text.trim();
  if (!t) return toast('Paste JSON or a link first.');
  try {
    let raw = null;
    if (t.startsWith('{')) raw = JSON.parse(t);
    else raw = decodeLayoutHash(t);
    if (!raw) throw new Error('No layout found in that text.');
    replaceLayout(raw, source);
    toast(`Imported ${layout.name}`);
    showTab('plan');
  } catch (e) {
    log('error', 'Import failed:', e);
    toast(`Import failed: ${e.message}`, 4000);
  }
}
$('#import-btn').onclick = () => importFromText($('#import-text').value, 'pasted text');
$('#import-file').onchange = async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  importFromText(await file.text(), `file ${file.name}`);
  e.target.value = '';
};

// share
$('#copy-link').onclick = async () => {
  const url = shareUrl();
  $('#share-url').value = url;
  toast((await copyText(url)) ? 'Link copied' : 'Could not copy. Select the link below.');
};
if (navigator.share) {
  $('#share-link').hidden = false;
  $('#share-link').onclick = () => navigator.share({ title: `Nail It: ${layout.name}`, url: shareUrl() }).catch(() => {});
}
$('#share-url').onfocus = (e) => e.target.select();

// debug log
function renderLogView() {
  $('#log-view').textContent = logText() || 'Empty.';
}
onLog(() => {
  if (!$('#tab-layouts').hidden) renderLogView();
});
$('#copy-log').onclick = async () => toast((await copyText(`${logText()}\n\n${envText()}`)) ? 'Log copied' : 'Could not copy');
$('#clear-log').onclick = () => {
  clearLog();
  renderLogView();
};
function envText() {
  return [
    `Secure page: ${window.isSecureContext ? 'yes' : 'no'}`,
    `WebXR: ${navigator.xr ? 'yes' : 'no'}`,
    `AR: ${arSupport.reason}`,
    `Service worker: ${navigator.serviceWorker && navigator.serviceWorker.controller ? 'active' : 'not active'}`,
    `Screen: ${window.innerWidth} x ${window.innerHeight}, ratio ${window.devicePixelRatio}`,
  ].join('\n');
}
function renderEnvInfo() {
  $('#env-info').textContent = envText();
}

// == links in the URL ==

function loadFromHash() {
  if (!location.hash || location.hash.length < 3) return false;
  try {
    const raw = decodeLayoutHash(location.hash);
    if (!raw) return false;
    replaceLayout(raw, 'link');
    history.replaceState(null, '', location.pathname + location.search);
    toast(`Opened from link: ${layout.name}`);
    return true;
  } catch (e) {
    log('error', 'Could not read the layout in the link:', e);
    toast('The link has a broken layout. Showing your last one.', 4000);
    history.replaceState(null, '', location.pathname + location.search);
    return false;
  }
}
window.addEventListener('hashchange', () => {
  if (loadFromHash()) showTab('plan');
});

// == AR ==

async function checkAr() {
  if (!window.isSecureContext) {
    arSupport = { ok: false, reason: 'AR needs a secure (https) page. Use the GitHub Pages link or the installed app. The plan and table below still work.' };
  } else if (!navigator.xr) {
    arSupport = { ok: false, reason: 'No AR in this browser. On your Pixel, open this page in Chrome. On a Mac, use the plan and a tape measure.' };
  } else {
    try {
      const ok = await navigator.xr.isSessionSupported('immersive-ar');
      const android = /Android/i.test(navigator.userAgent);
      arSupport = ok
        ? { ok: true, reason: 'Ready. You will set two points on the floor line, then mark the nails.' }
        : android
          ? { ok: false, reason: 'AR is not available here. Use Chrome and keep Google Play Services for AR up to date. The plan and table below still work.' }
          : { ok: false, reason: 'No AR on this computer. Open the same link in Chrome on your Pixel for AR. The plan and table below work here.' };
    } catch (e) {
      arSupport = { ok: false, reason: `Could not check AR: ${e.message}` };
    }
  }
  log('info', 'AR check:', arSupport.reason);
  renderArStatus();
}

$('#start-ar').onclick = async () => {
  if (!arSupport.ok || arRunning) return;
  const overlay = $('#xr-overlay');
  overlay.hidden = false;
  let session;
  try {
    // requestSession must be the first await so the tap still counts as a user gesture.
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test', 'local-floor'],
      optionalFeatures: ['dom-overlay', 'anchors', 'plane-detection'],
      domOverlay: { root: overlay },
    });
  } catch (e) {
    overlay.hidden = true;
    log('error', 'requestSession failed:', e);
    $('#ar-status').textContent = `Could not start AR: ${e.message}`;
    return;
  }
  arRunning = true;
  renderArStatus();
  try {
    const { runAR } = await import('./ar.js');
    await runAR(session, {
      layout,
      computed: computeLayout(layout),
      onEnd: () => {
        arRunning = false;
        overlay.hidden = true;
        renderArStatus();
        log('info', 'AR session ended.');
      },
    });
  } catch (e) {
    log('error', 'AR failed to start:', e);
    try {
      await session.end();
    } catch (e2) {
      /* already ended */
    }
    arRunning = false;
    overlay.hidden = true;
    $('#ar-status').textContent = `AR stopped: ${e.message}. Open Layouts, Debug log for details.`;
  }
};

// == start ==

function renderAll() {
  renderUnitToggle();
  renderSetup();
  renderPlan();
}

function init() {
  let startTab = 'setup';
  const saved = store.loadCurrent();
  try {
    layout = normalizeLayout(saved || serializeLayout(exampleLayout()));
  } catch (e) {
    log('warn', 'Stored layout unreadable, using the example.', e);
    layout = exampleLayout();
  }
  furnitureStash = layout.furniture ? { ...layout.furniture } : null;
  if (loadFromHash()) startTab = 'plan';
  else renderAll();
  showTab(startTab);
  checkAr();

  if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').then(
      () => log('info', 'Service worker registered.'),
      (e) => log('warn', 'Service worker not registered:', e),
    );
  }
}

init();
