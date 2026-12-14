// Wall coordinate frame math. Pure functions on plain [x, y, z] arrays (metres, WebXR
// local-floor space, +Y up along gravity). No three.js and no WebXR here, so Node can test it.
//
// The frame:
//   origin = the LEFT reference point, dropped to the floor height
//   x axis = horizontal unit vector from the left point toward the right point
//   y axis = straight up (0, 1, 0)
//   z axis = x cross y, the wall normal, pointing out of the wall toward the room
//            (for a viewer facing the wall with "left" on their left)
//
// Wall coordinates (u, v) are in real centimetres, as typed by the user:
//   u = distance from the left reference point along the wall
//   v = height above the floor
//
// Proportional x: the AR distance between the two points rarely equals the tape measure.
// We map u so that u = 0 lands on the left point and u = wallWidth lands on the right point
// (both ends pinned). scale = AR metres per real metre along the wall. Heights are not
// scaled: v is real metric height above the floor.

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => {
  const l = len(a);
  return l > 0 ? mul(a, 1 / l) : [0, 0, 0];
};
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export const MIN_SPAN_M = 0.2; // refuse frames shorter than 20 cm, they amplify every error

// left, right: [x, y, z] points in metres. floorY: optional floor height (metres);
// default is the average height of the two points (the floor method taps the floor itself).
// Returns null if the two points are too close together horizontally.
export function buildWallFrame({ left, right, wallWidthCm, floorY }) {
  const fy = floorY === undefined || floorY === null ? (left[1] + right[1]) / 2 : floorY;
  const dx = right[0] - left[0];
  const dz = right[2] - left[2];
  const measuredM = Math.hypot(dx, dz);
  if (!(measuredM >= MIN_SPAN_M) || !(wallWidthCm > 0)) return null;
  const xAxis = [dx / measuredM, 0, dz / measuredM];
  const yAxis = [0, 1, 0];
  const zAxis = cross(xAxis, yAxis); // = [-x.z, 0, x.x]
  const scale = measuredM / (wallWidthCm / 100);
  return {
    origin: [left[0], fy, left[2]],
    xAxis,
    yAxis,
    zAxis,
    floorY: fy,
    measuredCm: measuredM * 100,
    wallWidthCm,
    scale,
    diffPct: ((measuredM * 100 - wallWidthCm) / wallWidthCm) * 100,
  };
}

// Wall coordinates (cm) to a world point (m). wCm is distance out from the wall (toward the room).
export function wallToWorld(f, uCm, vCm, wCm = 0) {
  return add(add(add(f.origin, mul(f.xAxis, (uCm / 100) * f.scale)), mul(f.yAxis, vCm / 100)), mul(f.zAxis, wCm / 100));
}

// World point (m) to wall coordinates (cm). w > 0 means in front of the wall (room side).
export function worldToWall(f, p) {
  const d = sub(p, f.origin);
  return { u: (dot(d, f.xAxis) / f.scale) * 100, v: d[1] * 100, w: dot(d, f.zAxis) * 100 };
}

// Intersect a ray with the wall plane (pure math, not ARCore). Returns null when the ray is
// parallel to the wall or points away from it.
export function rayToWall(f, origin, dir) {
  const denom = dot(dir, f.zAxis);
  if (Math.abs(denom) < 1e-6) return null;
  const t = dot(sub(f.origin, origin), f.zAxis) / denom;
  if (!(t > 0)) return null;
  const point = add(origin, mul(dir, t));
  const w = worldToWall(f, point);
  return { point, t, u: w.u, v: w.v };
}

// Intersect a ray with a horizontal plane y = planeY. Used to extend the floor past what ARCore
// has mapped (the floor right at the base of a wall is often not detected yet).
export function rayToHorizontalPlane(origin, dir, planeY) {
  if (Math.abs(dir[1]) < 1e-6) return null;
  const t = (planeY - origin[1]) / dir[1];
  if (!(t > 0)) return null;
  return { point: add(origin, mul(dir, t)), t };
}

// Intersect a ray with any plane given by a point and a normal.
export function rayToPlane(origin, dir, planePoint, planeNormal) {
  const denom = dot(dir, planeNormal);
  if (Math.abs(denom) < 1e-6) return null;
  const t = dot(sub(planePoint, origin), planeNormal) / denom;
  if (!(t > 0)) return null;
  return { point: add(origin, mul(dir, t)), t };
}

// True when the viewer stands on the room side of the wall. False usually means the left and
// right points were set the wrong way round (the layout would come out mirrored).
export function viewerInFront(f, viewerPos) {
  return dot(sub(viewerPos, f.origin), f.zAxis) > 0;
}

// Column-major 4x4 matrix (for three.js Matrix4.fromArray) that maps wall-group local
// coordinates in METRES (u/100, v/100, w/100) to world space, including the x scale.
export function frameMatrix(f) {
  const xs = mul(f.xAxis, f.scale);
  return [
    xs[0], xs[1], xs[2], 0,
    f.yAxis[0], f.yAxis[1], f.yAxis[2], 0,
    f.zAxis[0], f.zAxis[1], f.zAxis[2], 0,
    f.origin[0], f.origin[1], f.origin[2], 1,
  ];
}

export function applyMatrix(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

// Ray through the exact centre of the screen, from an XRView.
// viewMatrix: the view's transform.matrix (camera to world, column-major, 16 numbers).
// proj: the view's projectionMatrix (column-major). Phone cameras can have an off-centre
// principal point; NDC (0, 0) maps to view direction (P[8]/P[0], P[9]/P[5], -1).
export function centerRay(viewMatrix, proj) {
  let d = [0, 0, -1];
  if (proj && proj[0] && proj[5]) d = norm([proj[8] / proj[0], proj[9] / proj[5], -1]);
  const m = viewMatrix;
  const dir = norm([
    m[0] * d[0] + m[4] * d[1] + m[8] * d[2],
    m[1] * d[0] + m[5] * d[1] + m[9] * d[2],
    m[2] * d[0] + m[6] * d[1] + m[10] * d[2],
  ]);
  return { origin: [m[12], m[13], m[14]], dir, viewDir: d };
}

// Position and Y axis (surface normal for hit results) from a column-major pose matrix.
export function poseFromMatrix(m) {
  return { pos: [m[12], m[13], m[14]], up: norm([m[4], m[5], m[6]]) };
}

// Nearest nail to a point on the wall (cm). dx, dy = how far to move the aim point to
// reach the nail (dx > 0: move right, dy > 0: move up).
export function nearestNail(nails, u, v) {
  let best = null;
  for (const nl of nails) {
    const dx = nl.x - u;
    const dy = nl.y - v;
    const dist = Math.hypot(dx, dy);
    if (!best || dist < best.dist) best = { nail: nl, dx, dy, dist };
  }
  return best;
}
