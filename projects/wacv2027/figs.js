/*
 * Interactive versions of the paper's four result figures, drawn as SVG.
 * Data: assets/figures.json, exported from the paper's own figure scripts
 * (fig1_tradeoff_scatter.py, make_severity_figure.py,
 * fig7_severity_resolved_v2.py, fig6b_rotation_sweep_pose270.py).
 * If anything fails the static PNGs stay in place.
 */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var INK = "#363636", MUTED = "#5f6368", GRID = "#ececec", AXIS = "#b0b0b0";
  var FONT = "'Noto Sans', sans-serif";
  var GAP = 18;
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var DOMAIN_LABEL = { modelnet40: "ModelNet40", shapenet: "ShapeNet", abo: "ABO", scanobjectnn: "ScanObjectNN", s3dis: "S3DIS" };
  // Paper-wide family convention (Okabe-Ito).
  var FAMILY = {
    standard: { label: "Standard", color: "#0072B2", marker: "circle" },
    ri: { label: "RI family", color: "#009E73", marker: "square" },
    eq: { label: "Equivariant (VN)", color: "#E69F00", marker: "triangle" }
  };
  var FAMILY_ORDER = ["standard", "ri", "eq"];

  /* ------------------------------------------------------------ helpers */

  function svgEl(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function htmlEl(tag, cls, parent, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function text(parent, x, y, s, attrs) {
    var t = svgEl("text", attrs || {}, parent);
    t.setAttribute("x", x); t.setAttribute("y", y);
    t.textContent = s;
    return t;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  var measure = document.createElement("canvas").getContext("2d");
  function textWidth(s, size, weight) {
    measure.font = (weight || 400) + " " + size + "px " + FONT;
    return measure.measureText(s).width;
  }

  function num(v, d) {
    if (Math.abs(v) < 0.5 * Math.pow(10, -d)) v = 0;
    return (v < 0 ? "−" : "") + Math.abs(v).toFixed(d);
  }
  function pct(v) { return (100 * v).toFixed(1) + "%"; }

  function niceStep(span, n) {
    var raw = span / Math.max(1, n), p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  }
  function ticks(lo, hi, n) {
    var s = niceStep(hi - lo, n), out = [];
    for (var v = Math.ceil(lo / s - 1e-9) * s; v <= hi + 1e-9 * Math.abs(s); v += s) out.push(+v.toFixed(10));
    var e = Math.floor(Math.log10(s) + 1e-9), dec = Math.max(0, -e);
    if (Math.abs(s / Math.pow(10, e) - 2.5) < 1e-9) dec += 1;
    return { values: out, dec: dec };
  }
  function linear(d0, d1, r0, r1) {
    return function (v) { return r0 + (v - d0) / (d1 - d0) * (r1 - r0); };
  }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function triPoints(x, y, r) {
    return [[x, y - r * 1.15], [x + r * 1.05, y + r * 0.8], [x - r * 1.05, y + r * 0.8]]
      .map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ");
  }
  function markerEl(parent, shape, x, y, r, color) {
    var e;
    if (shape === "square") e = svgEl("rect", { x: x - r * 0.85, y: y - r * 0.85, width: r * 1.7, height: r * 1.7 }, parent);
    else if (shape === "triangle") e = svgEl("polygon", { points: triPoints(x, y, r) }, parent);
    else e = svgEl("circle", { cx: x, cy: y, r: r }, parent);
    e.setAttribute("fill", color);
    e.setAttribute("stroke", "#fff");
    e.setAttribute("stroke-width", 1.2);
    return e;
  }
  function markerSVG(shape, x, y, r, c) {
    var common = ' fill="' + c + '" stroke="#fff" stroke-width="1"/>';
    if (shape === "square") return '<rect x="' + (x - r * 0.85) + '" y="' + (y - r * 0.85) + '" width="' + r * 1.7 + '" height="' + r * 1.7 + '"' + common;
    if (shape === "triangle") return '<polygon points="' + triPoints(x, y, r) + '"' + common;
    return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '"' + common;
  }
  /* Legend and tooltip swatch: a line sample and/or a marker. */
  function swatch(it) {
    var w = it.line === false ? 12 : 26;
    var s = '<svg class="sw" width="' + w + '" height="12" viewBox="0 0 ' + w + ' 12" aria-hidden="true">';
    if (it.line !== false) {
      s += '<line x1="1" y1="6" x2="' + (w - 1) + '" y2="6" stroke="' + it.color + '" stroke-width="' + (it.width || 2) +
        '" stroke-linecap="round"' + (it.dash ? ' stroke-dasharray="' + it.dash + '"' : "") + "/>";
    }
    if (it.marker) s += markerSVG(it.marker, w / 2, 6, 4.2, it.color);
    return s + "</svg>";
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  /* ------------------------------------------------------ shared pieces */

  function Tip(wrap) {
    this.wrap = wrap;
    this.el = htmlEl("div", "chart-tip", wrap);
    this.el.hidden = true;
  }
  /* (x, y) is the anchor in wrap coordinates; the tip goes above it if it fits. */
  Tip.prototype.show = function (html, x, y) {
    var el = this.el;
    el.innerHTML = html;
    el.hidden = false;
    var W = this.wrap.clientWidth, w = el.offsetWidth, h = el.offsetHeight;
    var left = x + 14;
    if (left + w > W - 2) left = x - 14 - w;
    if (left < 2) left = Math.max(2, Math.min(W - w - 2, x - w / 2));
    var top = y - h - 12;
    if (top < 2) top = y + 16;
    el.style.left = Math.round(left) + "px";
    el.style.top = Math.round(top) + "px";
  };
  Tip.prototype.hide = function () { this.el.hidden = true; };

  function offsetIn(wrap, node) {
    var a = wrap.getBoundingClientRect(), b = node.getBoundingClientRect();
    return [b.left - a.left, b.top - a.top];
  }

  /* Legend buttons: click shows or hides an entry, hover (or keyboard focus) picks it out. */
  function legend(parent, items, owner) {
    var box = htmlEl("div", "chart-legend", parent);
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Legend. Select an entry to show or hide it.");
    items.forEach(function (it) {
      var b = htmlEl("button", null, box);
      b.type = "button";
      b.setAttribute("aria-pressed", "true");
      b.innerHTML = swatch(it) + "<span>" + esc(it.label) + "</span>";
      b.addEventListener("click", function () {
        var st = owner.state, hide = !st.hidden[it.key];
        var shown = items.filter(function (x) { return !st.hidden[x.key]; }).length;
        if (hide && shown <= 1) return;  // keep at least one entry visible
        st.hidden[it.key] = hide;
        b.setAttribute("aria-pressed", String(!hide));
        owner.render();
      });
      function on() { owner.state.hl = it.key; owner.render(); }
      function off() { if (owner.state.hl === it.key) { owner.state.hl = null; owner.render(); } }
      b.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") on(); });
      b.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") off(); });
      b.addEventListener("focus", function () { if (b.matches(":focus-visible")) on(); });
      b.addEventListener("blur", off);
    });
    return box;
  }

  /* Small pill group, as on the rest of the page. */
  function pills(parent, label, options, value, onPick) {
    var row = htmlEl("div", "chart-pills", parent);
    if (label) htmlEl("span", "chart-pills-label", row, label);
    var group = htmlEl("div", "picker small", row);
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label || "View");
    var buttons = options.map(function (o) {
      var b = htmlEl("button", null, group, o.label);
      b.type = "button";
      b.setAttribute("aria-pressed", String(o.value === value));
      b.addEventListener("click", function () {
        buttons.forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        onPick(o.value);
      });
      return b;
    });
    return row;
  }

  var live = [];  // charts with a pinned (tapped) tooltip, cleared by a tap elsewhere
  document.addEventListener("pointerdown", function (e) {
    live.forEach(function (c) { if (!c.wrap.contains(e.target)) c.clearHover(); });
  });

  function mount(figure, cls) {
    var wrap = htmlEl("div", "chart " + cls);
    var img = figure.querySelector("img");
    figure.insertBefore(wrap, img);
    wrap.setAttribute("role", "group");
    if (img && img.alt) wrap.setAttribute("aria-label", img.alt);
    return wrap;
  }
  function watch(chart) {
    var lastW = 0;
    var ro = new ResizeObserver(function () {
      var w = chart.wrap.clientWidth;
      if (w && w !== lastW) { lastW = w; chart.render(); }
    });
    ro.observe(chart.wrap);
    live.push(chart);
  }

  /* ------------------------------------------------- multi-panel lines */
  /*
   * spec.panels: [{ title, aria, x: { values, log, pad, ticks, tickLabel, name },
   *                 y: { min, max, label, fmt }, series: [...] }]
   * series: { key, group, color, width, dash, marker, values, domain }
   *   group ties a series to a legend entry. A series with a domain is a thin
   *   per-domain line that the domain picker can bring out.
   * spec.cols: allowed column counts, widest first. spec.minPanel: px.
   * spec.tip(panelIndex, index, state): tooltip HTML.
   */
  function LineFigure(figure, spec) {
    this.spec = spec;
    this.state = { hidden: {}, hl: null, domain: null, idx: null, panel: null };
    var wrap = this.wrap = mount(figure, spec.cls || "");
    var top = htmlEl("div", "chart-controls", wrap);
    if (spec.controls) spec.controls(this, top);
    legend(top, spec.legend, this);
    this.panelsEl = htmlEl("div", "chart-panels", wrap);
    this.boxes = spec.panels.map(function () { return htmlEl("div", "chart-panel", this.panelsEl); }, this);
    if (spec.hint) htmlEl("p", "chart-hint", wrap, spec.hint);
    this.tip = new Tip(wrap);
    watch(this);
  }

  LineFigure.prototype.render = function () {
    var W = this.wrap.clientWidth, spec = this.spec;
    if (!W) return;
    var cols = spec.cols.filter(function (c) { return (W - (c - 1) * GAP) / c >= spec.minPanel; })[0] || 1;
    this.panelsEl.style.gridTemplateColumns = "repeat(" + cols + ", minmax(0, 1fr))";
    var pw = Math.floor((W - (cols - 1) * GAP) / cols);
    this.geo = spec.panels.map(function (p, i) { return this.drawPanel(p, i, pw, i % cols === 0); }, this);
    this.drawHover();
  };

  LineFigure.prototype.drawPanel = function (p, pi, pw, firstCol) {
    var self = this, st = this.state, spec = this.spec, box = this.boxes[pi];
    clear(box);
    var H = Math.round(Math.min(spec.maxH || 380, Math.max(spec.minH || 200, pw * spec.aspect)));
    var svg = svgEl("svg", { width: pw, height: H, viewBox: "0 0 " + pw + " " + H, role: "img", "aria-label": p.aria }, box);
    var m = { l: p.y.label ? 52 : 40, r: 10, t: p.title ? 26 : 10, b: 40 };
    var X0 = m.l, X1 = pw - m.r, Y0 = H - m.b, Y1 = m.t;

    // x scale, optionally log, padded in scale space
    var xs = p.x.values, f = p.x.log ? Math.log : function (v) { return v; };
    var a = f(p.x.min != null ? p.x.min : xs[0]), b = f(p.x.max != null ? p.x.max : xs[xs.length - 1]);
    var pad = (b - a) * (p.x.pad || 0);
    var fx = linear(a - pad, b + pad, X0, X1);
    var sx = function (v) { return fx(f(v)); };

    // y scale: fixed range or from the visible series
    var lo = p.y.min, hi = p.y.max;
    if (hi == null) {
      hi = 0;
      p.series.forEach(function (s) { if (!st.hidden[s.group]) s.values.forEach(function (v) { hi = Math.max(hi, v); }); });
      hi = hi * 1.06 || 1;
    }
    if (lo == null) lo = 0;
    var yt = ticks(lo, hi, Math.max(3, Math.round((Y0 - Y1) / 42)));
    if (p.y.max == null && yt.values.length > 1) {  // end the axis on a tick
      var step = yt.values[1] - yt.values[0], last = yt.values[yt.values.length - 1];
      if (last < hi - 1e-9) { last = +(last + step).toFixed(10); yt.values.push(last); }
      hi = last;
    }
    var sy = linear(lo, hi, Y0, Y1);

    var g = svgEl("g", { "font-family": FONT, "font-size": 11, fill: MUTED }, svg);
    yt.values.forEach(function (v) {
      if (v < lo - 1e-9 || v > hi + 1e-9) return;
      var y = sy(v);
      svgEl("line", { x1: X0, x2: X1, y1: y, y2: y, stroke: GRID }, g);
      text(g, X0 - 6, y + 3.5, (p.y.fmt || function (u) { return u.toFixed(yt.dec); })(v), { "text-anchor": "end" });
    });
    svgEl("line", { x1: X0, x2: X1, y1: Y0, y2: Y0, stroke: AXIS }, g);
    var lastRight = -Infinity;
    p.x.ticks.forEach(function (v) {
      var x = sx(v), s = p.x.tickLabel ? p.x.tickLabel(v) : String(v), w = textWidth(s, 11);
      svgEl("line", { x1: x, x2: x, y1: Y0, y2: Y0 + 4, stroke: AXIS }, g);
      if (x - w / 2 < lastRight + 5) return;  // skip labels that would collide
      text(g, x, Y0 + 16, s, { "text-anchor": "middle" });
      lastRight = x + w / 2;
    });
    if (p.x.name) text(g, (X0 + X1) / 2, H - 6, p.x.name, { "text-anchor": "middle" });
    if (p.y.label) {
      var yl = text(g, 0, 0, p.y.label, { "text-anchor": "middle", transform: "translate(12 " + ((Y0 + Y1) / 2) + ") rotate(-90)" });
      if (!firstCol && spec.yLabelFirstOnly) yl.setAttribute("opacity", 0);
    }
    if (p.title) text(g, X0, 15, p.title, { fill: INK, "font-size": 12.5, "font-weight": 600 });

    // series: per-domain lines first, then the main lines on top
    var hl = st.hl && !st.hidden[st.hl] ? st.hl : null;
    var lines = svgEl("g", { fill: "none", "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    var ordered = p.series.filter(function (s) { return s.domain; }).concat(p.series.filter(function (s) { return !s.domain; }));
    ordered.forEach(function (s) {
      if (st.hidden[s.group]) return;
      var op = 1, w = s.width || 1.6;
      if (s.domain) {
        var on = st.domain === s.domain;
        op = on ? 0.9 : st.domain ? 0.1 : 0.3;
        w = on ? 1.8 : 1;
      }
      if (hl && s.group !== hl) op *= 0.15;
      if (hl && s.group === hl && !s.domain) w += 0.8;
      var d = s.values.map(function (v, k) { return (k ? "L" : "M") + sx(xs[k]).toFixed(1) + " " + sy(v).toFixed(1); }).join("");
      svgEl("path", { d: d, stroke: s.color, "stroke-width": w, "stroke-opacity": op, "stroke-dasharray": s.dash || null }, lines);
      if (s.marker && !s.domain) {
        var mg = svgEl("g", { opacity: op }, lines);
        xs.forEach(function (xv, k) { markerEl(mg, s.marker, sx(xv), sy(s.values[k]), 3.6, s.color); });
      }
    });

    var hover = svgEl("g", { "pointer-events": "none" }, svg);
    var hit = svgEl("rect", { x: X0, y: Y1, width: X1 - X0, height: Y0 - Y1, fill: "transparent", class: "hit", tabindex: 0,
      "aria-label": p.aria + ". Use the arrow keys to read the values." }, svg);
    function at(e) {
      var r = svg.getBoundingClientRect(), px = e.clientX - r.left, best = 0;
      xs.forEach(function (xv, k) { if (Math.abs(sx(xv) - px) < Math.abs(sx(xs[best]) - px)) best = k; });
      self.setHover(best, pi);
    }
    hit.addEventListener("pointermove", at);
    hit.addEventListener("pointerdown", at);
    hit.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") self.clearHover(); });
    hit.addEventListener("focus", function () { if (st.idx == null) self.setHover(0, pi); });
    hit.addEventListener("blur", function () { self.clearHover(); });
    hit.addEventListener("keydown", function (e) {
      var k = st.idx == null ? 0 : st.idx;
      if (e.key === "ArrowRight") k = Math.min(xs.length - 1, k + 1);
      else if (e.key === "ArrowLeft") k = Math.max(0, k - 1);
      else if (e.key === "Escape") { self.clearHover(); return; }
      else return;
      e.preventDefault();
      self.setHover(k, pi);
    });
    return { svg: svg, sx: sx, sy: sy, Y0: Y0, Y1: Y1, hover: hover };
  };

  LineFigure.prototype.setHover = function (k, pi) {
    this.state.idx = k; this.state.panel = pi;
    this.drawHover();
  };
  LineFigure.prototype.clearHover = function () {
    if (this.state.idx == null) return;
    this.state.idx = null;
    this.drawHover();
  };

  LineFigure.prototype.drawHover = function () {
    var st = this.state, spec = this.spec, self = this;
    if (!this.geo) return;
    var anchor = null;
    this.geo.forEach(function (G, pi) {
      clear(G.hover);
      if (st.idx == null) return;
      var p = spec.panels[pi], X = G.sx(p.x.values[st.idx]), top = G.Y0;
      svgEl("line", { x1: X, x2: X, y1: G.Y1, y2: G.Y0, stroke: "#8a8a8a", "stroke-dasharray": "3 3" }, G.hover);
      p.series.forEach(function (s) {
        if (st.hidden[s.group] || (s.domain && s.domain !== st.domain)) return;
        var y = G.sy(s.values[st.idx]);
        svgEl("circle", { cx: X, cy: y, r: s.domain ? 3.2 : 4.4, fill: s.color, stroke: "#fff", "stroke-width": 1.5 }, G.hover);
        top = Math.min(top, y);
      });
      if (pi === st.panel) {
        var o = offsetIn(self.wrap, G.svg);
        anchor = [o[0] + X, o[1] + top];
      }
    });
    if (anchor) this.tip.show(spec.tip(st.panel, st.idx, st), anchor[0], anchor[1]);
    else this.tip.hide();
  };

  function tipTable(head, rows) {
    var h = "<table><thead><tr>" + head.map(function (c, i) { return "<th" + (i ? "" : ' class="l"') + ">" + c + "</th>"; }).join("") + "</tr></thead><tbody>";
    rows.forEach(function (r) {
      h += "<tr" + (r.cls ? ' class="' + r.cls + '"' : "") + ">" + r.cells.map(function (c, i) { return "<td" + (i ? "" : ' class="l"') + ">" + c + "</td>"; }).join("") + "</tr>";
    });
    return h + "</tbody></table>";
  }

  /* ------------------------------------------------ Fig. 1: trade-off */

  function Scatter(figure, data) {
    this.archs = data.archs;
    this.domains = data.domains;
    this.state = { view: -1, hidden: {}, hl: null, point: null };
    var wrap = this.wrap = mount(figure, "chart-scatter");
    var top = htmlEl("div", "chart-controls", wrap), self = this;
    var opts = [{ value: -1, label: "Mean of 5 domains" }].concat(this.domains.map(function (d, i) { return { value: i, label: DOMAIN_LABEL[d] }; }));
    pills(top, null, opts, -1, function (v) { self.setView(v); });
    legend(top, FAMILY_ORDER.map(function (k) {
      return { key: k, label: FAMILY[k].label, color: FAMILY[k].color, marker: FAMILY[k].marker, line: false };
    }), this);
    this.box = htmlEl("div", "chart-panels", wrap);
    htmlEl("p", "chart-hint", wrap, "Hover or tap a backbone to see its value in each domain. The mean view is the paper's figure, and each domain view shows the values behind the means.");
    this.tip = new Tip(wrap);
    this.cur = this.target(-1);
    watch(this);
  }

  Scatter.prototype.target = function (view) {
    var pos = {}, xs = [], ys = [];
    this.archs.forEach(function (a) {
      var x = view < 0 ? a.pose.reduce(function (s, v) { return s + v; }, 0) / 5 : a.pose[view];
      var y = view < 0 ? a.noise.reduce(function (s, v) { return s + v; }, 0) / 5 : a.noise[view];
      pos[a.key] = [x, y]; xs.push(x); ys.push(y);
    });
    var dom;
    if (view < 0) dom = [-0.008, 0.12, 0.25, 0.78];  // the paper figure's limits
    else {
      var x0 = Math.min(0, Math.min.apply(null, xs)), x1 = Math.max.apply(null, xs), sxp = x1 - x0 || 0.01;
      var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), syp = y1 - y0 || 0.1;
      dom = [x0 - 0.07 * sxp, x1 + 0.16 * sxp, y0 - 0.14 * syp, y1 + 0.1 * syp];
    }
    return { pos: pos, dom: dom };
  };

  Scatter.prototype.setView = function (v) {
    var self = this, from = this.cur, to = this.target(v);
    this.state.view = v;
    this.state.point = null;
    this.tip.hide();
    if (REDUCED) { this.cur = to; this.render(); return; }
    var t0 = performance.now(), dur = 550;
    cancelAnimationFrame(this.anim);
    function step(now) {
      var t = Math.min(1, (now - t0) / dur), e = ease(t), pos = {};
      Object.keys(to.pos).forEach(function (k) {
        pos[k] = [from.pos[k][0] + (to.pos[k][0] - from.pos[k][0]) * e, from.pos[k][1] + (to.pos[k][1] - from.pos[k][1]) * e];
      });
      self.cur = { pos: pos, dom: from.dom.map(function (d, i) { return d + (to.dom[i] - d) * e; }) };
      self.render(t < 1);
      if (t < 1) self.anim = requestAnimationFrame(step);
    }
    this.anim = requestAnimationFrame(step);
  };

  Scatter.prototype.render = function (moving) {
    var self = this, st = this.state, W = this.wrap.clientWidth;
    if (!W) return;
    clear(this.box);
    var H = Math.round(Math.max(280, Math.min(W * 0.8, 520)));
    var svg = this.svg = svgEl("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": this.wrap.getAttribute("aria-label") }, this.box);
    var m = { l: 54, r: 12, t: 10, b: 44 }, X0 = m.l, X1 = W - m.r, Y0 = H - m.b, Y1 = m.t;
    var D = this.cur.dom, sx = linear(D[0], D[1], X0, X1), sy = linear(D[2], D[3], Y0, Y1);
    this.sx = sx; this.sy = sy; this.frame = [X0, X1, Y0, Y1];

    var g = svgEl("g", { "font-family": FONT, "font-size": 11, fill: MUTED }, svg);
    var xt = ticks(D[0], D[1], Math.max(3, Math.round((X1 - X0) / 75)));
    var yt = ticks(D[2], D[3], Math.max(3, Math.round((Y0 - Y1) / 48)));
    xt.values.forEach(function (v) {
      if (v < D[0] || v > D[1]) return;
      var x = sx(v);
      svgEl("line", { x1: x, x2: x, y1: Y1, y2: Y0, stroke: GRID }, g);
      text(g, x, Y0 + 16, num(v, xt.dec), { "text-anchor": "middle" });
    });
    yt.values.forEach(function (v) {
      if (v < D[2] || v > D[3]) return;
      var y = sy(v);
      svgEl("line", { x1: X0, x2: X1, y1: y, y2: y, stroke: GRID }, g);
      text(g, X0 - 6, y + 3.5, num(v, yt.dec), { "text-anchor": "end" });
    });
    svgEl("line", { x1: X0, x2: X1, y1: Y0, y2: Y0, stroke: AXIS }, g);
    svgEl("line", { x1: X0, x2: X0, y1: Y1, y2: Y0, stroke: AXIS }, g);
    var where = st.view < 0 ? "mean across 5 domains" : DOMAIN_LABEL[this.domains[st.view]];
    text(g, (X0 + X1) / 2, H - 6, "Pose drift (yaw, tilt, roll), " + where, { "text-anchor": "middle" });
    text(g, 0, 0, "Noise drift, " + where, { "text-anchor": "middle", transform: "translate(13 " + ((Y0 + Y1) / 2) + ") rotate(-90)" });

    var hl = st.hl && !st.hidden[st.hl] ? st.hl : null;
    var fs = W < 420 ? 10 : 11;  // label size, a touch smaller on phones
    var pts = svgEl("g", {}, svg), labels = svgEl("g", { "font-family": FONT, "font-size": fs, fill: "#52514e" }, svg);
    this.hover = svgEl("g", { "pointer-events": "none" }, svg);
    var hits = svgEl("g", {}, svg);
    this.els = {};
    var items = [];
    this.archs.forEach(function (a) {
      if (st.hidden[a.family]) return;
      var F = FAMILY[a.family], P = self.cur.pos[a.key], x = sx(P[0]), y = sy(P[1]);
      var op = hl && hl !== a.family ? 0.2 : 1;
      var mk = markerEl(pts, F.marker, x, y, 6, F.color);
      mk.setAttribute("opacity", op);
      self.els[a.key] = { marker: mk, x: x, y: y, op: op };
      items.push({ a: a, x: x, y: y, w: textWidth(a.short, fs), h: Math.ceil(fs * 1.37), op: op });
      var h = svgEl("circle", { cx: x, cy: y, r: 13, fill: "transparent", class: "hit", tabindex: 0,
        "aria-label": a.name + ", " + F.label + ": pose drift " + num(P[0], 3) + ", noise drift " + num(P[1], 3) }, hits);
      h.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") self.setPoint(a.key); });
      h.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") self.setPoint(null); });
      h.addEventListener("pointerdown", function (e) { if (e.pointerType !== "mouse") self.setPoint(a.key); });
      h.addEventListener("focus", function () { self.setPoint(a.key); });
      h.addEventListener("blur", function () { self.setPoint(null); });
    });
    svg.addEventListener("pointerdown", function (e) { if (!e.target.classList.contains("hit")) self.setPoint(null); });

    if (!moving) {
      placeLabels(items, [X0 + 2, X1, Y1, Y0 - 2]).forEach(function (L) {
        var t = text(labels, L.x, L.y + fs * 1.07, L.it.a.short, {});  // Noto Sans ascent
        t.setAttribute("opacity", L.it.op);
        self.els[L.it.a.key].label = t;
      });
    }
    this.drawHover();
  };

  /* Greedy label placement: for each point try eight spots round it and
     keep the one that overlaps the least with other labels, points and edges. */
  function placeLabels(items, B) {
    // Try a few placement orders and keep the cheapest layout.
    var orders = [
      function (p, q) { return p.y - q.y; }, function (p, q) { return q.x - p.x; },
      function (p, q) { return p.x - q.x; }, function (p, q) { return q.y - p.y; }
    ];
    var best = null;
    orders.forEach(function (cmp) {
      var r = placeOnce(items, B, cmp);
      if (!best || r.cost < best.cost) best = r;
    });
    return best.out;
  }
  function placeOnce(items, B, cmp) {
    var placed = [], out = [], total = 0;
    var spots = [[1, 0], [1, -1], [1, 1], [-1, 0], [-1, -1], [-1, 1], [0, -1], [0, 1]];
    function rectDist(px, py, b) {
      var dx = Math.max(b.x - px, 0, px - (b.x + b.w)), dy = Math.max(b.y - py, 0, py - (b.y + b.h));
      return Math.hypot(dx, dy);
    }
    function overlap(a, b) {
      var w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      return w > 0 && h > 0 ? w * h : 0;
    }
    items.slice().sort(cmp).forEach(function (it) {
      var best = null, bestCost = Infinity;
      spots.forEach(function (s, si) {
        var gap = 8;
        var bx = s[0] > 0 ? it.x + gap : s[0] < 0 ? it.x - gap - it.w : it.x - it.w / 2;
        var by = s[1] > 0 ? it.y + 3 : s[1] < 0 ? it.y - 3 - it.h : it.y - it.h / 2;
        if (s[0] === 0) by = s[1] > 0 ? it.y + gap : it.y - gap - it.h;
        var box = { x: bx, y: by, w: it.w, h: it.h }, cost = si * 0.5;
        cost += 50 * (Math.max(0, B[0] - bx) + Math.max(0, bx + it.w - B[1]) + Math.max(0, B[2] - by) + Math.max(0, by + it.h - B[3]));
        placed.forEach(function (b) { cost += 4 * overlap(box, b); });
        items.forEach(function (p) { cost += 6 * overlap(box, { x: p.x - 6, y: p.y - 6, w: 12, h: 12 }); });
        // A label must sit nearer its own point than any other point.
        var own = rectDist(it.x, it.y, box);
        items.forEach(function (p) { if (p !== it && rectDist(p.x, p.y, box) < own + 2) cost += 150; });
        if (cost < bestCost) { bestCost = cost; best = box; }
      });
      placed.push(best);
      total += bestCost;
      out.push({ it: it, x: best.x, y: best.y });
    });
    return { out: out, cost: total };
  }

  Scatter.prototype.setPoint = function (key) {
    if (this.state.point === key) return;
    this.state.point = key;
    this.drawHover();
  };
  Scatter.prototype.clearHover = function () { this.setPoint(null); };

  Scatter.prototype.drawHover = function () {
    var st = this.state, self = this;
    if (!this.hover) return;
    clear(this.hover);
    var key = st.point && this.els[st.point] ? st.point : null;
    Object.keys(this.els).forEach(function (k) {
      var E = self.els[k], op = key ? (k === key ? 1 : Math.min(E.op, 0.3)) : E.op;
      E.marker.setAttribute("opacity", op);
      if (E.label) E.label.setAttribute("opacity", op);
    });
    if (!key) { this.tip.hide(); return; }
    var a = this.archs.filter(function (x) { return x.key === key; })[0], F = FAMILY[a.family];
    var E = this.els[key], P = this.cur.pos[key], fr = this.frame, G = this.hover;
    svgEl("line", { x1: E.x, x2: E.x, y1: E.y, y2: fr[2], stroke: F.color, "stroke-dasharray": "3 3", "stroke-opacity": 0.8 }, G);
    svgEl("line", { x1: fr[0], x2: E.x, y1: E.y, y2: E.y, stroke: F.color, "stroke-dasharray": "3 3", "stroke-opacity": 0.8 }, G);
    markerEl(G, F.marker, E.x, E.y, 8, F.color);
    function badge(x, y, s, anchor) {
      var w = textWidth(s, 10.5, 600) + 10, bx = anchor === "middle" ? x - w / 2 : x - w;
      svgEl("rect", { x: bx, y: y - 8.5, width: w, height: 17, rx: 4, fill: F.color }, G);
      text(G, bx + w / 2, y + 3.8, s, { fill: "#fff", "font-family": FONT, "font-size": 10.5, "font-weight": 600, "text-anchor": "middle" });
    }
    badge(E.x, fr[2] + 9, num(P[0], 3), "middle");
    badge(fr[0] - 2, E.y, num(P[1], 3), "end");

    var rows = this.domains.map(function (d, i) {
      return { cls: st.view === i ? "cur" : "", cells: [DOMAIN_LABEL[d], num(a.pose[i], 3), num(a.noise[i], 3)] };
    });
    var mp = a.pose.reduce(function (s, v) { return s + v; }, 0) / 5, mn = a.noise.reduce(function (s, v) { return s + v; }, 0) / 5;
    rows.push({ cls: "sum" + (st.view < 0 ? " cur" : ""), cells: ["Mean", num(mp, 3), num(mn, 3)] });
    var html = '<div class="tip-title">' + swatch({ color: F.color, marker: F.marker, line: false }) + " " + esc(a.name) +
      ' <span class="muted">' + F.label + "</span></div>" + tipTable(["Drift D", "Pose", "Noise"], rows);
    var o = offsetIn(this.wrap, this.svg);
    this.tip.show(html, o[0] + E.x, o[1] + E.y);
  };

  /* ------------------------------------------- Fig. 2: severity scaling */

  function severityFigure(figure, data) {
    var S = data.severity, doms = data.domains;
    var cfg = {
      pose: { title: "Pose", name: "Rotation angle (deg)", log: false, tick: function (v) { return v + "°"; }, at: function (v) { return v + "°"; } },
      noise: { title: "Noise", name: "Noise σ", log: true, tick: function (v) { return String(v).replace(/^0\./, "."); }, at: function (v) { return "σ = " + v; } },
      occlusion: { title: "Occlusion", name: "Camera distance multiplier", log: false, tick: function (v) { return v.toFixed(1); }, at: function (v) { return "camera at " + v.toFixed(1) + " × diagonal"; } }
    };
    var perts = ["pose", "noise", "occlusion"];
    var panels = perts.map(function (pt) {
      var c = cfg[pt], lv = S[pt].levels, series = [];
      FAMILY_ORDER.forEach(function (fk) {
        var fam = S[pt].families[fk], F = FAMILY[fk];
        doms.forEach(function (d) { series.push({ group: fk, color: F.color, values: fam.domains[d], domain: d }); });
        series.push({ group: fk, color: F.color, width: 2.2, marker: F.marker, values: fam.mean });
      });
      return {
        title: c.title, aria: c.title + " severity curves by family",
        x: { values: lv, log: c.log, pad: 0.05, ticks: lv, tickLabel: c.tick, name: c.name },
        y: { label: "1 − similarity to clean" }, series: series
      };
    });
    var chart = new LineFigure(figure, {
      cls: "chart-severity", panels: panels, cols: [3, 1], minPanel: 210, aspect: 0.74, minH: 220, yLabelFirstOnly: true,
      legend: FAMILY_ORDER.map(function (k) { return { key: k, label: FAMILY[k].label, color: FAMILY[k].color, marker: FAMILY[k].marker, width: 2.2 }; }),
      controls: function (owner, top) {
        pills(top, "Domain lines", [{ value: null, label: "All" }].concat(doms.map(function (d) { return { value: d, label: DOMAIN_LABEL[d] }; })), null,
          function (v) { owner.state.domain = v; owner.render(); });
      },
      hint: "Hover or tap a panel to read every family at that severity level. Pick a domain to bring out its curves.",
      tip: function (pi, k, st) {
        var pt = perts[pi], head = ["Family", "Mean of 5"];
        if (st.domain) head.push(DOMAIN_LABEL[st.domain]);
        var rows = FAMILY_ORDER.filter(function (fk) { return !st.hidden[fk]; }).map(function (fk) {
          var fam = S[pt].families[fk], F = FAMILY[fk];
          var cells = [swatch({ color: F.color, marker: F.marker, line: false }) + " " + F.label, num(fam.mean[k], 3)];
          if (st.domain) cells.push(num(fam.domains[st.domain][k], 3));
          return { cells: cells };
        });
        return '<div class="tip-title">' + cfg[pt].title + ", " + cfg[pt].at(S[pt].levels[k]) +
          ' <span class="muted">level ' + (k + 1) + " of 5</span></div>" + tipTable(head, rows);
      }
    });
    return chart;
  }

  /* ------------------------------------ Fig. 3: severity-resolved transfer */

  function transferFigure(figure, data) {
    var T = data.transfer, sev = T.severities;
    var SER = [
      { key: "lidar", label: "Lidar", color: "#2a78d6", marker: "circle" },
      { key: "occlusion", label: "Occlusion", color: "#eb6834", marker: "circle" }
    ];
    function panel(title, field, ylab, lo, hi) {
      return {
        title: title, aria: title + " by ModelNet40-C severity",
        x: { values: sev, pad: 0.08, ticks: sev, name: "ModelNet40-C severity" },
        y: { min: lo, max: hi, label: ylab },
        series: SER.map(function (s) { return { group: s.key, color: s.color, width: 2, marker: s.marker, values: T[field][s.key] }; })
      };
    }
    var panels = [
      panel("Gain", "delta", "Accuracy Δ (invariance − baseline)", 0.08, 0.17),
      panel("Headroom", "headroom", "Headroom (1 − baseline accuracy)", 0.52, 0.70)
    ];
    return new LineFigure(figure, {
      cls: "chart-transfer", panels: panels, cols: [2, 1], minPanel: 240, aspect: 0.78, minH: 210,
      legend: SER.map(function (s) { return { key: s.key, label: s.label, color: s.color, marker: s.marker }; }),
      hint: "Hover or tap to read both panels at one severity level.",
      tip: function (pi, k, st) {
        var rows = SER.filter(function (s) { return !st.hidden[s.key]; }).map(function (s) {
          return { cells: [swatch({ color: s.color, marker: s.marker, line: false }) + " " + s.label, num(T.delta[s.key][k], 3), num(T.headroom[s.key][k], 3)] };
        });
        return '<div class="tip-title">Severity ' + sev[k] + ' <span class="muted">mean over 10 architectures</span></div>' +
          tipTable(["Corruption", "Gain", "Headroom"], rows);
      }
    });
  }

  /* --------------------------------------------- Fig. 4: rotation sweep */

  function sweepFigure(figure, data) {
    var SW = data.sweep, angles = [];
    for (var a = 0; a <= 360; a += 10) angles.push(a);
    var STYLE = {  // as in fig6b_rotation_sweep_pose270.py
      riconvpp: { label: "RIConv++", color: "#1a1a1a", width: 2.4 },
      riconv: { label: "RIConv", color: "#5a5a5a", dash: "6 3" },
      risurconv: { label: "RISurConv", color: "#9a9a9a", dash: "7 3 1.5 3" },
      pointnetpp: { label: "PointNet++", color: "#eb6834" },
      dgcnn: { label: "DGCNN", color: "#1baf7a", dash: "6 3" },
      pointmlp: { label: "PointMLP", color: "#4a3aa7", dash: "7 3 1.5 3" },
      pointnet: { label: "PointNet", color: "#2a78d6" },
      pointtransformer: { label: "PointTransformer", color: "#e34948", dash: "1.5 3" }
    };
    var TITLE = { yaw: "Yaw", tilt: "Tilt", roll: "Roll", so3: "Free SO(3)" };
    var RI = { riconvpp: 1, riconv: 1, risurconv: 1 };
    function closed(v) { return v.concat([v[0]]); }  // 360 deg is the start again
    var panels = SW.axes.map(function (ax) {
      return {
        title: TITLE[ax], aria: "Accuracy over a full " + TITLE[ax] + " rotation",
        x: { values: angles, ticks: [0, 90, 180, 270, 360], tickLabel: function (v) { return v + "°"; }, name: "Rotation angle" },
        y: { min: 0.65, max: 1.02, label: "Accuracy", fmt: function (v) { return v.toFixed(2); } },
        series: SW.archs.map(function (k) {
          var s = STYLE[k];
          return { group: k, color: s.color, width: s.width || 1.6, dash: s.dash, values: closed(SW.curves[ax][k]) };
        })
      };
    });
    return new LineFigure(figure, {
      cls: "chart-sweep", panels: panels, cols: [2, 1], minPanel: 260, aspect: 0.72, minH: 210, yLabelFirstOnly: true,
      legend: SW.archs.map(function (k) { var s = STYLE[k]; return { key: k, label: s.label, color: s.color, dash: s.dash, width: s.width || 2 }; }),
      hint: "Hover or tap to compare all eight backbones at one angle. Hover a legend entry to pick out its curve, and select it to hide the curve.",
      tip: function (pi, k, st) {
        var ax = SW.axes[pi];
        var rows = SW.archs.filter(function (a) { return !st.hidden[a]; }).map(function (a) {
          var s = STYLE[a];
          var v = closed(SW.curves[ax][a])[k];
          return { v: v, cls: st.hl === a ? "cur" : "",
            cells: [swatch({ color: s.color, dash: s.dash, width: s.width || 2 }) + " " + s.label + (RI[a] ? ' <span class="muted">RI</span>' : ""), pct(v)] };
        }).sort(function (p, q) { return q.v - p.v; });
        return '<div class="tip-title">' + TITLE[ax] + ", " + angles[k] + '° <span class="muted">n = 300</span></div>' + tipTable(["Backbone", "Accuracy"], rows);
      }
    });
  }

  /* ---------------------------------------------------------------- boot */

  function boot(data) {
    var build = {
      tradeoff: function (f) { return new Scatter(f, data.tradeoff); },
      severity: function (f) { return severityFigure(f, data); },
      transfer: function (f) { return transferFigure(f, data); },
      sweep: function (f) { return sweepFigure(f, data); }
    };
    document.querySelectorAll("figure[data-fig]").forEach(function (f) {
      try {
        build[f.dataset.fig](f);
        f.classList.add("live");
      } catch (err) {
        if (window.console) console.error("figure " + f.dataset.fig + " failed", err);
        var c = f.querySelector(".chart");
        if (c) c.remove();
      }
    });
  }

  if (!window.ResizeObserver || !document.querySelector("figure[data-fig]")) return;
  fetch("assets/figures.json?v=1")
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(boot)
    .catch(function (err) { if (window.console) console.error("figure data failed to load", err); });
})();
