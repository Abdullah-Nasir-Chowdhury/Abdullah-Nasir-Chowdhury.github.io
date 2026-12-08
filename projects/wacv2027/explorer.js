/*
 * Interactive figures for "The benchmark" section: rotatable point clouds
 * drawn on <canvas>, with the perturbations from pc.js applied live.
 */
(function () {
  "use strict";
  var PC = window.PC;
  var NOISE_SEED = 20270101;
  var VIEW = { az: -0.6, el: 0.28 };

  /* Data frame -> display frame (display y is screen up). */
  function toDisplay(v, up) {
    if (up === "z") return [v[0], v[2], -v[1]];
    return [v[0], v[1], v[2]];
  }
  function fromDisplay(v, up) {
    if (up === "z") return [v[0], -v[2], v[1]];
    return [v[0], v[1], v[2]];
  }
  function cloudToDisplay(pts, up) {
    if (up !== "z") return pts;
    var out = new Float64Array(pts.length);
    for (var i = 0; i < pts.length; i += 3) {
      out[i] = pts[i]; out[i + 1] = pts[i + 2]; out[i + 2] = -pts[i + 1];
    }
    return out;
  }

  /* ---------------------------------------------------------------- viewer */

  function Viewer(canvas, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.zoom = opts.zoom || 1;
    this.az = this.az0 = VIEW.az;
    this.el = this.el0 = VIEW.el;
    this.pts = null;
    this.mask = null;
    this.showRemoved = true;
    this.axis = null;
    this.camera = null;
    this.pending = false;
    this.onView = null;

    var self = this, last = null, start = null, lastTap = -1e9;
    canvas.tabIndex = 0;
    canvas.addEventListener("pointerdown", function (e) {
      last = start = [e.clientX, e.clientY];
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add("dragging");
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!last) return;
      self.rotateView((e.clientX - last[0]) * 0.012, (e.clientY - last[1]) * 0.012);
      last = [e.clientX, e.clientY];
    });
    function end() { last = null; canvas.classList.remove("dragging"); }
    canvas.addEventListener("pointerup", function (e) {
      // Double tap resets the view on touch screens.
      if (e.pointerType === "touch" && start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 12) {
        if (e.timeStamp - lastTap < 350) { self.setView(self.az0, self.el0); lastTap = -1e9; }
        else lastTap = e.timeStamp;
      }
      end();
    });
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("dblclick", function () { self.setView(self.az0, self.el0); });
    canvas.addEventListener("keydown", function (e) {
      var k = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
      if (k) { e.preventDefault(); self.rotateView(k[0], k[1]); }
    });
    if (window.ResizeObserver) new ResizeObserver(function () { self.draw(); }).observe(canvas);
  }

  Viewer.prototype.rotateView = function (dAz, dEl) {
    this.setView(this.az + dAz, this.el + dEl);
  };
  Viewer.prototype.setView = function (az, el) {
    this.az = az;
    this.el = Math.max(-1.5, Math.min(1.5, el));
    this.draw();
  };
  Viewer.prototype.set = function (displayPts, extras) {
    extras = extras || {};
    this.pts = displayPts;
    this.mask = extras.mask || null;
    this.axis = extras.axis || null;
    this.camera = extras.camera || null;
    this.draw();
  };

  /* A display-frame vector in view coordinates: [right, up, toward viewer]. */
  Viewer.prototype.toView = function (v) {
    var ca = Math.cos(this.az), sa = Math.sin(this.az), ce = Math.cos(this.el), se = Math.sin(this.el);
    var x1 = ca * v[0] + sa * v[2], z1 = -sa * v[0] + ca * v[2];
    return [x1, ce * v[1] - se * z1, se * v[1] + ce * z1];
  };

  Viewer.prototype.draw = function () {
    if (this.pending) return;
    this.pending = true;
    var self = this;
    requestAnimationFrame(function () { self.pending = false; self.render(); });
  };

  Viewer.prototype.render = function () {
    var canvas = this.canvas, ctx = this.ctx;
    var size = canvas.clientWidth;
    if (!size || !this.pts) return;
    var dpr = window.devicePixelRatio || 1;
    var px = Math.round(size * dpr);
    if (canvas.width !== px || canvas.height !== px) { canvas.width = px; canvas.height = px; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, size, size);

    var ca = Math.cos(this.az), sa = Math.sin(this.az), ce = Math.cos(this.el), se = Math.sin(this.el);
    var D = 4.5, f = 0.42 * size * D * this.zoom, c0 = size / 2;
    function project(x, y, z) {
      var x1 = ca * x + sa * z, z1 = -sa * x + ca * z;
      var y2 = ce * y - se * z1, z2 = se * y + ce * z1;
      var s = f / (D - z2);
      return [c0 + x1 * s, c0 - y2 * s, z2, s];
    }

    var pts = this.pts, n = pts.length / 3, mask = this.mask;
    var sx = new Float64Array(n), sy = new Float64Array(n), sz = new Float64Array(n), ss = new Float64Array(n);
    var order = [];
    for (var i = 0; i < n; i++) {
      var p = project(pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]);
      sx[i] = p[0]; sy[i] = p[1]; sz[i] = p[2]; ss[i] = p[3];
      if (mask && !mask[i] && !this.showRemoved) continue;
      order.push(i);
    }
    order.sort(function (a, b) { return sz[a] - sz[b]; });  // far to near

    var r0 = Math.max(1.3, size * 0.0085) * D / f;
    for (var k = 0; k < order.length; k++) {
      var j = order[k];
      var t = Math.max(0, Math.min(1, (sz[j] + 1) / 2));
      var g = !mask ? 178 - 120 * t : mask[j] ? 125 - 75 * t : 230 - 12 * t;  // kept dark, removed light
      g = Math.round(g);
      ctx.fillStyle = "rgb(" + g + "," + g + "," + g + ")";
      ctx.beginPath();
      ctx.arc(sx[j], sy[j], r0 * ss[j], 0, 2 * Math.PI);
      ctx.fill();
    }

    ctx.font = "12px 'Noto Sans', sans-serif";
    if (this.axis) {
      var a = this.axis.dir, A = project(1.25 * a[0], 1.25 * a[1], 1.25 * a[2]), B = project(-1.25 * a[0], -1.25 * a[1], -1.25 * a[2]);
      ctx.strokeStyle = "rgba(47,134,214,0.85)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(B[0], B[1]); ctx.lineTo(A[0], A[1]); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#2f86d6";
      ctx.fillText(this.axis.label, A[0] + 5, A[1] - 5);
    }
    if (this.camera) this.drawCamera(size, c0, sx, sy, order);
  };

  /*
   * The camera marker sits in screen space just outside the cloud, in the
   * on-screen direction of the camera, with an arrow pointing at the cloud.
   * (The real camera is 0.3 to 6 diagonals away, so no fixed 3D position
   * would be to scale, and one would land on the cloud whenever the camera
   * is roughly in front of or behind it.)
   */
  Viewer.prototype.drawCamera = function (size, c0, sx, sy, order) {
    var ctx = this.ctx, v = this.toView(this.camera);
    var ux = v[0], uy = v[1], ul = Math.hypot(ux, uy);
    if (ul < 1e-6) { ux = 0; uy = 1; } else { ux /= ul; uy /= ul; }

    var ext = 0, i, n = sx.length;
    for (i = 0; i < n; i++) ext = Math.max(ext, (sx[i] - c0) * ux - (sy[i] - c0) * uy);
    var pad = 8, r = ext + 30;
    var mx = Math.max(pad, Math.min(size - pad, c0 + ux * r));
    var my = Math.max(pad, Math.min(size - pad, c0 - uy * r));
    var tx = c0 + ux * (ext + 7), ty = c0 - uy * (ext + 7);

    var dx = tx - mx, dy = ty - my, dl = Math.hypot(dx, dy) || 1;
    dx /= dl; dy /= dl;
    ctx.strokeStyle = "rgba(47,134,214,0.85)";
    ctx.fillStyle = "#2f86d6";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(mx + 7 * dx, my + 7 * dy); ctx.lineTo(tx - 4 * dx, ty - 4 * dy); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 6 * dx - 3.5 * dy, ty - 6 * dy + 3.5 * dx);
    ctx.lineTo(tx - 6 * dx + 3.5 * dy, ty - 6 * dy - 3.5 * dx);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(mx, my, 5, 0, 2 * Math.PI); ctx.fill();

    // Label: the first spot round the marker that stays on the canvas and
    // clear of the drawn points, trying the side away from the cloud first.
    var text = "camera", w = ctx.measureText(text).width, h = 12;
    var spots = {
      right: [mx + 9, my - h / 2], left: [mx - 9 - w, my - h / 2],
      above: [mx - w / 2, my - 9 - h], below: [mx - w / 2, my + 9]
    };
    var prefs = Math.abs(ux) >= Math.abs(uy)
      ? (ux > 0 ? ["right", "above", "below", "left"] : ["left", "above", "below", "right"])
      : (uy > 0 ? ["above", "right", "left", "below"] : ["below", "right", "left", "above"]);
    function onCanvas(s) { return s[0] >= 2 && s[1] >= 2 && s[0] + w <= size - 2 && s[1] + h <= size - 2; }
    function clear(s) {
      for (var k = 0; k < order.length; k++) {
        var x = sx[order[k]], y = sy[order[k]];
        if (x > s[0] - 4 && x < s[0] + w + 4 && y > s[1] - 4 && y < s[1] + h + 4) return false;
      }
      return true;
    }
    var spot = null, fallback = null;
    prefs.forEach(function (name) {
      var s = spots[name];
      if (!onCanvas(s)) return;
      if (!fallback) fallback = s;
      if (!spot && clear(s)) spot = s;
    });
    spot = spot || fallback || spots.right;
    ctx.textBaseline = "top";
    ctx.fillText(text, spot[0], spot[1]);
    ctx.textBaseline = "alphabetic";
  };

  /* --------------------------------------------------------------- helpers */

  function buildTicks(el) {
    var min = +el.dataset.min, max = +el.dataset.max;
    var at = el.dataset.at.split(","), labels = el.dataset.labels.split(",");
    at.forEach(function (v, i) {
      var s = document.createElement("span");
      s.textContent = labels[i];
      s.style.left = "calc(8px + (100% - 16px) * " + ((+v - min) / (max - min)) + ")";
      el.appendChild(s);
    });
  }

  function segmented(group, onPick) {
    var buttons = group.querySelectorAll("button");
    buttons.forEach(function (b) {
      b.addEventListener("click", function () {
        buttons.forEach(function (o) { o.setAttribute("aria-pressed", String(o === b)); });
        onPick(b.dataset.value);
      });
    });
  }

  /* ------------------------------------------------------------------ page */

  /* clouds.json indexes clouds.bin: int16 little-endian, times scale. */
  function decode(index, buffer) {
    var view = new DataView(buffer), per = 3 * index.points, clouds = {}, domains = {};
    index.domains.forEach(function (d) {
      domains[d.key] = d;
      d.classes.forEach(function (c) {
        var pts = new Float64Array(per), base = 2 * per * c.index;
        for (var i = 0; i < per; i++) pts[i] = view.getInt16(base + 2 * i, true) * index.scale;
        clouds[d.key + "|" + c.name] = {
          meta: { up: d.up, domain: d.label, label: c.label },
          index: c.index, pts: pts, noise: null, drawn: -1
        };
      });
    });
    return { clouds: clouds, domains: domains };
  }

  function start(data) {
    var clouds = data.clouds, domains = data.domains;

    document.querySelectorAll(".ticks").forEach(buildTicks);

    var state = {
      domain: "modelnet40", cls: "chair",
      key: "modelnet40|chair",
      axis: "yaw", angle: 0,
      noise: 0, noiseDraw: 0,
      occ: 0, occSeed: 0, occDir: null
    };
    var occCache = new Map();

    var classSelect = document.getElementById("class-select");
    function fillClasses() {
      classSelect.innerHTML = "";
      domains[state.domain].classes.forEach(function (c) {
        var o = document.createElement("option");
        o.value = c.name;
        o.textContent = c.label;
        classSelect.appendChild(o);
      });
      classSelect.value = state.cls;
    }
    function choose(domain, cls) {
      var names = domains[domain].classes.map(function (c) { return c.name; });
      state.domain = domain;
      state.cls = names.indexOf(cls) >= 0 ? cls : "chair";  // chair is in every domain
      state.key = domain + "|" + state.cls;
      state.occDir = null;
      var label = clouds[state.key].meta.label;
      document.querySelectorAll(".explorer canvas.pc").forEach(function (cv) {
        cv.setAttribute("aria-label", cv.dataset.describe.replace("{class}", label));
      });
    }

    var poseView = new Viewer(document.getElementById("pose-canvas"));
    var noiseView = new Viewer(document.getElementById("noise-canvas"));
    var occView = new Viewer(document.getElementById("occ-canvas"), { zoom: 0.86 });

    var AXES = { yaw: [0, 1, 0], tilt: [1, 0, 0], roll: [0, 0, 1] };

    function updatePose() {
      var c = clouds[state.key], up = c.meta.up;
      var pts = PC.applyMatrix(c.pts, PC.rotation(state.axis, state.angle));
      poseView.set(cloudToDisplay(pts, up), {
        axis: { dir: toDisplay(AXES[state.axis], up), label: state.axis + " axis (" + { yaw: "Y", tilt: "X", roll: "Z" }[state.axis] + ")" }
      });
      document.getElementById("pose-out").textContent = state.angle + "°";
    }

    function updateNoise() {
      var c = clouds[state.key];
      if (c.drawn !== state.noiseDraw) {  // one fixed draw, scaled by the slider
        c.noise = PC.gaussians(c.pts.length, NOISE_SEED + 97 * state.noiseDraw + c.index);
        c.drawn = state.noiseDraw;
      }
      var sigma = state.noise ? PC.SIGMAS[state.noise - 1] : 0;
      noiseView.set(cloudToDisplay(PC.addNoise(c.pts, c.noise, sigma), c.meta.up));
      document.getElementById("noise-out").textContent = sigma ? "σ = " + sigma : "none";
      document.getElementById("noise-redraw").disabled = !sigma;
    }

    function defaultOccDir(up) {
      // Camera 70 degrees round from the default view and a little above it.
      var a = VIEW.az + 1.2, e = VIEW.el + 0.35;
      var d = [-Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
      return fromDisplay(d, up);
    }

    function updateOcc() {
      var c = clouds[state.key], up = c.meta.up;
      var dir = state.occDir || defaultOccDir(up);
      var level = state.occ ? PC.LEVELS[state.occ - 1] : 0;
      var mask = null, out = "off";
      if (level) {
        var key = state.key + "|" + level + "|" + dir.join(",");
        mask = occCache.get(key);
        if (!mask) { mask = PC.hprMask(c.pts, level, dir); occCache.set(key, mask); }
        var kept = 0;
        for (var i = 0; i < mask.length; i++) kept += mask[i];
        out = level.toFixed(1) + " × diagonal, " + kept + " of " + mask.length + " points kept";
      }
      occView.showRemoved = document.getElementById("occ-show").checked;
      occView.set(cloudToDisplay(c.pts, up), { mask: mask, camera: level ? toDisplay(dir, up) : null });
      document.getElementById("occ-out").textContent = out;
      document.getElementById("occ-new").disabled = !level;
    }

    function updateAll() { updatePose(); updateNoise(); updateOcc(); }

    // Domain buttons (wider screens) and domain dropdown (phones) stay in step.
    var domainSelect = document.getElementById("domain-select");
    var domainButtons = document.querySelectorAll("#domain-picker button");
    function setDomain(v) {
      domainButtons.forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.value === v)); });
      domainSelect.value = v;
      choose(v, state.cls);
      fillClasses();
      updateAll();
    }
    domainButtons.forEach(function (b) {
      b.addEventListener("click", function () { setDomain(b.dataset.value); });
    });
    domainSelect.addEventListener("change", function () { setDomain(this.value); });
    classSelect.addEventListener("change", function () {
      choose(state.domain, this.value);
      updateAll();
    });
    segmented(document.getElementById("pose-axis"), function (v) { state.axis = v; updatePose(); });

    document.getElementById("pose-range").addEventListener("input", function () { state.angle = +this.value; updatePose(); });
    document.getElementById("noise-range").addEventListener("input", function () { state.noise = +this.value; updateNoise(); });
    document.getElementById("noise-redraw").addEventListener("click", function () { state.noiseDraw++; updateNoise(); });
    document.getElementById("occ-range").addEventListener("input", function () { state.occ = +this.value; updateOcc(); });
    document.getElementById("occ-show").addEventListener("change", updateOcc);
    document.getElementById("occ-new").addEventListener("click", function () {
      // Random as in the benchmark, but skipping directions within about
      // 37 degrees of the current line of sight, whose on-screen direction
      // would say little about where the camera is.
      var up = clouds[state.key].meta.up, dir, v;
      for (var tries = 0; tries < 100; tries++) {
        state.occSeed++;
        dir = PC.randomDirection(NOISE_SEED + 7919 * state.occSeed);
        v = occView.toView(toDisplay(dir, up));
        if (Math.hypot(v[0], v[1]) >= 0.6) break;
      }
      state.occDir = dir;
      updateOcc();
    });

    // Sliders keep their position across reloads in some browsers.
    state.angle = +document.getElementById("pose-range").value;
    state.noise = +document.getElementById("noise-range").value;
    state.occ = +document.getElementById("occ-range").value;
    domainSelect.value = state.domain;
    choose(state.domain, state.cls);
    fillClasses();
    updateAll();

    document.querySelectorAll("canvas[data-cloud]").forEach(function (cv) {
      var c = clouds[cv.dataset.cloud];
      new Viewer(cv).set(cloudToDisplay(c.pts, c.meta.up));
    });

    document.getElementById("benchmark").classList.add("ready");
  }

  function get(url, as) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + " " + r.status); return r[as](); });
  }

  Promise.all([get("assets/clouds.json?v=2", "json"), get("assets/clouds.bin?v=2", "arrayBuffer")])
    .then(function (r) { start(decode(r[0], r[1])); })
    .catch(function (err) {
      var msg = document.getElementById("explorer-error");
      if (msg) msg.hidden = false;
      if (window.console) console.error("point clouds failed to load", err);
    });
})();
