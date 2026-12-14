// WebXR glue: camera feed, hit testing, anchors, three.js drawing, overlay buttons.
// All decisions (which step, which point, nail offsets) live in ar-controller.js, which is
// unit tested. This file only moves data between WebXR, the controller and the screen.
//
// Written defensively: every optional WebXR feature (dom-overlay, anchors, plane-detection,
// offset rays, enabledFeatures) is feature-checked and logged, and failures fall back.

import * as THREE from '../vendor/three/three.module.js';
import { ARController } from './ar-controller.js';
import { frameMatrix, centerRay, poseFromMatrix } from './wallframe.js';
import { nailRows } from './layout.js';
import { log, logText, onLog } from './debuglog.js';

const COLORS = {
  nail: 0xff2d55,
  nailNear: 0xffd60a,
  nailOn: 0x34c759,
  painting: 0x00d1ff,
  fill: 0xffffff,
  level: 0xff2d55,
  ref: 0xffffff,
  furniture: 0xffb020,
  reticleFloor: 0x34c759,
  reticleWall: 0x00d1ff,
  reticleEstimated: 0xffb020,
};

// Draw order: everything ignores depth so the real wall never hides it.
const ORDER = { fill: 1, furniture: 2, ref: 3, outline: 4, level: 5, ring: 6, dot: 7, label: 8, marker: 9, reticle: 10, hud: 20 };

function mat(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  });
}

function mesh(geometry, material, order) {
  const m = new THREE.Mesh(geometry, material);
  m.renderOrder = order;
  m.frustumCulled = false;
  return m;
}

// Axis-aligned strip on the wall plane (x right, y up, metres). Lines in WebGL are 1 px,
// so outlines are thin planes instead.
function hStrip(x1, x2, y, width, material, order) {
  const m = mesh(new THREE.PlaneGeometry(Math.abs(x2 - x1), width), material, order);
  m.position.set((x1 + x2) / 2, y, 0);
  return m;
}
function vStrip(x, y1, y2, width, material, order) {
  const m = mesh(new THREE.PlaneGeometry(width, Math.abs(y2 - y1)), material, order);
  m.position.set(x, (y1 + y2) / 2, 0);
  return m;
}
function rectOutline(group, left, bottom, right, top, width, material, order) {
  group.add(hStrip(left, right, top, width, material, order));
  group.add(hStrip(left, right, bottom, width, material, order));
  group.add(vStrip(left, bottom, top, width, material, order));
  group.add(vStrip(right, bottom, top, width, material, order));
}

function textTexture(text, { fg = '#fff', bg = 'rgba(0,0,0,0.75)', round = false, px = 96, padX = 24 } = {}) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = `700 ${px}px system-ui, Roboto, sans-serif`;
  const tw = Math.ceil(ctx.measureText(text).width);
  const h = Math.ceil(px * 1.35);
  const w = round ? h : tw + padX * 2;
  c.width = Math.max(w, h);
  c.height = h;
  ctx.font = `700 ${px}px system-ui, Roboto, sans-serif`;
  ctx.fillStyle = bg;
  if (round) {
    ctx.beginPath();
    ctx.arc(c.width / 2, h / 2, h / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const r = h * 0.25;
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.arcTo(c.width, 0, c.width, h, r);
    ctx.arcTo(c.width, h, 0, h, r);
    ctx.arcTo(0, h, 0, 0, r);
    ctx.arcTo(0, 0, c.width, 0, r);
    ctx.fill();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, h / 2 + px * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: c.width / c.height };
}

// A text label lying on the wall plane. height in metres.
function label(text, height, opts, order = ORDER.label) {
  const { tex, aspect } = textTexture(text, opts);
  const m = mesh(new THREE.PlaneGeometry(height * aspect, height), new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  }), order);
  return m;
}

// Everything drawn on the wall, in wall-local metres (u/100, v/100). The group's matrix
// (from wallframe.frameMatrix) places it in the room and applies the proportional x scale.
function buildWallContent(layout, computed) {
  const g = new THREE.Group();
  const cm = (v) => v / 100;
  const W = cm(layout.wall.width);
  const refH = layout.wall.height ? cm(layout.wall.height) : 2.2;

  // Floor line and the two reference uprights: should sit on the real door trim, corner, floor.
  const refMat = mat(COLORS.ref, 0.85);
  g.add(hStrip(0, W, 0.003, 0.006, refMat, ORDER.ref));
  g.add(vStrip(0.003, 0, refH, 0.006, refMat, ORDER.ref));
  g.add(vStrip(W - 0.003, 0, refH, 0.006, refMat, ORDER.ref));
  const lRef = label(layout.wall.leftRef, 0.035, { bg: 'rgba(0,0,0,0.6)', px: 64 });
  lRef.position.set(0.02 + lRef.geometry.parameters.width / 2, 0.06, 0);
  g.add(lRef);
  const rRef = label(layout.wall.rightRef, 0.035, { bg: 'rgba(0,0,0,0.6)', px: 64 });
  rRef.position.set(W - 0.02 - rRef.geometry.parameters.width / 2, 0.06, 0);
  g.add(rRef);

  // Furniture outline, to sanity check the calibration against the real couch.
  if (computed.furniture) {
    const f = computed.furniture;
    const fm = mat(COLORS.furniture, 0.9);
    rectOutline(g, cm(f.left), 0, cm(f.left + f.width), cm(f.top), 0.006, fm, ORDER.furniture);
    const fl = label(f.label, 0.04, { bg: 'rgba(120,70,0,0.75)', px: 64 });
    fl.position.set(cm(f.left + f.width / 2), cm(f.top) - 0.05, 0);
    g.add(fl);
  }

  // Paintings: light fill, outline, label.
  const fillMat = mat(COLORS.fill, 0.16);
  const outMat = mat(COLORS.painting, 0.95);
  for (const p of computed.placed) {
    const fill = mesh(new THREE.PlaneGeometry(cm(p.width), cm(p.height)), fillMat, ORDER.fill);
    fill.position.set(cm(p.cx), cm(p.cy), 0);
    g.add(fill);
    rectOutline(g, cm(p.left), cm(p.bottom), cm(p.right), cm(p.top), 0.005, outMat, ORDER.outline);
    const pl = label(p.label, 0.05, { bg: 'rgba(0,60,80,0.75)', px: 72 });
    pl.position.set(cm(p.left) + 0.02 + pl.geometry.parameters.width / 2, cm(p.bottom) + 0.045, 0);
    g.add(pl);
  }

  // Faint level line through each nail row.
  const levelMat = mat(COLORS.level, 0.35);
  for (const y of nailRows(computed.nails)) g.add(hStrip(0, W, cm(y), 0.002, levelMat, ORDER.level));

  // Nails: bright dot, ring and crosshair, number badge. Materials per nail so the nearest
  // one can change colour.
  const nailObjs = [];
  for (const n of computed.nails) {
    const color = COLORS.nail;
    const ringMat = mat(color, 1);
    const crossMat = mat(color, 0.95);
    const dotMat = mat(color, 1);
    const ng = new THREE.Group();
    ng.position.set(cm(n.x), cm(n.y), 0);
    ng.add(mesh(new THREE.RingGeometry(0.012, 0.0155, 48), ringMat, ORDER.ring));
    ng.add(mesh(new THREE.CircleGeometry(0.0035, 24), dotMat, ORDER.dot));
    // crosshair arms with a gap around the dot
    ng.add(hStrip(-0.035, -0.006, 0, 0.0016, crossMat, ORDER.ring));
    ng.add(hStrip(0.006, 0.035, 0, 0.0016, crossMat, ORDER.ring));
    ng.add(vStrip(0, -0.035, -0.006, 0.0016, crossMat, ORDER.ring));
    ng.add(vStrip(0, 0.006, 0.035, 0.0016, crossMat, ORDER.ring));
    const badge = label(String(n.n), 0.03, { bg: 'rgba(0,0,0,0.85)', round: true, px: 80 });
    badge.position.set(0.032, 0.032, 0);
    ng.add(badge);
    g.add(ng);
    nailObjs.push({ n: n.n, mats: [ringMat, crossMat, dotMat] });
  }
  return { group: g, nailObjs };
}

function buildReticle() {
  const g = new THREE.Group();
  const m = mat(COLORS.reticleFloor, 0.95);
  g.add(mesh(new THREE.RingGeometry(0.035, 0.045, 48), m, ORDER.reticle));
  g.add(mesh(new THREE.CircleGeometry(0.005, 16), m, ORDER.reticle));
  g.matrixAutoUpdate = false;
  g.visible = false;
  return { group: g, material: m };
}

function buildPointMarker(text, color) {
  const g = new THREE.Group();
  const m = mat(color, 0.95);
  const pole = mesh(new THREE.BoxGeometry(0.006, 0.3, 0.006), m, ORDER.marker);
  pole.position.y = 0.15;
  g.add(pole);
  const ring = mesh(new THREE.RingGeometry(0.03, 0.038, 40), m, ORDER.marker);
  ring.rotation.x = -Math.PI / 2;
  g.add(ring);
  const t = label(text, 0.06, { bg: 'rgba(0,0,0,0.8)', round: true, px: 80 }, ORDER.marker);
  t.position.y = 0.34;
  g.add(t);
  g.visible = false;
  return { group: g, text: t };
}

// Fallback HUD when dom-overlay is not granted: a text panel fixed in front of the camera.
function buildHud() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = mesh(new THREE.PlaneGeometry(0.24, 0.09), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }), ORDER.hud);
  m.position.set(0, -0.07, -0.35);
  return {
    mesh: m,
    draw(lines) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#fff';
      ctx.font = '700 44px system-ui, Roboto, sans-serif';
      let y = 60;
      for (const line of lines) {
        ctx.fillText(line.slice(0, 48), 24, y);
        y += 58;
        ctx.font = '500 36px system-ui, Roboto, sans-serif';
      }
      tex.needsUpdate = true;
    },
  };
}

export async function runAR(session, { layout, computed, onEnd }) {
  const $ = (id) => document.getElementById(id);
  const els = {
    overlay: $('xr-overlay'), top: document.querySelector('.xr-top'), tracking: $('xr-tracking'), calib: $('xr-calib'),
    title: $('xr-title'), body: $('xr-body'), hint: $('xr-hint'), flash: $('xr-flash'), link: $('xr-link'),
    readout: $('xr-readout'), big: $('xr-readout-big'), small: $('xr-readout-small'), extra: $('xr-readout-extra'),
    primary: $('xr-primary'), secondary: $('xr-secondary'), recal: $('xr-recal'), logBtn: $('xr-logbtn'), exit: $('xr-exit'), log: $('xr-log'),
  };

  const ctrl = new ARController({
    wallWidthCm: layout.wall.width,
    nails: computed.nails,
    unit: layout.unit,
    leftRef: layout.wall.leftRef,
    rightRef: layout.wall.rightRef,
  });

  // == session facts, logged so problems can be reported from the phone
  const features = session.enabledFeatures ? Array.from(session.enabledFeatures) : null;
  log('info', 'AR session started. Features:', features ? features.join(', ') : 'unknown (enabledFeatures not supported)');
  const hasOverlay = !!session.domOverlayState;
  log('info', 'DOM overlay:', hasOverlay ? session.domOverlayState.type : 'not granted, using tap only with a text panel');
  const anchorsWanted = features ? features.includes('anchors') : true;

  // == three.js
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
  document.body.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 60);
  scene.add(camera);

  const wall = buildWallContent(layout, computed);
  const wallGroup = wall.group;
  wallGroup.matrixAutoUpdate = false;
  wallGroup.visible = false;
  scene.add(wallGroup);
  const reticle = buildReticle();
  scene.add(reticle.group);
  const markers = {
    left: buildPointMarker('L', 0xffffff),
    right: buildPointMarker('R', 0xffffff),
    floor: buildPointMarker('F', 0xffb020),
  };
  Object.values(markers).forEach((m) => scene.add(m.group));
  const hud = hasOverlay ? null : buildHud();
  if (hud) camera.add(hud.mesh);

  // If the session ends while we are still setting up (back button, camera denied),
  // remember it and clean up once setup is done.
  let endedEarly = false;
  const onEarlyEnd = () => { endedEarly = true; };
  session.addEventListener('end', onEarlyEnd);
  let refSpace;
  let viewerSpace;
  try {
    await renderer.xr.setSession(session);
    refSpace = renderer.xr.getReferenceSpace();
    viewerSpace = await session.requestReferenceSpace('viewer');
  } catch (e) {
    session.removeEventListener('end', onEarlyEnd);
    renderer.dispose();
    canvas.remove();
    throw e;
  }

  let ended = false;

  // == hit test source: viewer space, ray through the exact screen centre.
  // Created on the first frame because the centre ray needs the projection matrix.
  let hitSource = null;
  let hitSourceRequested = false;
  async function requestHitSource(viewDir) {
    hitSourceRequested = true;
    if (viewDir && typeof XRRay !== 'undefined' && Math.abs(viewDir[0]) + Math.abs(viewDir[1]) > 1e-4) {
      try {
        const ray = new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: viewDir[0], y: viewDir[1], z: viewDir[2], w: 0 });
        hitSource = await session.requestHitTestSource({ space: viewerSpace, offsetRay: ray });
        log('info', 'Hit test ready (centre ray corrected for the camera).');
        return;
      } catch (e) {
        log('warn', 'Offset ray hit test failed, using the default ray:', e);
      }
    }
    try {
      hitSource = await session.requestHitTestSource({ space: viewerSpace });
      log('info', 'Hit test ready.');
    } catch (e) {
      log('error', 'Hit test source failed, trying again in 2 s:', e);
      setTimeout(() => { if (!ended) hitSourceRequested = false; }, 2000);
    }
  }

  // == anchors
  const anchors = { left: null, right: null, floor: null };
  function clearAnchors() {
    for (const k of Object.keys(anchors)) {
      if (anchors[k]) {
        try {
          anchors[k].delete();
        } catch (e) {
          /* already gone */
        }
      }
      anchors[k] = null;
    }
  }
  // Must run inside the XR frame callback: hit results and frames are only valid there.
  function createAnchor(capture, frame) {
    if (!anchorsWanted) return;
    let p = null;
    try {
      if (capture.ref && typeof capture.ref.createAnchor === 'function') {
        p = capture.ref.createAnchor(); // attached to the detected plane, tracks best
      } else if (typeof frame.createAnchor === 'function' && typeof XRRigidTransform !== 'undefined') {
        const [x, y, z] = capture.pos;
        p = frame.createAnchor(new XRRigidTransform({ x, y, z }), refSpace);
      }
    } catch (e) {
      log('warn', `Anchor for ${capture.key} not created:`, e);
    }
    if (!p) {
      log('info', `No anchor for ${capture.key}, using the fixed point.`);
      return;
    }
    const token = ctrl.resetCount;
    p.then((a) => {
      if (ended || token !== ctrl.resetCount) {
        a.delete();
        return;
      }
      if (anchors[capture.key]) anchors[capture.key].delete();
      anchors[capture.key] = a;
      log('info', `Anchor ready: ${capture.key}`);
    }, (e) => log('warn', `Anchor for ${capture.key} failed:`, e));
  }

  // == overlay UI
  let ui = null;
  let uiSig = '';
  let lastCapture = 0;
  function setBtn(btn, spec) {
    btn.hidden = !spec;
    if (spec) {
      btn.textContent = spec.label;
      btn.disabled = spec.enabled === false;
    }
  }
  function renderUi(u) {
    const sig = JSON.stringify(u);
    if (sig === uiSig) return;
    uiSig = sig;
    ui = u;
    if (hud) {
      const lines = [u.title];
      if (u.readout) lines.push(u.readout.big, u.readout.small || '');
      else lines.push(u.primary ? `Tap the screen: ${u.primary.label}` : '', u.hint || '');
      lines.push('Press back to exit.');
      hud.draw(lines.filter(Boolean));
      return;
    }
    els.tracking.textContent = u.statusLabel || 'Tracking';
    els.tracking.className = `pill ${u.statusTone || ''}`;
    els.calib.hidden = !u.calib;
    els.calib.textContent = u.calib || '';
    els.top.className = `xr-top xr-ui tone-${u.tone}`;
    els.title.textContent = u.title;
    els.body.textContent = u.body;
    const hintText = u.statusTone === 'warn' ? u.status : u.hint || '';
    els.hint.hidden = !hintText;
    els.hint.textContent = hintText;
    els.flash.hidden = !u.flash;
    els.flash.textContent = u.flash || '';
    setBtn(els.link, u.link);
    setBtn(els.primary, u.primary);
    setBtn(els.secondary, u.secondary);
    els.readout.hidden = !u.readout;
    if (u.readout) {
      els.readout.className = u.readout.tone === 'good' ? 'good' : '';
      els.big.textContent = u.readout.big;
      els.small.textContent = u.readout.small || '';
      els.extra.textContent = u.readout.extra || '';
    }
  }
  const act = (action) => {
    if (!action) return;
    if ((action === 'set' || action === 'tap') && performance.now() - lastCapture < 600) return;
    if (action === 'redo' || action === 'useWall' || action === 'useFloor') clearAnchors();
    ctrl.act(action);
    log('info', `Action: ${action} (step ${ctrl.state})`);
  };
  els.primary.onclick = () => ui && ui.primary && act(ui.primary.action);
  els.secondary.onclick = () => ui && ui.secondary && act(ui.secondary.action);
  els.link.onclick = () => ui && ui.link && act(ui.link.action);
  els.recal.onclick = () => {
    clearAnchors();
    ctrl.reset();
    log('info', 'Recalibrate.');
  };
  els.exit.onclick = () => session.end().catch(() => {});
  const renderXrLog = () => {
    els.log.textContent = logText().split('\n').slice(-80).join('\n');
    els.log.scrollTop = els.log.scrollHeight;
  };
  els.logBtn.onclick = () => {
    els.log.hidden = !els.log.hidden;
    if (!els.log.hidden) renderXrLog();
  };
  const offLog = onLog(() => {
    if (!els.log.hidden) renderXrLog();
  });
  els.log.hidden = true;

  // Taps on overlay buttons and panels must not also count as AR screen taps.
  const beforeSelect = (e) => {
    if (e.target && e.target.closest && e.target.closest('.xr-ui')) e.preventDefault();
  };
  els.overlay.addEventListener('beforexrselect', beforeSelect);

  // A tap on the open camera view sets the current point (same as the yellow button).
  session.addEventListener('select', () => {
    if (!hasOverlay) {
      const a = ui && ui.primary ? ui.primary.action : 'tap';
      act(a === 'set' ? 'tap' : a);
      return;
    }
    if (ctrl.isSetState()) act('tap');
  });
  session.addEventListener('visibilitychange', () => log('info', 'Session visibility:', session.visibilityState));

  // == frame loop
  const tmpMatrix = new THREE.Matrix4();
  const upZ = new THREE.Vector3(0, 0, 1);
  const tmpUp = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  let lastEmulated = null;
  let lastHitCount = -1;
  let lastPlaneLog = 0;
  let lastPlaneSig = '';
  let frameErrors = 0;

  function onFrame(time, frame) {
    if (!frame || ended) return;
    try {
      const pose = frame.getViewerPose(refSpace);
      let viewer = null;
      if (pose && pose.views.length) {
        const view = pose.views[0];
        const ray = centerRay(view.transform.matrix, view.projectionMatrix);
        viewer = { origin: ray.origin, dir: ray.dir, emulated: !!pose.emulatedPosition };
        if (!hitSourceRequested) requestHitSource(ray.viewDir);
        if (lastEmulated !== viewer.emulated) {
          lastEmulated = viewer.emulated;
          log(viewer.emulated ? 'warn' : 'info', viewer.emulated ? 'Tracking lost (position emulated).' : 'Tracking OK.');
        }
      }

      const hits = [];
      if (hitSource) {
        for (const r of frame.getHitTestResults(hitSource)) {
          const hp = r.getPose(refSpace);
          if (!hp) continue;
          const { pos, up } = poseFromMatrix(hp.transform.matrix);
          hits.push({ pos, up, ref: r });
        }
      }
      const hitState = hits.length ? 1 : 0;
      if (hitState !== lastHitCount) {
        lastHitCount = hitState;
        log('info', hits.length ? 'Surface found under the dot.' : 'No surface under the dot.');
      }

      const anchorPos = {};
      const anchorState = {};
      for (const key of Object.keys(anchors)) {
        const a = anchors[key];
        if (!a) continue;
        const tracked = !frame.trackedAnchors || frame.trackedAnchors.has(a);
        const ap = tracked ? frame.getPose(a.anchorSpace, refSpace) : null;
        if (ap) {
          const p = ap.transform.position;
          anchorPos[key] = [p.x, p.y, p.z];
          anchorState[key] = 'tracked';
        } else {
          anchorState[key] = 'lost';
        }
      }

      if (frame.detectedPlanes && time - lastPlaneLog > 3000) {
        lastPlaneLog = time;
        let h = 0;
        let v = 0;
        frame.detectedPlanes.forEach((pl) => {
          if (pl.orientation === 'horizontal') h += 1;
          else v += 1;
        });
        const sig = `${h}/${v}`;
        if (sig !== lastPlaneSig) {
          lastPlaneSig = sig;
          log('info', `Planes: ${h} floor or table, ${v} wall.`);
        }
      }

      const res = ctrl.update({ time, viewer, hits, anchors: anchorPos, anchorState });

      if (res.capture) {
        lastCapture = performance.now();
        const p = res.capture.pos.map((v) => v.toFixed(3)).join(', ');
        log('info', `Set ${res.capture.key} (${res.capture.kind}) at ${p}`);
        createAnchor(res.capture, frame);
        if (navigator.vibrate) navigator.vibrate(30);
      }
      if (res.buzz && navigator.vibrate) navigator.vibrate([60, 40, 60]);

      // reticle on the surface under the centre dot
      const c = res.candidate;
      reticle.group.visible = !!c;
      if (c) {
        tmpUp.set(c.up[0], c.up[1], c.up[2]).normalize();
        tmpQ.setFromUnitVectors(upZ, tmpUp);
        tmpPos.set(c.pos[0], c.pos[1], c.pos[2]);
        reticle.group.matrix.compose(tmpPos, tmpQ, one);
        reticle.material.color.setHex(c.kind === 'estimated' ? COLORS.reticleEstimated : c.kind === 'wall' ? COLORS.reticleWall : COLORS.reticleFloor);
      }

      // calibration point markers
      for (const key of Object.keys(markers)) {
        const pt = res.points[key];
        markers[key].group.visible = !!pt && res.state !== 'guide';
        if (pt) markers[key].group.position.set(pt[0], pt[1], pt[2]);
      }

      // the layout on the wall
      wallGroup.visible = res.showLayout;
      if (res.frame) {
        tmpMatrix.fromArray(frameMatrix(res.frame));
        wallGroup.matrix.copy(tmpMatrix);
        wallGroup.matrixWorldNeedsUpdate = true;
      }
      const nearN = res.nearest ? res.nearest.nail.n : null;
      for (const o of wall.nailObjs) {
        const color = o.n === nearN ? (res.onTarget ? COLORS.nailOn : COLORS.nailNear) : COLORS.nail;
        for (const m of o.mats) m.color.setHex(color);
      }

      renderUi(res.ui);
      frameErrors = 0;
    } catch (e) {
      frameErrors += 1;
      if (frameErrors < 5 || frameErrors % 300 === 0) log('error', 'Frame error:', e);
    }
    renderer.render(scene, camera);
  }

  function cleanup() {
    if (ended) return;
    ended = true;
    renderer.setAnimationLoop(null);
    try {
      if (hitSource) hitSource.cancel();
    } catch (e) {
      /* ignore */
    }
    clearAnchors();
    offLog();
    els.overlay.removeEventListener('beforexrselect', beforeSelect);
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    renderer.dispose();
    canvas.remove();
    onEnd();
  }
  session.removeEventListener('end', onEarlyEnd);
  session.addEventListener('end', cleanup);
  if (endedEarly) {
    log('warn', 'AR session ended during setup.');
    cleanup();
    return;
  }

  renderer.setAnimationLoop(onFrame);
  renderUi(ctrl.update({ time: 0, viewer: null, hits: [] }).ui);
}
