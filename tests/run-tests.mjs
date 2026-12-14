// Unit tests for the geometry and nail math. Run: node tests/run-tests.mjs
// No test framework needed, just node:assert.

import assert from 'node:assert/strict';
import { parseLength, formatLength, formatInput, roundForTape, inchesToFraction, toUnit, CM_PER_IN } from '../js/units.js';
import { normalizeLayout, computeLayout, exampleLayout, serializeLayout, nailRows } from '../js/layout.js';
import { encodeLayoutHash, decodeLayoutHash, makeShareUrl, base64UrlEncode, base64UrlDecode } from '../js/share.js';
import {
  buildWallFrame, wallToWorld, worldToWall, rayToWall, rayToHorizontalPlane, viewerInFront,
  frameMatrix, applyMatrix, centerRay, nearestNail, poseFromMatrix, sub, norm, len,
} from '../js/wallframe.js';
import { ARController, offsetText } from '../js/ar-controller.js';
import { renderPlanSVG, nailTableRows } from '../js/plan2d.js';

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (e) {
    failed += 1;
    console.log(`FAIL ${name}\n     ${e.message}`);
  }
}
const near = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const nearV = (a, b, tol = 1e-6, msg = '') => a.forEach((v, i) => near(v, b[i], tol, `${msg}[${i}]`));

// == units ==
test('units: inch conversion', () => {
  near(toUnit(144.78, 'in'), 57);
  near(parseLength('57', 'in'), 144.78);
  near(CM_PER_IN, 2.54);
});
test('units: parse forms', () => {
  near(parseLength('12,5', 'cm'), 12.5);
  near(parseLength(' 12.5 ', 'cm'), 12.5);
  near(parseLength('57 3/8', 'in'), 57.375 * 2.54);
  near(parseLength('57-3/8', 'in'), 57.375 * 2.54);
  near(parseLength('3/8', 'in'), 0.375 * 2.54);
  near(parseLength('145cm', 'in'), 145);
  near(parseLength('57in', 'cm'), 144.78);
  near(parseLength('57"', 'cm'), 144.78);
  near(parseLength('1450 mm', 'cm'), 145);
  assert.equal(parseLength('', 'cm'), null);
  assert.ok(Number.isNaN(parseLength('abc', 'cm')));
});
test('units: tape rounding and formatting', () => {
  assert.equal(roundForTape(144.76, 'cm'), 145);
  assert.equal(roundForTape(144.74, 'cm'), 144.5);
  assert.equal(formatLength(145, 'cm'), '145 cm');
  assert.equal(formatLength(144.6, 'cm'), '144.5 cm');
  assert.equal(formatLength(145, 'in'), '57 1/8 in'); // 57.087 in
  assert.equal(inchesToFraction(57.5), '57 1/2');
  assert.equal(inchesToFraction(0.25), '1/4');
  assert.equal(inchesToFraction(12), '12');
  assert.equal(formatLength(-2.54 * 1.5, 'in'), '-1 1/2 in');
  assert.equal(formatInput(144.78, 'in'), '57');
  assert.equal(formatInput(50, 'in'), '19.69');
  assert.equal(formatInput(57.375 * 2.54, 'in'), '57.375');
});

// == hangers ==
function single(p, extra = {}) {
  return computeLayout(normalizeLayout({ wall: { width: 320 }, arrangement: { type: 'single', ...extra }, paintings: [p] }));
}
test('wire: one nail at center, top minus drop', () => {
  const c = single({ width: 50, height: 70, hanger: { type: 'wire', drop: 12 } });
  assert.equal(c.nails.length, 1);
  near(c.nails[0].x, 160);
  near(c.nails[0].y, 145 + 35 - 12); // 168
});
test('D-rings: two nails at center plus/minus half spacing', () => {
  const c = single({ width: 60, height: 80, hanger: { type: 'drings', drop: 10, spacing: 40 } });
  assert.equal(c.nails.length, 2);
  near(c.nails[0].x, 140);
  near(c.nails[1].x, 180);
  near(c.nails[0].y, 175);
  near(c.nails[1].y, 175);
  assert.equal(c.nails[0].side, 'left');
});
test('sawtooth: one nail at center', () => {
  const c = single({ width: 40, height: 30, hanger: { type: 'sawtooth', drop: 2 } });
  near(c.nails[0].x, 160);
  near(c.nails[0].y, 145 + 15 - 2);
});
test('hanger aliases', () => {
  const l = normalizeLayout({ paintings: [{ hanger: { type: 'd-rings', drop: 5, spacing: 20 } }, { hanger: { type: 'hook' } }] });
  assert.equal(l.paintings[0].hanger.type, 'drings');
  assert.equal(l.paintings[1].hanger.type, 'sawtooth');
});
test('group horizontal center override (over a sofa at x = 120)', () => {
  const c = single({ width: 50, height: 70, hanger: { type: 'wire', drop: 12 } }, { centerX: 120 });
  near(c.nails[0].x, 120);
});

// == row ==
const rowPaintings = [
  { label: 'A', width: 50, height: 70, hanger: { type: 'wire', drop: 12 } },
  { label: 'B', width: 70, height: 90, hanger: { type: 'wire', drop: 15 } },
  { label: 'C', width: 50, height: 70, hanger: { type: 'wire', drop: 12 } },
];
function row(align) {
  return computeLayout(normalizeLayout({ wall: { width: 320 }, arrangement: { type: 'row', gap: 8, align }, paintings: rowPaintings }));
}
test('row: equal gaps, centered on the wall', () => {
  const c = row('center');
  // total width 50 + 8 + 70 + 8 + 50 = 186, left edge 160 - 93 = 67
  near(c.placed[0].cx, 92);
  near(c.placed[1].cx, 160);
  near(c.placed[2].cx, 228);
  near(c.placed[1].left - c.placed[0].right, 8);
  near(c.placed[2].left - c.placed[1].right, 8);
  near(c.group.cy, 145);
  near(c.nails[0].y, 145 + 35 - 12);
  near(c.nails[1].y, 145 + 45 - 15);
});
test('row: align tops', () => {
  const c = row('top');
  near(c.placed[0].top, c.placed[1].top);
  near(c.placed[1].top, 145 + 45); // group middle stays at 145
  near(c.group.cy, 145);
  near(c.nails[0].y, 190 - 12);
});
test('row: align bottoms', () => {
  const c = row('bottom');
  near(c.placed[0].bottom, c.placed[1].bottom);
  near(c.placed[1].bottom, 145 - 45);
  near(c.group.cy, 145);
});

// == grid ==
test('grid: 2 x 2, equal gaps, centered', () => {
  const c = computeLayout(normalizeLayout({
    wall: { width: 300 },
    arrangement: { type: 'grid', rows: 2, cols: 2, gap: 10, rowGap: 6, centerY: 150 },
    paintings: [1, 2, 3, 4].map(() => ({ width: 40, height: 50, hanger: { type: 'wire', drop: 10 } })),
  }));
  // width 40 + 10 + 40 = 90, height 50 + 6 + 50 = 106
  near(c.group.width, 90);
  near(c.group.height, 106);
  near(c.group.cx, 150);
  near(c.group.cy, 150);
  near(c.placed[0].cx, 150 - 25);
  near(c.placed[1].cx, 150 + 25);
  near(c.placed[0].cy, 150 + 28);
  near(c.placed[2].cy, 150 - 28);
  near(c.placed[1].left - c.placed[0].right, 10);
  near(c.placed[0].bottom - c.placed[2].top, 6);
  assert.equal(c.nails.length, 4);
});
test('grid: missing rows and cols get a near-square shape', () => {
  const l = normalizeLayout({ arrangement: { type: 'grid' }, paintings: [{}, {}, {}] });
  assert.equal(l.arrangement.cols, 2);
  assert.equal(l.arrangement.rows, 2);
  const l2 = normalizeLayout({ arrangement: { type: 'grid', cols: 3 }, paintings: [{}, {}, {}, {}, {}, {}] });
  assert.equal(l2.arrangement.rows, 2);
  const l3 = normalizeLayout({ arrangement: { type: 'row' }, paintings: [{}, {}, {}, {}] });
  assert.equal(l3.arrangement.cols, 2, 'row layouts also get a grid shape ready for switching');
});
test('grid: grows rows when there are more paintings than cells', () => {
  const c = computeLayout(normalizeLayout({ arrangement: { type: 'grid', rows: 1, cols: 2 }, paintings: [{}, {}, {}] }));
  assert.equal(c.placed.length, 3);
  assert.ok(c.notes.some((n) => n.includes('2 rows')));
});

// == custom ==
test('custom: absolute centers', () => {
  const c = computeLayout(normalizeLayout({
    wall: { width: 300 },
    arrangement: { type: 'custom' },
    paintings: [
      { width: 40, height: 40, x: 50, y: 160, hanger: { type: 'wire', drop: 5 } },
      { width: 40, height: 40, x: 200, y: 120, hanger: { type: 'sawtooth', drop: 2 } },
    ],
  }));
  near(c.nails[0].x, 50);
  near(c.nails[0].y, 175);
  near(c.nails[1].x, 200);
  near(c.nails[1].y, 138);
});
test('warnings: out of bounds and overlap', () => {
  const c = computeLayout(normalizeLayout({
    wall: { width: 100 },
    arrangement: { type: 'custom' },
    paintings: [
      { label: 'A', width: 40, height: 40, x: 10, y: 150 },
      { label: 'B', width: 40, height: 40, x: 30, y: 150 },
    ],
  }));
  assert.ok(c.warnings.some((w) => w.includes('A sticks out')));
  assert.ok(c.warnings.some((w) => w.includes('A and B overlap')));
});

// == over furniture ==
const couchLayout = {
  wall: { width: 320, leftRef: 'door trim', rightRef: 'corner' },
  furniture: { label: 'Couch', left: 65, width: 190, top: 85 },
  arrangement: { type: 'row', gap: 8, anchor: 'furniture' },
  paintings: rowPaintings,
};
test('over furniture: centered on the couch, bottom edge 22 cm above its top', () => {
  const c = computeLayout(normalizeLayout(couchLayout));
  near(c.group.cx, 65 + 95); // 160
  near(c.group.bottom, 85 + 22);
  near(c.group.cy, 107 + 45);
  assert.ok(!c.warnings.length, c.warnings.join(' '));
  assert.ok(c.notes.some((n) => n.includes('% of the couch')));
});
test('over furniture: off-center couch and custom gap, align bottoms', () => {
  const c = computeLayout(normalizeLayout({
    ...couchLayout,
    furniture: { label: 'Couch', left: 20, width: 190, top: 85 },
    arrangement: { type: 'row', gap: 8, anchor: 'furniture', furnitureGap: 30, align: 'bottom' },
  }));
  near(c.group.cx, 115);
  near(c.group.bottom, 115);
  c.placed.forEach((p) => near(p.bottom, 115));
  near(c.nails[0].x, 115 - 68);
});
test('over furniture: grid and single', () => {
  const g = computeLayout(normalizeLayout({
    wall: { width: 320 }, furniture: { left: 65, width: 190, top: 85 },
    arrangement: { type: 'grid', rows: 2, cols: 2, gap: 5, rowGap: 5, anchor: 'furniture' },
    paintings: [{}, {}, {}, {}],
  }));
  near(g.group.bottom, 107);
  near(g.group.cx, 160);
  const s = computeLayout(normalizeLayout({
    wall: { width: 320 }, furniture: { left: 0, width: 100, top: 80 },
    arrangement: { type: 'single', anchor: 'furniture', furnitureGap: 20 },
    paintings: [{ width: 60, height: 40, hanger: { type: 'wire', drop: 8 } }],
  }));
  near(s.nails[0].x, 50);
  near(s.nails[0].y, 80 + 20 + 40 - 8);
});
test('over furniture: missing furniture falls back to the wall with a warning', () => {
  const c = computeLayout(normalizeLayout({ wall: { width: 320 }, arrangement: { type: 'row', anchor: 'furniture' }, paintings: rowPaintings }));
  near(c.group.cy, 145);
  assert.ok(c.warnings.some((w) => w.includes('no furniture')));
});
test('furniture drawn with wall anchor: warns when paintings come down behind it', () => {
  const c = computeLayout(normalizeLayout({ ...couchLayout, arrangement: { type: 'row', anchor: 'wall', centerY: 100 } }));
  assert.ok(c.warnings.some((w) => w.includes('behind the couch')));
});

// == normalization and units in JSON ==
test('lengthUnit in: inches converted to cm on load', () => {
  const l = normalizeLayout({
    lengthUnit: 'in', wall: { width: 120 },
    furniture: { left: 20, width: 80, top: 34 },
    arrangement: { type: 'single', centerY: 57, gap: 3, furnitureGap: 9 },
    paintings: [{ width: 20, height: 24, hanger: { type: 'drings', drop: 4, spacing: 12 } }],
  });
  near(l.wall.width, 304.8);
  near(l.arrangement.centerY, 144.78);
  near(l.arrangement.gap, 7.62);
  near(l.arrangement.furnitureGap, 22.86);
  near(l.furniture.top, 86.36);
  near(l.paintings[0].hanger.spacing, 30.48);
  assert.equal(l.lengthUnit, 'cm');
});
test('defaults: empty object gives a usable layout', () => {
  const l = normalizeLayout({});
  assert.equal(l.wall.width, 300);
  assert.equal(l.arrangement.centerY, 145);
  assert.equal(l.arrangement.furnitureGap, 22);
  assert.equal(l.paintings.length, 0);
  const c = computeLayout(l);
  assert.equal(c.nails.length, 0);
});
test('normalize rejects non-objects', () => {
  assert.throws(() => normalizeLayout(null));
  assert.throws(() => normalizeLayout([1, 2]));
});
test('serialize then normalize keeps the nails', () => {
  const l = normalizeLayout(couchLayout);
  const again = normalizeLayout(JSON.parse(JSON.stringify(serializeLayout(l))));
  const a = computeLayout(l).nails;
  const b = computeLayout(again).nails;
  assert.equal(a.length, b.length);
  a.forEach((n, i) => { near(n.x, b[i].x, 0.01); near(n.y, b[i].y, 0.01); });
});
test('nail rows group equal heights', () => {
  const rows = nailRows([{ y: 168 }, { y: 175 }, { y: 168.05 }]);
  assert.equal(rows.length, 2);
});

// == share hash ==
test('hash: base64url round trip with Polish characters', () => {
  const s = 'Ściana w salonie: żółć';
  assert.equal(base64UrlDecode(base64UrlEncode(s)), s);
  assert.ok(!/[+/=]/.test(base64UrlEncode(s + '???>>>')));
});
test('hash: layout round trip via URL', () => {
  const obj = serializeLayout(exampleLayout());
  obj.name = 'Salon, ściana z kanapą';
  const url = makeShareUrl('https://example.github.io/nail-it/', obj);
  assert.ok(url.startsWith('https://example.github.io/nail-it/#layout='));
  assert.deepEqual(decodeLayoutHash(url), obj);
  assert.deepEqual(decodeLayoutHash('#' + encodeLayoutHash(obj)), obj);
  assert.deepEqual(decodeLayoutHash(encodeLayoutHash(obj)), obj);
  assert.equal(decodeLayoutHash('#something-else'), null);
  assert.equal(decodeLayoutHash(''), null);
});
test('hash: replaces an existing hash on the base URL', () => {
  const url = makeShareUrl('https://x.io/app/index.html#layout=old', { a: 1 });
  assert.equal(url.split('#').length, 2);
});

// == wall frame ==
function rotY(p, deg) {
  const a = (deg * Math.PI) / 180;
  return [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
}
test('wall frame: axis aligned, both ends pinned, heights metric', () => {
  const f = buildWallFrame({ left: [0, 0, -2], right: [3.12, 0, -2], wallWidthCm: 315 });
  nearV(f.xAxis, [1, 0, 0]);
  nearV(f.zAxis, [0, 0, 1]); // toward a viewer standing at z = 0
  near(f.measuredCm, 312, 1e-9);
  near(f.diffPct, ((312 - 315) / 315) * 100, 1e-9);
  nearV(wallToWorld(f, 0, 0), [0, 0, -2]);
  nearV(wallToWorld(f, 315, 0), [3.12, 0, -2]); // right end pinned to the right point
  nearV(wallToWorld(f, 0, 145), [0, 1.45, -2]); // heights not scaled
  assert.ok(viewerInFront(f, [1, 1.5, 0]));
});
test('wall frame: rotated wall (37 deg), uneven floor, round trips', () => {
  const L = rotY([0.4, 0.012, -2.5], 37);
  const R = rotY([3.6, -0.008, -2.5], 37);
  const f = buildWallFrame({ left: L, right: R, wallWidthCm: 318 });
  near(f.floorY, 0.002, 1e-12);
  near(f.measuredCm, 320, 1e-6);
  near(len(f.xAxis), 1);
  near(f.xAxis[1], 0);
  near(f.zAxis[1], 0);
  near(f.xAxis[0] * f.zAxis[0] + f.xAxis[2] * f.zAxis[2], 0);
  const endR = wallToWorld(f, 318, 0);
  near(endR[0], R[0], 1e-9);
  near(endR[2], R[2], 1e-9);
  near(endR[1], 0.002, 1e-12); // floor height is the average of the two taps
  const p = wallToWorld(f, 160, 168);
  const back = worldToWall(f, p);
  near(back.u, 160, 1e-9);
  near(back.v, 168, 1e-9);
  near(back.w, 0, 1e-9);
  // a viewer 2 m in front of the wall middle
  const viewer = wallToWorld(f, 159, 150, 200);
  assert.ok(viewerInFront(f, viewer));
  const target = wallToWorld(f, 160, 168);
  const hit = rayToWall(f, viewer, norm(sub(target, viewer)));
  near(hit.u, 160, 1e-6);
  near(hit.v, 168, 1e-6);
  near(hit.t, len(sub(target, viewer)), 1e-9);
  // pointing away from the wall gives no hit
  assert.equal(rayToWall(f, viewer, norm(sub(viewer, target))), null);
});
test('wall frame: frame matrix matches wallToWorld', () => {
  const f = buildWallFrame({ left: rotY([0, 0, -2], -64), right: rotY([2.9, 0.01, -2], -64), wallWidthCm: 290 * 1.02 });
  const m = frameMatrix(f);
  for (const [u, v] of [[0, 0], [100, 145], [295.8, 200]]) {
    nearV(applyMatrix(m, [u / 100, v / 100, 0]), wallToWorld(f, u, v), 1e-9);
  }
});
test('wall frame: swapped left and right puts the viewer behind', () => {
  const f = buildWallFrame({ left: [3, 0, -2], right: [0, 0, -2], wallWidthCm: 300 });
  assert.equal(viewerInFront(f, [1.5, 1.5, 0]), false);
});
test('wall frame: refuses points closer than 20 cm', () => {
  assert.equal(buildWallFrame({ left: [0, 0, -2], right: [0.1, 0, -2], wallWidthCm: 300 }), null);
});
test('wall frame: wall method with explicit floor height', () => {
  const f = buildWallFrame({ left: [0, 1.1, -2], right: [3, 1.3, -2], wallWidthCm: 300, floorY: -0.02 });
  nearV(f.origin, [0, -0.02, -2]);
  near(worldToWall(f, [1, 1.43, -2]).v, 145);
});
test('center ray: identity camera, off-center principal point, rotated camera', () => {
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.5, 0, 1];
  const r = centerRay(I, null);
  nearV(r.dir, [0, 0, -1]);
  nearV(r.origin, [0, 1.5, 0]);
  const P = [2, 0, 0, 0, 0, 3, 0, 0, 0.02, -0.03, -1, -1, 0, 0, -0.2, 0];
  const r2 = centerRay(I, P);
  // NDC (0,0) must project back to the screen center
  const d = r2.viewDir;
  const clipX = P[0] * d[0] + P[8] * d[2];
  const clipY = P[5] * d[1] + P[9] * d[2];
  near(clipX, 0, 1e-12);
  near(clipY, 0, 1e-12);
  // camera yawed 90 deg left: forward becomes -x
  const Y = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1.5, 0, 1];
  nearV(centerRay(Y, null).dir, [-1, 0, 0]);
});
test('pose from matrix reads position and up axis', () => {
  const p = poseFromMatrix([1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 2, 0.5, -3, 1]);
  nearV(p.pos, [2, 0.5, -3]);
  nearV(p.up, [0, 0, -1]);
});
test('floor extension: ray meets a horizontal plane', () => {
  const r = rayToHorizontalPlane([0, 1.5, 0], norm([0, -1, -1]), 0);
  nearV(r.point, [0, 0, -1.5], 1e-9);
  assert.equal(rayToHorizontalPlane([0, 1.5, 0], [0, 1, 0], 0), null);
});
test('nearest nail and offset text', () => {
  const nails = [{ n: 1, x: 92, y: 168 }, { n: 2, x: 160, y: 175 }];
  const nn = nearestNail(nails, 157.5, 174);
  assert.equal(nn.nail.n, 2);
  near(nn.dx, 2.5);
  near(nn.dy, 1);
  assert.equal(offsetText(nn.dx, nn.dy, 'cm'), '2.5 cm right, 1 cm up');
  assert.equal(offsetText(-2.5, -1, 'cm'), '2.5 cm left, 1 cm down');
  assert.equal(offsetText(0.1, -0.2, 'cm'), 'On the mark');
  assert.equal(offsetText(-2.54, 0, 'in'), '1 in left');
});

// == AR controller with synthetic frames ==
function scenario({ deg = 25, measuredScale = 1, wallWidthCm = 315 } = {}) {
  // Real wall from (0,0,-2) to (W,0,-2) in a rotated world. AR measures W * measuredScale.
  const Wm = (wallWidthCm / 100) * measuredScale;
  const L = rotY([0, 0.01, -2], deg);
  const R = rotY([Wm, -0.01, -2], deg);
  const eye = rotY([Wm / 2, 1.4, -0.6], deg);
  const ray = (target) => ({ origin: eye, dir: norm(sub(target, eye)), emulated: false });
  const floorHit = (p) => ({ pos: p, up: [0, 1, 0], ref: { id: Math.random() } });
  return { L, R, eye, ray, floorHit, wallWidthCm };
}
const layoutForAR = computeLayout(normalizeLayout(couchLayout));

test('controller: floor calibration, check, guidance and buzz', () => {
  const s = scenario();
  const c = new ARController({ wallWidthCm: s.wallWidthCm, nails: layoutForAR.nails, unit: 'cm', leftRef: 'door trim', rightRef: 'corner' });
  let r = c.update({ time: 0, viewer: s.ray(s.L), hits: [] });
  assert.equal(r.state, 'floorLeft');
  assert.equal(r.candidate, null);
  assert.equal(r.ui.primary.enabled, false);
  c.act('set'); // nothing under the dot yet
  r = c.update({ time: 10, viewer: s.ray(s.L), hits: [] });
  assert.equal(r.state, 'floorLeft');
  assert.ok(r.ui.flash);
  // wall hits are ignored while looking for the floor
  r = c.update({ time: 20, viewer: s.ray(s.L), hits: [{ pos: [0, 1, -2], up: [0, 0, 1] }] });
  assert.equal(r.candidate, null);
  c.act('tap');
  r = c.update({ time: 30, viewer: s.ray(s.L), hits: [s.floorHit(s.L)] });
  assert.equal(r.state, 'floorRight');
  assert.equal(r.capture.key, 'left');
  c.act('set');
  r = c.update({ time: 40, viewer: s.ray(s.R), hits: [s.floorHit(s.R)] });
  assert.equal(r.state, 'check');
  assert.equal(r.capture.key, 'right');
  assert.equal(r.ui.primary.action, 'start');
  assert.equal(r.ui.tone, 'good');
  assert.ok(r.ui.body.includes('AR measured 315 cm, you entered 315 cm'));
  c.act('start');
  // aim 2.5 cm left of and 1 cm below nail 2
  const nail = layoutForAR.nails[1];
  const target = wallToWorld(r.frame, nail.x - 2.5, nail.y - 1);
  r = c.update({ time: 50, viewer: s.ray(target), hits: [] });
  assert.equal(r.state, 'guide');
  assert.equal(r.nearest.nail.n, 2);
  near(r.nearest.dx, 2.5, 1e-6);
  near(r.nearest.dy, 1, 1e-6);
  assert.equal(r.ui.readout.small, '2.5 cm right, 1 cm up');
  assert.equal(r.buzz, false);
  r = c.update({ time: 60, viewer: s.ray(wallToWorld(r.frame, nail.x + 0.2, nail.y - 0.2)), hits: [] });
  assert.equal(r.onTarget, true);
  assert.equal(r.buzz, true);
  r = c.update({ time: 70, viewer: s.ray(wallToWorld(r.frame, nail.x + 0.6, nail.y)), hits: [] });
  assert.equal(r.onTarget, true, 'hysteresis keeps it green just past 0.5 cm');
  assert.equal(r.buzz, false);
  r = c.update({ time: 80, viewer: s.ray(wallToWorld(r.frame, nail.x + 3, nail.y)), hits: [] });
  assert.equal(r.onTarget, false);
});
test('controller: scale mismatch over 3% warns, x stays pinned to both ends', () => {
  const s = scenario({ measuredScale: 0.95 });
  const c = new ARController({ wallWidthCm: s.wallWidthCm, nails: layoutForAR.nails, unit: 'cm' });
  c.act('set');
  c.update({ time: 0, viewer: s.ray(s.L), hits: [s.floorHit(s.L)] });
  c.act('set');
  const r = c.update({ time: 1, viewer: s.ray(s.R), hits: [s.floorHit(s.R)] });
  assert.equal(r.ui.tone, 'warn');
  assert.equal(r.ui.primary.label, 'Use anyway');
  near(r.frame.diffPct, -5, 1e-6);
  const end = wallToWorld(r.frame, s.wallWidthCm, 0);
  near(end[0], s.R[0], 1e-9);
  near(end[2], s.R[2], 1e-9);
});
test('controller: swapped points ask for a redo', () => {
  const s = scenario();
  const c = new ARController({ wallWidthCm: s.wallWidthCm, nails: [] });
  c.act('set');
  c.update({ time: 0, viewer: s.ray(s.R), hits: [s.floorHit(s.R)] });
  c.act('set');
  const r = c.update({ time: 1, viewer: s.ray(s.L), hits: [s.floorHit(s.L)] });
  assert.equal(r.swapped, true);
  assert.equal(r.ui.primary.action, 'redo');
  c.act('redo');
  assert.equal(c.state, 'floorLeft');
});
test('controller: floor extended past the mapped area (estimated point)', () => {
  const s = scenario();
  const c = new ARController({ wallWidthCm: s.wallWidthCm, nails: [] });
  c.update({ time: 0, viewer: s.ray([s.L[0], 0, s.L[2] + 0.8]), hits: [s.floorHit([s.L[0], 0.01, s.L[2] + 0.8])] });
  const r = c.update({ time: 1, viewer: s.ray(s.L), hits: [] });
  assert.equal(r.candidate.kind, 'estimated');
  near(r.candidate.pos[1], 0.01, 1e-9);
  near(r.candidate.pos[0], s.L[0], 1e-6);
  near(r.candidate.pos[2], s.L[2], 1e-6);
});
test('controller: anchors move the points and the frame follows', () => {
  const s = scenario();
  const c = new ARController({ wallWidthCm: s.wallWidthCm, nails: [] });
  c.act('set');
  c.update({ time: 0, viewer: s.ray(s.L), hits: [s.floorHit(s.L)] });
  c.act('set');
  c.update({ time: 1, viewer: s.ray(s.R), hits: [s.floorHit(s.R)] });
  const shifted = [s.L[0] + 0.01, s.L[1], s.L[2]];
  const r = c.update({ time: 2, viewer: s.ray(s.R), hits: [], anchors: { left: shifted } });
  nearV(r.frame.origin.filter((_, i) => i !== 1), [shifted[0], shifted[2]], 1e-12);
});
test('controller: wall method with floor tap and with skip', () => {
  const s = scenario({ deg: -40 });
  const wallUp = rotY([0, 0, 1], -40);
  const Lw = [s.L[0], 1.2, s.L[2]];
  const Rw = [s.R[0], 0.9, s.R[2]];
  const c = new ARController({ wallWidthCm: s.wallWidthCm, nails: layoutForAR.nails, method: 'wall' });
  assert.equal(c.state, 'wallLeft');
  c.act('set');
  let r = c.update({ time: 0, viewer: s.ray(Lw), hits: [{ pos: [0, 0, 0], up: [0, 1, 0] }, { pos: Lw, up: wallUp }] });
  assert.equal(r.capture.key, 'left');
  c.act('set');
  r = c.update({ time: 1, viewer: s.ray(Rw), hits: [{ pos: Rw, up: wallUp }] });
  assert.equal(r.state, 'wallFloor');
  c.act('set');
  r = c.update({ time: 2, viewer: s.ray([1, -0.03, -1]), hits: [s.floorHit([1, -0.03, -1])] });
  assert.equal(r.state, 'check');
  near(r.frame.floorY, -0.03, 1e-12);
  near(r.frame.measuredCm, 315, 1e-6);
  // skip path uses local-floor y = 0
  const c2 = new ARController({ wallWidthCm: s.wallWidthCm, nails: [], method: 'wall' });
  c2.act('set');
  c2.update({ time: 0, viewer: s.ray(Lw), hits: [{ pos: Lw, up: wallUp }] });
  c2.act('set');
  c2.update({ time: 1, viewer: s.ray(Rw), hits: [{ pos: Rw, up: wallUp }] });
  c2.act('skipFloor');
  r = c2.update({ time: 2, viewer: s.ray(Rw), hits: [] });
  assert.equal(r.state, 'check');
  near(r.frame.floorY, 0);
  assert.ok(r.ui.body.includes('guess'));
});
test('controller: switching methods resets the steps', () => {
  const c = new ARController({ wallWidthCm: 300, nails: [] });
  c.act('useWall');
  assert.equal(c.state, 'wallLeft');
  c.act('useFloor');
  assert.equal(c.state, 'floorLeft');
});

// == 2D plan ==
test('plan SVG: one marker per nail, furniture drawn, no NaN', () => {
  const l = normalizeLayout(couchLayout);
  const c = computeLayout(l);
  const svg = renderPlanSVG(c, l, 'cm');
  assert.ok(svg.startsWith('<svg'));
  assert.equal((svg.match(/class="nail-dot"/g) || []).length, c.nails.length);
  assert.ok(svg.includes('class="furniture"'));
  assert.ok(!svg.includes('NaN'));
  const rows = nailTableRows(c, l, 'in');
  assert.equal(rows.length, 3);
  assert.ok(rows[0].fromLeft.endsWith(' in'));
});
test('example layout: nails as briefed', () => {
  const c = computeLayout(exampleLayout());
  assert.deepEqual(c.nails.map((n) => [n.x, n.y]), [[92, 168], [160, 175], [228, 168]]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
