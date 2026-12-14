// AR calibration and guidance state machine. Pure logic, no WebXR and no three.js:
// ar.js feeds it plain numbers every frame and draws what it returns. This keeps the
// tricky part testable in Node with synthetic points.
//
// States:
//   floor method (default): floorLeft -> floorRight -> check -> guide
//   wall method (secondary): wallLeft -> wallRight -> wallFloor -> check -> guide

import {
  buildWallFrame,
  rayToWall,
  rayToHorizontalPlane,
  rayToPlane,
  viewerInFront,
  nearestNail,
  len,
  sub,
} from './wallframe.js';
import { formatLength, roundForTape } from './units.js';

export const ON_TARGET_CM = 0.5;
const OFF_TARGET_CM = 0.8; // hysteresis so the buzz does not repeat on jitter
export const WARN_PCT = 3;
const MAX_HIT_M = 8;
const FLASH_MS = 2500;

const SET_STATES = ['floorLeft', 'floorRight', 'wallLeft', 'wallRight', 'wallFloor'];

export function offsetText(dx, dy, unit) {
  const parts = [];
  if (roundForTape(Math.abs(dx), unit) > 0) parts.push(`${formatLength(Math.abs(dx), unit)} ${dx > 0 ? 'right' : 'left'}`);
  if (roundForTape(Math.abs(dy), unit) > 0) parts.push(`${formatLength(Math.abs(dy), unit)} ${dy > 0 ? 'up' : 'down'}`);
  return parts.length ? parts.join(', ') : 'On the mark';
}

export class ARController {
  // opts: { wallWidthCm, nails: [{ n, x, y, label }], unit, leftRef, rightRef, method }
  constructor(opts) {
    this.wallWidthCm = opts.wallWidthCm;
    this.nails = opts.nails || [];
    this.unit = opts.unit || 'cm';
    this.leftRef = opts.leftRef || 'left corner';
    this.rightRef = opts.rightRef || 'right corner';
    this.lastFloorY = null;
    this.reset(opts.method || 'floor');
  }

  reset(method = this.method) {
    this.method = method === 'wall' ? 'wall' : 'floor';
    this.state = this.method === 'wall' ? 'wallLeft' : 'floorLeft';
    this.points = { left: null, right: null, floor: null };
    this.pending = false;
    this.flash = null;
    this.lastWallPlane = null;
    this.onTarget = false;
    this.targetNail = null;
    this.floorSkipped = false;
    this.resetCount = (this.resetCount || 0) + 1;
  }

  isSetState() {
    return SET_STATES.includes(this.state);
  }

  // Actions come from overlay buttons or a screen tap.
  // 'set' | 'tap' | 'start' | 'redo' | 'skipFloor' | 'useWall' | 'useFloor'
  act(action) {
    switch (action) {
      case 'set':
      case 'tap':
        if (this.isSetState()) this.pending = true;
        break;
      case 'start':
        if (this.state === 'check') this.state = 'guide';
        break;
      case 'redo':
        this.reset(this.method);
        break;
      case 'skipFloor':
        if (this.state === 'wallFloor') {
          this.points.floor = null;
          this.floorSkipped = true;
          this.state = 'check';
        }
        break;
      case 'useWall':
        this.reset('wall');
        break;
      case 'useFloor':
        this.reset('floor');
        break;
      default:
        break;
    }
  }

  wantsFloor() {
    return this.state === 'floorLeft' || this.state === 'floorRight' || this.state === 'wallFloor';
  }

  wantsWall() {
    return this.state === 'wallLeft' || this.state === 'wallRight';
  }

  // Pick the point under the centre dot for the current step.
  findCandidate(data) {
    const viewer = data.viewer;
    const hits = data.hits || [];
    const near = (p) => !viewer || len(sub(p, viewer.origin)) < MAX_HIT_M;
    if (this.wantsFloor()) {
      const h = hits.find((x) => x.up[1] > 0.85 && near(x.pos));
      if (h) {
        this.lastFloorY = h.pos[1];
        return { pos: h.pos, up: h.up, kind: 'floor', ref: h.ref };
      }
      // No ARCore hit: extend the floor height we already know to the centre ray.
      if (this.lastFloorY !== null && viewer) {
        const r = rayToHorizontalPlane(viewer.origin, viewer.dir, this.lastFloorY);
        if (r && r.t < 6) return { pos: r.point, up: [0, 1, 0], kind: 'estimated', ref: null };
      }
      return null;
    }
    if (this.wantsWall()) {
      const h = hits.find((x) => Math.abs(x.up[1]) < 0.3 && near(x.pos));
      if (h) {
        this.lastWallPlane = { point: h.pos, normal: h.up };
        return { pos: h.pos, up: h.up, kind: 'wall', ref: h.ref };
      }
      if (this.lastWallPlane && viewer) {
        const r = rayToPlane(viewer.origin, viewer.dir, this.lastWallPlane.point, this.lastWallPlane.normal);
        if (r && r.t < 6) return { pos: r.point, up: this.lastWallPlane.normal, kind: 'estimated', ref: null };
      }
      return null;
    }
    return null;
  }

  currentFrame() {
    const { left, right, floor } = this.points;
    if (!left || !right) return null;
    let floorY;
    if (this.method === 'wall') floorY = floor ? floor[1] : 0; // 0 = floor of local-floor space
    return buildWallFrame({ left, right, wallWidthCm: this.wallWidthCm, floorY });
  }

  // data: {
  //   time: ms,
  //   viewer: { origin: [x,y,z], dir: [x,y,z], emulated: bool } or null,
  //   hits: [{ pos, up, ref }],            hit-test results, nearest first
  //   anchors: { left, right, floor },     live anchor positions when tracked (optional)
  //   anchorState: { left: 'tracked'|'lost'|'none', ... } (optional)
  // }
  update(data) {
    const time = data.time || 0;
    const result = { capture: null, buzz: false };

    // Anchors keep the points glued to the real world as ARCore refines its map.
    if (data.anchors) {
      for (const key of ['left', 'right', 'floor']) {
        if (data.anchors[key] && this.points[key]) this.points[key] = data.anchors[key];
      }
    }

    const candidate = this.isSetState() ? this.findCandidate(data) : null;

    if (this.pending) {
      this.pending = false;
      if (candidate) {
        const key = this.state === 'floorLeft' || this.state === 'wallLeft' ? 'left' : this.state === 'wallFloor' ? 'floor' : 'right';
        this.points[key] = candidate.pos;
        result.capture = { key, pos: candidate.pos, ref: candidate.ref, kind: candidate.kind };
        if (this.state === 'floorLeft') this.state = 'floorRight';
        else if (this.state === 'floorRight') this.state = 'check';
        else if (this.state === 'wallLeft') this.state = 'wallRight';
        else if (this.state === 'wallRight') this.state = 'wallFloor';
        else if (this.state === 'wallFloor') this.state = 'check';
      } else {
        this.flash = { text: this.wantsWall() ? 'No wall point under the dot yet.' : 'No floor point under the dot yet.', until: time + FLASH_MS };
      }
    }

    const frame = this.currentFrame();
    let aim = null;
    let nearest = null;
    let swapped = false;
    if (frame && data.viewer) swapped = !viewerInFront(frame, data.viewer.origin);

    if (this.state === 'guide' && frame && data.viewer) {
      aim = rayToWall(frame, data.viewer.origin, data.viewer.dir);
      if (aim) nearest = nearestNail(this.nails, aim.u, aim.v);
      if (nearest) {
        const same = this.targetNail === nearest.nail.n;
        const was = same && this.onTarget;
        const now = was ? nearest.dist <= OFF_TARGET_CM : nearest.dist <= ON_TARGET_CM;
        result.buzz = now && !was;
        this.onTarget = now;
        this.targetNail = nearest.nail.n;
      } else {
        this.onTarget = false;
      }
    }

    result.state = this.state;
    result.method = this.method;
    result.candidate = candidate;
    result.points = { ...this.points };
    result.frame = frame;
    result.swapped = swapped;
    result.aim = aim;
    result.nearest = nearest;
    result.onTarget = this.onTarget;
    result.showLayout = !!frame && (this.state === 'check' || this.state === 'guide');
    result.ui = this.buildUi(data, candidate, frame, swapped, aim, nearest, time);
    return result;
  }

  buildUi(data, candidate, frame, swapped, aim, nearest, time) {
    const u = this.unit;
    const fmt = (cm) => formatLength(cm, u);
    const ui = { title: '', body: '', primary: null, secondary: null, link: null, readout: null, tone: 'info', status: '' };

    if (!data.viewer) {
      ui.status = 'Starting. Move the phone slowly so it can see the room.';
      ui.statusTone = 'warn';
      ui.statusLabel = 'Starting';
    } else if (data.viewer.emulated) {
      ui.status = 'Tracking lost. Move slowly and point at something with texture.';
      ui.statusTone = 'warn';
      ui.statusLabel = 'Tracking lost';
    } else if (data.anchorState && Object.values(data.anchorState).includes('lost')) {
      ui.status = 'A calibration point is not tracked right now. Hold steady.';
      ui.statusTone = 'warn';
      ui.statusLabel = 'Point not tracked';
    } else {
      ui.status = 'Tracking OK';
      ui.statusTone = 'good';
      ui.statusLabel = 'Tracking OK';
    }

    const lookFloor = 'Looking for the floor. Sweep the phone slowly over the floor near the wall.';
    const lookWall = 'Looking for the wall. Move slowly. Plain walls are hard. Aim near an edge, a switch or some texture.';

    switch (this.state) {
      case 'floorLeft':
        ui.title = 'Step 1 of 2: left point';
        ui.body = `Point the center dot at the floor right at the base of the wall, at the ${this.leftRef}. Tap Set left.`;
        ui.primary = { label: 'Set left', action: 'set', enabled: !!candidate };
        ui.link = { label: 'Wall base hidden? Use wall points', action: 'useWall' };
        if (!candidate) ui.hint = lookFloor;
        else if (candidate.kind === 'estimated') ui.hint = 'Floor extended to the dot from what the phone has mapped.';
        break;
      case 'floorRight':
        ui.title = 'Step 2 of 2: right point';
        ui.body = `Now the same at the ${this.rightRef}: the floor right at the base of the wall. Tap Set right.`;
        ui.primary = { label: 'Set right', action: 'set', enabled: !!candidate };
        if (!candidate) ui.hint = lookFloor;
        else if (candidate.kind === 'estimated') ui.hint = 'Floor extended to the dot from what the phone has mapped.';
        break;
      case 'wallLeft':
        ui.title = 'Wall method, step 1 of 3';
        ui.body = `Point the center dot at the wall surface right at the ${this.leftRef}, at any height. Tap Set left.`;
        ui.primary = { label: 'Set left', action: 'set', enabled: !!candidate };
        ui.link = { label: 'Use the floor line instead', action: 'useFloor' };
        if (!candidate) ui.hint = lookWall;
        break;
      case 'wallRight':
        ui.title = 'Wall method, step 2 of 3';
        ui.body = `Now the wall surface right at the ${this.rightRef}. Tap Set right.`;
        ui.primary = { label: 'Set right', action: 'set', enabled: !!candidate };
        if (!candidate) ui.hint = lookWall;
        break;
      case 'wallFloor':
        ui.title = 'Wall method, step 3 of 3';
        ui.body = 'Point at the floor anywhere near the wall and tap Set floor. Or tap Skip to use the phone\'s own floor guess, which is less exact.';
        ui.primary = { label: 'Set floor', action: 'set', enabled: !!candidate };
        ui.secondary = { label: 'Skip', action: 'skipFloor' };
        if (!candidate) ui.hint = lookFloor;
        break;
      case 'check': {
        if (!frame) {
          ui.title = 'Points too close';
          ui.body = 'The two points are almost on top of each other. Set them again at the two reference points.';
          ui.primary = { label: 'Redo', action: 'redo', enabled: true };
          ui.tone = 'warn';
          break;
        }
        if (swapped) {
          ui.title = 'Left and right look swapped';
          ui.body = 'Stand facing the wall. Set the left point first, then the right one.';
          ui.primary = { label: 'Redo', action: 'redo', enabled: true };
          ui.tone = 'warn';
          break;
        }
        const pct = frame.diffPct;
        const pctText = `${Math.abs(pct).toFixed(1)}%`;
        ui.title = 'Check the calibration';
        const measured = `AR measured ${fmt(frame.measuredCm)}, you entered ${fmt(this.wallWidthCm)}.`;
        if (Math.abs(pct) > WARN_PCT) {
          ui.tone = 'warn';
          ui.body = `${measured} That is ${pctText} off, more than 3%. Redo the two points, or check your tape measurement.`;
          ui.primary = { label: 'Use anyway', action: 'start', enabled: true };
          ui.secondary = { label: 'Redo', action: 'redo' };
        } else {
          ui.tone = 'good';
          ui.body = `${measured} That is ${pctText} off. Positions are stretched to fit both points. Check the outlines against the real corners.`;
          ui.primary = { label: 'Start marking', action: 'start', enabled: true };
          ui.secondary = { label: 'Redo', action: 'redo' };
        }
        if (this.method === 'wall' && this.floorSkipped) ui.body += ' Floor height is the phone\'s guess.';
        break;
      }
      case 'guide': {
        ui.title = 'Mark the nails';
        ui.body = 'Line up the pencil tip with the dot, phone held square to the wall. If the dots drift, step back so the phone sees more of the room, then move in to mark.';
        if (!this.nails.length) {
          ui.readout = { big: 'No nails', small: 'This layout has no paintings.', tone: 'info' };
        } else if (!aim) {
          ui.readout = { big: 'Point at the wall', small: '', tone: 'info' };
        } else if (nearest) {
          const n = nearest.nail;
          const dist = aim.t * 100;
          ui.readout = {
            big: this.onTarget ? `Nail ${n.n}: mark it` : `Nail ${n.n}`,
            small: this.onTarget ? `${n.label}, ${fmt(n.x)} from left, ${fmt(n.y)} high` : offsetText(nearest.dx, nearest.dy, u),
            extra: `Phone is ${formatLength(dist, u)} from the wall`,
            tone: this.onTarget ? 'good' : 'info',
          };
        }
        if (frame) ui.calib = `Calibration ${Math.abs(frame.diffPct).toFixed(1)}% off`;
        break;
      }
      default:
        break;
    }
    if (this.flash && time <= this.flash.until) ui.flash = this.flash.text;
    return ui;
  }
}
