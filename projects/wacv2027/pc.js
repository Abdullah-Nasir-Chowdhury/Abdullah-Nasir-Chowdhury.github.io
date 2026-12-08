/*
 * Point cloud perturbations for the interactive figures, ported from
 * pcrobust v1.0 (src/pcrobust/corruptions): the same rotation matrices,
 * severity ladders, Gaussian jitter and Hidden Point Removal
 * (Katz, Tal & Basri 2007) that the benchmark evaluates with.
 *
 * Points are flat Float64Arrays [x0, y0, z0, x1, ...] in the clouds' own
 * data frame. Runs in the browser (window.PC) and in Node (module.exports).
 */
(function (root) {
  "use strict";

  var ANGLES = [20, 40, 60, 80, 120];            // degrees
  var SIGMAS = [0.005, 0.01, 0.02, 0.03, 0.05];  // unit-sphere clouds
  var LEVELS = [0.3, 0.6, 1.2, 2.5, 6.0];        // camera distance / bbox diagonal

  /* Row-major 3x3 rotation, as rotate_yaw / rotate_tilt / rotate_roll. */
  function rotation(axis, deg) {
    var t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    if (axis === "yaw") return [c, 0, s, 0, 1, 0, -s, 0, c];   // about Y
    if (axis === "tilt") return [1, 0, 0, 0, c, -s, 0, s, c];  // about X
    if (axis === "roll") return [c, -s, 0, s, c, 0, 0, 0, 1];  // about Z
    throw new Error("unknown axis " + axis);
  }

  /* pts @ R.T */
  function applyMatrix(pts, R) {
    var out = new Float64Array(pts.length);
    for (var i = 0; i < pts.length; i += 3) {
      var x = pts[i], y = pts[i + 1], z = pts[i + 2];
      out[i] = R[0] * x + R[1] * y + R[2] * z;
      out[i + 1] = R[3] * x + R[4] * y + R[5] * z;
      out[i + 2] = R[6] * x + R[7] * y + R[8] * z;
    }
    return out;
  }

  /* Small seeded generator (mulberry32) so a noise draw can be scaled by
   * the slider without being redrawn at every step. */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gaussians(count, seed) {
    var r = rng(seed), out = new Float64Array(count);
    for (var i = 0; i < count; i += 2) {
      var u = 0, v = 0;
      while (u === 0) u = r();
      v = r();
      var m = Math.sqrt(-2 * Math.log(u));
      out[i] = m * Math.cos(2 * Math.PI * v);
      if (i + 1 < count) out[i + 1] = m * Math.sin(2 * Math.PI * v);
    }
    return out;
  }

  /* add_noise: pts + N(0, 1) * sigma, per coordinate. */
  function addNoise(pts, unitNoise, sigma) {
    var out = new Float64Array(pts.length);
    for (var i = 0; i < pts.length; i++) out[i] = pts[i] + unitNoise[i] * sigma;
    return out;
  }

  /* random_direction: a normalised standard normal 3-vector. */
  function randomDirection(seed) {
    var g = gaussians(3, seed), n = Math.hypot(g[0], g[1], g[2]);
    return [g[0] / n, g[1] / n, g[2] / n];
  }

  /*
   * Which of the m points in P are vertices of their convex hull.
   * Incremental hull: O(m * faces), a few milliseconds for m = 1025.
   * Returns null if the set is degenerate (flat), so callers can keep all.
   */
  function hullVertexMask(P, m) {
    var scale = 0;
    for (var i = 0; i < 3 * m; i++) scale = Math.max(scale, Math.abs(P[i]));
    var eps = 1e-10 * (scale || 1);

    function px(i) { return P[3 * i]; }
    function py(i) { return P[3 * i + 1]; }
    function pz(i) { return P[3 * i + 2]; }
    function d2(i, j) {
      var dx = px(i) - px(j), dy = py(i) - py(j), dz = pz(i) - pz(j);
      return dx * dx + dy * dy + dz * dz;
    }

    // Initial tetrahedron from extreme points.
    var i0 = 0;
    for (i = 1; i < m; i++) if (px(i) < px(i0)) i0 = i;
    var i1 = i0, best = -1;
    for (i = 0; i < m; i++) { var dd = d2(i, i0); if (dd > best) { best = dd; i1 = i; } }
    var ux = px(i1) - px(i0), uy = py(i1) - py(i0), uz = pz(i1) - pz(i0);
    var i2 = i0; best = -1;
    for (i = 0; i < m; i++) {
      var wx = px(i) - px(i0), wy = py(i) - py(i0), wz = pz(i) - pz(i0);
      var cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
      var a = cx * cx + cy * cy + cz * cz;
      if (a > best) { best = a; i2 = i; }
    }
    var vx = px(i2) - px(i0), vy = py(i2) - py(i0), vz = pz(i2) - pz(i0);
    var nx0 = uy * vz - uz * vy, ny0 = uz * vx - ux * vz, nz0 = ux * vy - uy * vx;
    var nl = Math.hypot(nx0, ny0, nz0);
    if (nl < eps * eps) return null;
    var i3 = i0; best = -1;
    for (i = 0; i < m; i++) {
      var h = Math.abs(nx0 * (px(i) - px(i0)) + ny0 * (py(i) - py(i0)) + nz0 * (pz(i) - pz(i0))) / nl;
      if (h > best) { best = h; i3 = i; }
    }
    if (best < eps) return null;

    var ix = (px(i0) + px(i1) + px(i2) + px(i3)) / 4;
    var iy = (py(i0) + py(i1) + py(i2) + py(i3)) / 4;
    var iz = (pz(i0) + pz(i1) + pz(i2) + pz(i3)) / 4;

    // Faces: vertex triples plus unit outward normal and offset.
    var faces = [];
    function makeFace(a, b, c) {
      var ax = px(b) - px(a), ay = py(b) - py(a), az = pz(b) - pz(a);
      var bx = px(c) - px(a), by = py(c) - py(a), bz = pz(c) - pz(a);
      var nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      var l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      var off = nx * px(a) + ny * py(a) + nz * pz(a);
      if (nx * ix + ny * iy + nz * iz - off > 0) {  // interior must be behind
        return { a: a, b: c, c: b, nx: -nx, ny: -ny, nz: -nz, off: -off };
      }
      return { a: a, b: b, c: c, nx: nx, ny: ny, nz: nz, off: off };
    }
    faces.push(makeFace(i0, i1, i2), makeFace(i0, i1, i3), makeFace(i0, i2, i3), makeFace(i1, i2, i3));

    var N = m + 1;
    for (var p = 0; p < m; p++) {
      if (p === i0 || p === i1 || p === i2 || p === i3) continue;
      var X = px(p), Y = py(p), Z = pz(p);
      var keep = [], edges = new Map(), any = false;
      for (var f = 0; f < faces.length; f++) {
        var F = faces[f];
        if (F.nx * X + F.ny * Y + F.nz * Z - F.off > eps) {
          any = true;
          edges.set(F.a * N + F.b, [F.a, F.b]);
          edges.set(F.b * N + F.c, [F.b, F.c]);
          edges.set(F.c * N + F.a, [F.c, F.a]);
        } else {
          keep.push(F);
        }
      }
      if (!any) continue;  // inside the current hull
      edges.forEach(function (e, key) {
        if (!edges.has(e[1] * N + e[0])) keep.push(makeFace(e[0], e[1], p));  // horizon edge
      });
      faces = keep;
    }

    var mask = new Uint8Array(m);
    for (f = 0; f < faces.length; f++) {
      mask[faces[f].a] = 1; mask[faces[f].b] = 1; mask[faces[f].c] = 1;
    }
    return mask;
  }

  /*
   * occlude(pts, dist_mult, direction): Open3D hidden_point_removal with
   * the camera at direction * dist_mult * (bounding-box diagonal) and
   * radius = camera distance * 100. Returns a Uint8Array, 1 = kept.
   */
  function hprMask(pts, distMult, dir) {
    var n = pts.length / 3, i;
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (i = 0; i < n; i++) for (var k = 0; k < 3; k++) {
      var v = pts[3 * i + k];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
    var diameter = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    var all = new Uint8Array(n).fill(1);
    if (diameter === 0) return all;

    var camDist = diameter * distMult, R = camDist * 100;
    var cx = dir[0] * camDist, cy = dir[1] * camDist, cz = dir[2] * camDist;
    var Q = new Float64Array(3 * (n + 1));  // spherical flip, camera at the origin
    for (i = 0; i < n; i++) {
      var x = pts[3 * i] - cx, y = pts[3 * i + 1] - cy, z = pts[3 * i + 2] - cz;
      var d = Math.hypot(x, y, z) || 1e-12;
      var s = (2 * R - d) / d;
      Q[3 * i] = x * s; Q[3 * i + 1] = y * s; Q[3 * i + 2] = z * s;
    }
    var mask = hullVertexMask(Q, n + 1);
    if (!mask) return all;
    var out = mask.subarray(0, n), kept = 0;
    for (i = 0; i < n; i++) kept += out[i];
    return kept ? new Uint8Array(out) : all;
  }

  var PC = {
    ANGLES: ANGLES, SIGMAS: SIGMAS, LEVELS: LEVELS,
    rotation: rotation, applyMatrix: applyMatrix,
    gaussians: gaussians, addNoise: addNoise,
    randomDirection: randomDirection,
    hullVertexMask: hullVertexMask, hprMask: hprMask
  };
  if (typeof module !== "undefined" && module.exports) module.exports = PC;
  else root.PC = PC;
})(this);
