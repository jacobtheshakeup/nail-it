// Fake WebXR immersive-ar session for headless testing of ar.js (not shipped, not cached).
// Simulates a room: floor at y = 0 and a wall that runs from L to R, rotated around Y.
// Hit tests return the floor or the wall under the viewer ray, anchors are supported,
// and the test drives the camera with window.__mock.look(eye, target).
(() => {
  const deg = 20;
  const a = (deg * Math.PI) / 180;
  const rot = (p) => [p[0] * Math.cos(a) + p[2] * Math.sin(a), p[1], -p[0] * Math.sin(a) + p[2] * Math.cos(a)];
  const AR_WALL_M = 3.17; // what "ARCore" measures; the layout says 320 cm
  const L = rot([-1.5, 0, -2]);
  const R = rot([-1.5 + AR_WALL_M, 0, -2]);
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const add = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
  const mul = (p, s) => [p[0] * s, p[1] * s, p[2] * s];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const norm = (p) => { const l = Math.hypot(p[0], p[1], p[2]); return mul(p, 1 / l); };
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const xdir = norm(sub(R, L));
  const nrm = cross(xdir, [0, 1, 0]); // toward the room

  const state = {
    eye: [0, 1.5, 0], target: [0, 0, -2], vibrations: [], hitOpts: null, frames: 0, emulated: false, floorMapped: true,
  };

  function camMatrix() {
    const z = norm(sub(state.eye, state.target));
    const x = norm(cross([0, 1, 0], z));
    const y = cross(z, x);
    return new Float32Array([...x, 0, ...y, 0, ...z, 0, ...state.eye, 1]);
  }
  // perspective, slightly off-centre principal point like a real phone camera
  const aspect = 412 / 915;
  const f = 1 / Math.tan((60 * Math.PI) / 360);
  const near = 0.01;
  const far = 100;
  const proj = new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0.012, -0.008, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);

  const poseMatrix = (p, up) => {
    if (up[1] > 0.9) return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...p, 1]);
    const zz = cross(xdir, up);
    return new Float32Array([...xdir, 0, ...up, 0, ...zz, 0, ...p, 1]);
  };

  const tracked = new Set();
  function makeAnchor(p) {
    const anchor = { anchorSpace: { anchorPos: p.slice() }, delete() { tracked.delete(anchor); } };
    tracked.add(anchor);
    return anchor;
  }

  function hits() {
    const m = camMatrix();
    let d = [0, 0, -1];
    const off = state.hitOpts && state.hitOpts.offsetRay;
    if (off) d = [off.direction.x, off.direction.y, off.direction.z];
    const dir = norm([m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]]);
    const o = state.eye;
    const out = [];
    if (dir[1] < -1e-6 && state.floorMapped) {
      const t = -o[1] / dir[1];
      const p = add(o, mul(dir, t));
      if (dot(sub(p, L), nrm) >= -0.001) out.push({ t, p, up: [0, 1, 0] });
    }
    const den = dot(dir, nrm);
    if (Math.abs(den) > 1e-6) {
      const t = dot(sub(L, o), nrm) / den;
      const p = add(o, mul(dir, t));
      const u = dot(sub(p, L), xdir);
      if (t > 0 && u >= 0 && u <= AR_WALL_M && p[1] >= 0 && p[1] <= 2.6) out.push({ t, p, up: nrm });
    }
    out.sort((x, y) => x.t - y.t);
    return out.map((h) => ({
      getPose: () => ({ transform: { matrix: poseMatrix(h.p, h.up) } }),
      createAnchor: () => Promise.resolve(makeAnchor(h.p)),
    }));
  }

  function makeFrame(session) {
    const m = camMatrix();
    return {
      session,
      trackedAnchors: tracked,
      detectedPlanes: new Set([{ orientation: 'horizontal' }, { orientation: 'vertical' }]),
      getViewerPose: () => ({
        emulatedPosition: state.emulated,
        transform: { matrix: m },
        views: [{ eye: 'none', transform: { matrix: m, position: { x: m[12], y: m[13], z: m[14] } }, projectionMatrix: proj }],
      }),
      getHitTestResults: () => hits(),
      getPose: (space) => {
        if (space && space.anchorPos) {
          const p = space.anchorPos;
          return { transform: { position: { x: p[0], y: p[1], z: p[2] }, matrix: poseMatrix(p, [0, 1, 0]) } };
        }
        return null;
      },
      createAnchor: (rt) => Promise.resolve(makeAnchor([rt.position.x, rt.position.y, rt.position.z])),
    };
  }

  class MockSession extends EventTarget {
    constructor(init) {
      super();
      this.init = init;
      this.enabledFeatures = ['viewer', 'local', 'hit-test', 'local-floor', 'dom-overlay', 'anchors'];
      this.domOverlayState = { type: 'screen' };
      this.renderState = { baseLayer: null };
      this.inputSources = [];
      this.visibilityState = 'visible';
      this.environmentBlendMode = 'alpha-blend';
      this.ended = false;
    }
    updateRenderState(s) { Object.assign(this.renderState, s); }
    async requestReferenceSpace(type) { return { type }; }
    async requestHitTestSource(opts) { state.hitOpts = opts; return { cancel() {} }; }
    requestAnimationFrame(cb) {
      if (this.ended) return 0;
      return setTimeout(() => { state.frames += 1; cb(performance.now(), makeFrame(this)); }, 16);
    }
    cancelAnimationFrame(id) { clearTimeout(id); }
    async end() {
      if (this.ended) return;
      this.ended = true;
      this.dispatchEvent(new Event('end'));
    }
  }

  class MockLayer {
    constructor() {
      this.framebuffer = null;
      this.framebufferWidth = 824;
      this.framebufferHeight = 1830;
      this.ignoreDepthValues = true;
    }
    getViewport() { return { x: 0, y: 0, width: this.framebufferWidth, height: this.framebufferHeight }; }
  }

  const xr = {
    isSessionSupported: async (mode) => mode === 'immersive-ar',
    requestSession: async (mode, init) => {
      window.__mock.session = new MockSession(init);
      window.__mock.init = init;
      return window.__mock.session;
    },
    addEventListener() {},
  };
  Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });
  Object.defineProperty(window, 'XRWebGLBinding', { value: undefined, configurable: true, writable: true });
  window.XRWebGLLayer = MockLayer;
  if (typeof window.XRRay === 'undefined') {
    window.XRRay = class { constructor(o, d) { this.origin = o; this.direction = d; } };
  }
  if (typeof window.XRRigidTransform === 'undefined') {
    window.XRRigidTransform = class { constructor(p) { this.position = { x: p.x, y: p.y, z: p.z, w: 1 }; } };
  }
  const proto = (window.WebGL2RenderingContext || window.WebGLRenderingContext).prototype;
  proto.makeXRCompatible = function () { return Promise.resolve(); };
  navigator.vibrate = (p) => { state.vibrations.push(p); return true; };

  window.__mock = {
    state, L, R, xdir, nrm, AR_WALL_M,
    look(eye, target) { state.eye = eye; state.target = target; },
    // aim the camera at a point on the real wall given in layout cm (u from left, v height)
    wallPoint(u, v, wallCm) { return add(add(L, mul(xdir, (u / wallCm) * AR_WALL_M)), [0, v / 100, 0]); },
    // Point the exact screen centre (not the optical axis) at the target, like a user would.
    lookExact(eye, target) {
      const c = norm([proj[8] / proj[0], proj[9] / proj[5], -1]);
      const dist = Math.hypot(...sub(target, eye));
      let aim = target.slice();
      for (let i = 0; i < 8; i += 1) {
        this.look(eye, aim);
        const m = camMatrix();
        const dir = norm([m[0] * c[0] + m[4] * c[1] + m[8] * c[2], m[1] * c[0] + m[5] * c[1] + m[9] * c[2], m[2] * c[0] + m[6] * c[1] + m[10] * c[2]]);
        aim = add(aim, sub(target, add(eye, mul(dir, dist))));
      }
    },
    lookAtWall(u, v, wallCm, back = 0.8) {
      const t = this.wallPoint(u, v, wallCm);
      // stand back from the wall, a little to the left of and below the target
      const eye = add(add(t, mul(nrm, back)), add(mul(xdir, -0.15), [0, -0.1, 0]));
      this.lookExact(eye, t);
    },
    lookAtFloor(p) {
      const eye = add(add(p, mul(nrm, 1.2)), [0, 1.45, 0]);
      this.lookExact(eye, p);
    },
    // a nudge along the floor toward the room, so the base point is visible
    floorNear(p, cm) { return add(p, mul(nrm, cm / 100)); },
  };
})();
