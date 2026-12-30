/* Core logic with no screen code: checking map files, spacing boxes, routing arrows, plain text. */
const Core = (() => {
  const COLOURS = { black: '#1f1d24', teal: '#0b7f87', green: '#256f30', pink: '#bd1a5a', blue: '#1f56b5', purple: '#6b3fa8', red: '#b3261e', orange: '#a85400' };
  const AO = { none: '', ao1: 'AO1', for: 'AO2 for', against: 'AO2 against' };
  const SHAPES = ['text', 'title', 'outline', 'triangle'];
  const DIRS = ['forward', 'back', 'both', 'none'];
  const GAP = 16, LINK_GAP = 34, HALO = 5;

  const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const plain = s => String(s || '').replace(/\*\*|__/g, '');
  const oneLine = s => plain(s).replace(/\s*\n\s*/g, ' / ').trim();

  /* ---------- Checking an imported map ---------- */
  function parseJson(text) {
    let t = String(text).replace(/^\uFEFF/, '').trim();
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) t = fence[1];
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('There is no map in this text. It should start with { and end with }.');
    t = t.slice(a, b + 1);
    try { return JSON.parse(t); }
    catch (e) { throw new Error('The map is incomplete or has a typing mistake in it, so it can’t be read. Ask the AI to “check the JSON is valid and send the whole file again”.'); }
  }

  function checkMap(raw) {
    const errors = [];
    const str = v => (v == null ? '' : String(v)).trim();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: ['This isn’t a map file.'] };
    if (raw.format === 'mindmap-backup') return { errors: ['This is a full backup, not a single map. Use Restore instead.'] };
    if (raw.format !== 'mindmap') errors.push('The file doesn’t say "format": "mindmap".');
    if (raw.version > 1) errors.push('This map was made for a newer version of the website.');
    for (const k of ['title', 'subject', 'section', 'topic']) if (!str(raw[k])) errors.push(`The ${k} is missing.`);
    if (!Array.isArray(raw.boxes) || !raw.boxes.length) errors.push('There are no boxes.');
    const ids = new Set(), boxes = [], arrows = [];
    (Array.isArray(raw.boxes) ? raw.boxes : []).forEach((b, i) => {
      const id = str(b && b.id), name = `Box ${id || 'number ' + (i + 1)}`;
      if (!b || !id) { errors.push(`${name} has no id.`); return; }
      if (ids.has(id)) { errors.push(`Two boxes have the id ${id}.`); return; }
      ids.add(id);
      if (!str(b.text)) errors.push(`${name} has no text.`);
      if (typeof b.x !== 'number' || typeof b.y !== 'number' || !isFinite(b.x) || !isFinite(b.y)) errors.push(`${name} has no position (x and y must be numbers).`);
      const ao = b.ao == null ? 'none' : str(b.ao).toLowerCase();
      if (!(ao in AO)) errors.push(`${name} has an unknown AO type: ${ao}.`);
      const colour = str(b.colour || 'black').toLowerCase();
      if (!COLOURS[colour]) errors.push(`${name} has an unknown colour: ${colour}.`);
      const shape = str(b.shape || 'text').toLowerCase();
      if (!SHAPES.includes(shape)) errors.push(`${name} has an unknown shape: ${shape}.`);
      const box = { id, text: str(b.text), x: b.x, y: b.y, colour, ao, shape, detail: str(b.detail), detailSource: str(b.detailSource), added: b.added === true, source: str(b.source) };
      if (typeof b.w === 'number' && isFinite(b.w)) box.w = Math.max(60, Math.min(700, b.w));
      if (box.added && !box.source) errors.push(`${name} is marked as added but has no source.`);
      boxes.push(box);
    });
    const aids = new Set();
    (Array.isArray(raw.arrows) ? raw.arrows : []).forEach((a, i) => {
      if (!a) return;
      const from = str(a.from), to = str(a.to);
      for (const end of [from, to]) if (!ids.has(end)) errors.push(`Arrow ${i + 1} joins to a box that doesn’t exist: ${end || '(blank)'}.`);
      if (from && from === to) errors.push(`Arrow ${i + 1} starts and ends at the same box.`);
      const direction = str(a.direction || 'forward').toLowerCase();
      if (!DIRS.includes(direction)) errors.push(`Arrow ${i + 1} has an unknown direction: ${direction}.`);
      const colour = str(a.colour || 'black').toLowerCase();
      if (!COLOURS[colour]) errors.push(`Arrow ${i + 1} has an unknown colour: ${colour}.`);
      let id = str(a.id) || 'a' + (i + 1);
      while (aids.has(id)) id += 'x';
      aids.add(id);
      arrows.push({ id, from, to, label: str(a.label), direction, colour });
    });
    if (raw.arrows != null && !Array.isArray(raw.arrows)) errors.push('The arrows are not in a list.');
    const report = Array.isArray(raw.report) ? raw.report.map(str).filter(Boolean) : [];
    return { errors, map: { format: 'mindmap', version: 1, id: str(raw.id) || newId('map-'), title: str(raw.title), subject: str(raw.subject), section: str(raw.section), topic: str(raw.topic), boxes, arrows, report } };
  }

  /* ---------- Keeping boxes apart ----------
     items: {id, x, y, w, h} with x,y the centre and w,h the MEASURED size.
     pin: id of a box that must stay where it is. */
  function overlaps(items, gap = 0) {
    const bad = [];
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if ((a.w + b.w) / 2 + gap - Math.abs(a.x - b.x) > 0.5 && (a.h + b.h) / 2 + gap - Math.abs(a.y - b.y) > 0.5) bad.push([a.id, b.id]);
    }
    return bad;
  }
  function separate(items, arrows, pin) {
    const linked = new Set();
    for (const a of arrows) { linked.add(a.from + '|' + a.to); linked.add(a.to + '|' + a.from); }
    const n = items.length;
    const gaps = items.map((a, i) => items.map(b => linked.has(a.id + '|' + b.id) ? LINK_GAP : GAP));
    const pass = () => {
      let moved = false;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = items[i], b = items[j], g = gaps[i][j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const ox = (a.w + b.w) / 2 + g - Math.abs(dx), oy = (a.h + b.h) / 2 + g - Math.abs(dy);
        if (ox <= 0.05 || oy <= 0.05) continue;
        moved = true;
        const pa = a.id === pin ? 0 : b.id === pin ? 1 : 0.5, pb = 1 - pa;
        if (ox < oy) { const s = dx < 0 ? -1 : 1; a.x -= s * ox * pa; b.x += s * ox * pb; }
        else { const s = dy < 0 ? -1 : 1; a.y -= s * oy * pa; b.y += s * oy * pb; }
      }
      return moved;
    };
    for (let tries = 0; tries < 80; tries++) {
      for (let k = 0; k < 500; k++) if (!pass()) return items;
      // Very crowded: give everything a little more room and try again.
      const c = items.find(i => i.id === pin) || items[0];
      for (const it of items) { it.x = c.x + (it.x - c.x) * 1.05; it.y = c.y + (it.y - c.y) * 1.05; }
    }
    return items;
  }

  /* ---------- Arrow paths that go around boxes ---------- */
  const rectOf = (b, m) => ({ l: b.x - b.w / 2 - m, r: b.x + b.w / 2 + m, t: b.y - b.h / 2 - m, b: b.y + b.h / 2 + m });
  function clip(p, q, R) { // part of segment p-q inside R as [t0,t1], or null
    let t0 = 0, t1 = 1; const dx = q.x - p.x, dy = q.y - p.y;
    for (const [d, s] of [[-dx, p.x - R.l], [dx, R.r - p.x], [-dy, p.y - R.t], [dy, R.b - p.y]]) {
      if (Math.abs(d) < 1e-9) { if (s < 0) return null; continue; }
      const t = s / d;
      if (d < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
    return t1 - t0 > 1e-6 ? [t0, t1] : null;
  }
  const clampTo = (v, lo, hi) => lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v));
  const anchor = (b, p) => ({ x: clampTo(p.x, b.x - b.w / 2 + 12, b.x + b.w / 2 - 12), y: clampTo(p.y, b.y - b.h / 2 + 10, b.y + b.h / 2 - 10) });
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

  // Each arrow is one sweeping curve where possible: many curves are tried and the neatest clear one wins.
  // If no single curve fits, the line goes around the boxes and its corners are rounded as widely as there is room for.
  const bez = (p, c, d, q, n) => { const o = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, e = 3 * u * t * t, f = t * t * t; o.push({ x: a * p.x + b * c.x + e * d.x + f * q.x, y: a * p.y + b * c.y + e * d.y + f * q.y }); } return o; };
  function ports(b, m) { // places an arrow can touch a box, each with its outward direction
    const R = rectOf(b, m), o = [], nx = Math.max(1, Math.min(7, Math.round(b.w / 34))), ny = Math.max(1, Math.min(5, Math.round(b.h / 22)));
    for (let i = 0; i < nx; i++) { const x = R.l + (R.r - R.l) * (i + 1) / (nx + 1), off = Math.abs((i + 1) / (nx + 1) - 0.5); o.push({ x, y: R.t, nx: 0, ny: -1, off }, { x, y: R.b, nx: 0, ny: 1, off }); }
    for (let i = 0; i < ny; i++) { const y = R.t + (R.b - R.t) * (i + 1) / (ny + 1), off = Math.abs((i + 1) / (ny + 1) - 0.5); o.push({ x: R.l, y, nx: -1, ny: 0, off }, { x: R.r, y, nx: 1, ny: 0, off }); }
    return o;
  }
  const crosses = (a, b, c, d) => { const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };

  function routeAll(items, arrows, quick) {
    const by = new Map(items.map(i => [i.id, i])), out = new Map(), walls = items.map(i => ({ id: i.id, R: rectOf(i, HALO - 0.6) }));
    if (quick) { // while a box is being dragged
      for (const a of arrows) { const A = by.get(a.from), B = by.get(a.to); if (!A || !B) continue; const s = anchor(A, B), e = anchor(B, s); out.set(a.id, trim([anchor(A, e), e], rectOf(A, 2), rectOf(B, 4))); }
      return out;
    }
    const clear = (p, q, a, b) => { for (const w of walls) if (w.id !== a && w.id !== b && clip(p, q, w.R)) return false; return true; };
    const curveClear = (pts, a, b, grow = 0) => {
      let l = 1e9, r = -1e9, t = 1e9, d = -1e9; for (const p of pts) { if (p.x < l) l = p.x; if (p.x > r) r = p.x; if (p.y < t) t = p.y; if (p.y > d) d = p.y; }
      for (const w of walls) {
        const own = w.id === a || w.id === b, g = own ? -(HALO - 0.6) - 0.5 : grow, R = { l: w.R.l - g, r: w.R.r + g, t: w.R.t - g, b: w.R.b + g };
        if (own) { R.l = w.R.l + HALO; R.r = w.R.r - HALO; R.t = w.R.t + HALO; R.b = w.R.b - HALO; }
        if (R.l > r || R.r < l || R.t > d || R.b < t) continue;
        for (let i = 1; i < pts.length; i++) if (clip(pts[i - 1], pts[i], R)) return false;
      } return true;
    };
    const drawn = [], touch = new Map(); // finished arrows; where each box is already touched
    const near = (id, p) => { let c = 0; for (const q of touch.get(id) || []) { const d = dist(p, q); if (d < 20) c += (20 - d) * 2.2; } return c; };
    const crossings = pts => { let n = 0; const l = Math.min(...pts.map(p => p.x)), r = Math.max(...pts.map(p => p.x)), t = Math.min(...pts.map(p => p.y)), b = Math.max(...pts.map(p => p.y));
      for (const d of drawn) { if (d.l > r || d.r < l || d.t > b || d.b < t) continue; for (let i = 2; i < pts.length; i += 2) for (let j = 2; j < d.p.length; j += 2) if (crosses(pts[i - 2], pts[i], d.p[j - 2], d.p[j])) n++; } return n; };
    const keep = (a, pts) => { out.set(a.id, pts); drawn.push({ p: pts, l: Math.min(...pts.map(p => p.x)), r: Math.max(...pts.map(p => p.x)), t: Math.min(...pts.map(p => p.y)), b: Math.max(...pts.map(p => p.y)) });
      for (const [id, p] of [[a.from, pts[0]], [a.to, pts[pts.length - 1]]]) { if (!touch.has(id)) touch.set(id, []); touch.get(id).push(p); } };

    function oneCurve(A, B) {
      const c = [], PA = ports(A, 3), PB = ports(B, 5);
      for (const s of PA) for (const e of PB) {
        const dx = e.x - s.x, dy = e.y - s.y, L = Math.hypot(dx, dy); if (L < 9) continue;
        const ux = dx / L, uy = dy / L, out1 = ux * s.nx + uy * s.ny, in1 = -(ux * e.nx + uy * e.ny);
        if (out1 < -0.2 || in1 < -0.2) continue;
        const base = L + (s.off + e.off) * 16 + near(A.id, s) + near(B.id, e) + (2 - out1 - in1) * Math.min(L, 160) * 0.13;
        // leaves one box squarely and arrives at the other squarely
        for (const k of [0.28, 0.45]) c.push({ cost: base * (1 + (k > 0.3 ? 0.06 : 0)), s, e, c1: { x: s.x + s.nx * L * k, y: s.y + s.ny * L * k }, c2: { x: e.x + e.nx * L * k, y: e.y + e.ny * L * k } });
        // simple bows to either side
        for (const k of [0.1, -0.1, 0.22, -0.22, 0.38, -0.38]) { const ox = -uy * L * k * 1.33, oy = ux * L * k * 1.33; c.push({ cost: base * (1.02 + Math.abs(k) * 0.55), s, e, c1: { x: s.x + dx * 0.3 + ox, y: s.y + dy * 0.3 + oy }, c2: { x: s.x + dx * 0.7 + ox, y: s.y + dy * 0.7 + oy } }); }
      }
      c.sort((p, q) => p.cost - q.cost);
      let best = null, found = 0;
      for (let i = 0; i < c.length && i < 2600; i++) {
        const o = c[i]; if (best && o.cost >= best.cost) break;
        const L = dist(o.s, o.e), pts = bez(o.s, o.c1, o.c2, o.e, Math.max(8, Math.min(26, Math.round(L / 12))));
        if (!curveClear(pts, A.id, B.id)) continue;
        const cost = o.cost + crossings(pts) * 45 + (curveClear(pts, A.id, B.id, 4) ? 0 : 10);
        if (!best || cost < best.cost) best = { cost, pts };
        if (++found > 40) break;
      }
      return best;
    }

    let nodes = null, vis = null; const used = new Map();
    const graph = () => {
      nodes = []; for (const i of items) { const R = rectOf(i, HALO); nodes.push({ x: R.l, y: R.t }, { x: R.r, y: R.t }, { x: R.r, y: R.b }, { x: R.l, y: R.b }); }
      vis = nodes.map(() => []);
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if (clear(nodes[i], nodes[j])) { const d = dist(nodes[i], nodes[j]); vis[i].push([j, d]); vis[j].push([i, d]); }
    };
    function around(A, B) {
      if (!nodes) graph();
      let s = anchor(A, B), e = anchor(B, s); s = anchor(A, e);
      const N = nodes.length, g = new Float64Array(N + 1).fill(Infinity), prev = new Int32Array(N + 1).fill(-1), done = new Uint8Array(N + 1), end = nodes.map(p => clear(p, e, A.id, B.id) ? dist(p, e) : Infinity);
      nodes.forEach((p, i) => { if (clear(s, p, A.id, B.id)) g[i] = dist(s, p) + 25; });
      for (;;) {
        let u = -1, m = Infinity; for (let i = 0; i <= N; i++) if (!done[i] && g[i] < m) { m = g[i]; u = i; }
        if (u < 0) return [s, e]; if (u === N) break; done[u] = 1;
        const relax = (v, c) => { if (g[u] + c < g[v]) { g[v] = g[u] + c; prev[v] = u; } };
        if (end[u] < Infinity) relax(N, end[u]);
        for (const [v, d] of vis[u]) relax(v, d * (1 + 0.6 * (used.get(Math.min(u, v) + '-' + Math.max(u, v)) || 0)) + 25);
      }
      const path = []; let u = prev[N]; while (u >= 0) { path.unshift(u); u = prev[u]; }
      for (let i = 1; i < path.length; i++) { const k = Math.min(path[i - 1], path[i]) + '-' + Math.max(path[i - 1], path[i]); used.set(k, (used.get(k) || 0) + 1); }
      const mid = path.map(i => nodes[i]), s2 = anchor(A, mid[0]), e2 = anchor(B, mid[mid.length - 1]);
      if (clear(s2, mid[0], A.id, B.id)) s = s2; if (clear(mid[mid.length - 1], e2, A.id, B.id)) e = e2;
      return soften(trim([s, ...mid, e], rectOf(A, 3), rectOf(B, 5)), A.id, B.id);
    }
    // Pull each corner out into open space where there is room, then round it as widely as possible.
    function soften(pts, a, b) {
      const P = pts.map(p => ({ ...p }));
      for (let i = 1; i < P.length - 1; i++) {
        const p = P[i], w = walls.find(w => Math.abs(Math.abs(p.x - (w.R.l + w.R.r) / 2) - (w.R.r - w.R.l) / 2) < 1.2 && Math.abs(Math.abs(p.y - (w.R.t + w.R.b) / 2) - (w.R.b - w.R.t) / 2) < 1.2); if (!w) continue;
        const sx = Math.sign(p.x - (w.R.l + w.R.r) / 2), sy = Math.sign(p.y - (w.R.t + w.R.b) / 2);
        for (const k of [30, 22, 15, 9, 5]) { const q = { x: p.x + sx * k, y: p.y + sy * k }; if (clear(P[i - 1], q, a, b) && clear(q, P[i + 1], a, b)) { P[i] = q; break; } }
      }
      const o = [P[0]];
      for (let i = 1; i < P.length - 1; i++) {
        const p = P[i], h = P[i - 1], n = P[i + 1], la = dist(h, p) || 1, lb = dist(p, n) || 1, ma = i === 1 ? la * 0.9 : la / 2, mb = i === P.length - 2 ? lb * 0.9 : lb / 2; let done = null;
        for (let f = 1; f > 0.02 && !done; f *= 0.8) { const s = { x: p.x + (h.x - p.x) * ma * f / la, y: p.y + (h.y - p.y) * ma * f / la }, e = { x: p.x + (n.x - p.x) * mb * f / lb, y: p.y + (n.y - p.y) * mb * f / lb }, q = []; for (let t = 0; t <= 12; t++) { const v = t / 12, u = 1 - v; q.push({ x: u * u * s.x + 2 * u * v * p.x + v * v * e.x, y: u * u * s.y + 2 * u * v * p.y + v * v * e.y }); } if (curveClear(q, a, b)) done = q; }
        o.push(...(done || [p]));
      }
      o.push(P[P.length - 1]); return o.filter((p, i) => !i || dist(p, o[i - 1]) > 0.5);
    }
    // Short arrows first, so long ones find their way around them.
    const size = a => { const A = by.get(a.from), B = by.get(a.to); return Math.max(0, Math.abs(A.x - B.x) - (A.w + B.w) / 2) + Math.max(0, Math.abs(A.y - B.y) - (A.h + B.h) / 2); };
    for (const a of arrows.filter(a => by.has(a.from) && by.has(a.to)).map(a => [size(a), a]).sort((p, q) => p[0] - q[0]).map(x => x[1])) {
      const A = by.get(a.from), B = by.get(a.to), c = oneCurve(A, B); keep(a, c ? c.pts : around(A, B));
    }
    return out;
  }
  // Cut off the parts of the line that are inside its own two boxes.
  function trim(pts, RA, RB) {
    let i0 = 0, p0 = pts[0], i1 = pts.length - 1, p1 = pts[i1];
    const at = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    for (let i = 0; i < pts.length - 1; i++) { const c = clip(pts[i], pts[i + 1], RA); if (c) { i0 = i; p0 = at(pts[i], pts[i + 1], c[1]); } }
    for (let i = pts.length - 2; i >= i0; i--) { const c = clip(pts[i], pts[i + 1], RB); if (c) { i1 = i + 1; p1 = at(pts[i], pts[i + 1], c[0]); } }
    return [p0, ...pts.slice(i0 + 1, i1), p1];
  }
  function pathData(pts) { // a smooth line through closely spaced points
    const f = p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`; let d = 'M' + f(pts[0]);
    for (let i = 1; i < pts.length - 1; i++) d += `Q${f(pts[i])} ${f(i === pts.length - 2 ? pts[i + 1] : { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 })}`;
    return pts.length < 3 ? d + 'L' + f(pts[pts.length - 1]) : d;
  }
  function headData(pts) { // open arrowhead at the last point
    const e = pts[pts.length - 1]; let i = pts.length - 2; while (i > 0 && dist(pts[i], e) < 6) i--;
    const an = Math.atan2(e.y - pts[i].y, e.x - pts[i].x), s = Math.min(9, Math.max(6, dist(pts[0], e) * .5)), P = o => `${(e.x - s * Math.cos(an + o)).toFixed(1)} ${(e.y - s * Math.sin(an + o)).toFixed(1)}`;
    return `M${P(0.5)}L${e.x.toFixed(1)} ${e.y.toFixed(1)}L${P(-0.5)}`;
  }

  /* ---------- Reading order and "Copy to AI" ---------- */
  function readingOrder(map) {
    const by = new Map(map.boxes.map(b => [b.id, b])), kids = new Map(), hasIn = new Set();
    for (const a of map.arrows) {
      const [f, t] = a.direction === 'back' ? [a.to, a.from] : [a.from, a.to];
      if (!kids.has(f)) kids.set(f, []); kids.get(f).push(t); hasIn.add(t);
    }
    const pos = (p, q) => p.y - q.y || p.x - q.x, seen = new Set(), out = [];
    const walk = (b, depth) => {
      if (!b || seen.has(b.id)) return; seen.add(b.id); out.push({ box: b, depth });
      (kids.get(b.id) || []).forEach(id => walk(by.get(id), depth + 1));
    };
    const all = [...map.boxes].sort(pos);
    all.filter(b => b.shape === 'title').forEach(b => walk(b, 0));
    all.filter(b => !hasIn.has(b.id) && !b.added).forEach(b => walk(b, 0));
    all.forEach(b => walk(b, 0));
    return out;
  }
  const INSTRUCTION = 'Help me blurt this topic. Ask me to write everything I remember first, and don’t show me the content. Then tell me what I got right, missed or got wrong, using only these notes. Test AO1 and AO2 separately.';
  function aiText(map, where) {
    const order = readingOrder(map), num = new Map(); let n = 0;
    order.forEach(o => { if (!o.box.added) num.set(o.box.id, String(++n)); });
    let k = 0; order.forEach(o => { if (o.box.added) num.set(o.box.id, 'A' + (++k)); });
    const tag = b => AO[b.ao] ? ` (${AO[b.ao]})` : '';
    const L = [INSTRUCTION, '', `Subject: ${where.subject}`, `Section: ${where.section}`, `Topic: ${where.topic}`, `Mind map: ${map.title}`, '', 'MY NOTES'];
    for (const { box, depth } of order) if (!box.added) L.push(`${'  '.repeat(Math.min(depth, 6))}[${num.get(box.id)}]${tag(box)} ${oneLine(box.text)}`);
    L.push('', 'ARROWS (numbers are the boxes above)');
    if (!map.arrows.length) L.push('None');
    for (const a of map.arrows) {
      const f = num.get(a.from), t = num.get(a.to), s = { forward: '->', back: '<-', both: '<->', none: '-- (joined, no arrowhead)' }[a.direction];
      L.push(`[${f}] ${s} [${t}]${a.label ? ` : "${oneLine(a.label)}"` : ''}`);
    }
    const added = order.filter(o => o.box.added), det = order.filter(o => o.box.detail);
    L.push('', 'ADDED INFORMATION (not my own notes)');
    if (!added.length && !det.length) L.push('None');
    for (const { box } of added) L.push(`[${num.get(box.id)}]${tag(box)} ${oneLine(box.text)}`, `    Source: ${box.source || 'none given'}`);
    for (const { box } of det) L.push(`Extra detail on [${num.get(box.id)}]: ${oneLine(box.detail)}`, `    Source: ${box.detailSource || 'none given'}`);
    return L.join('\n');
  }

  function search(maps, q) {
    const norm = s => plain(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ');
    const words = norm(q).trim().split(' ').filter(Boolean), res = [];
    if (!words.length) return res;
    const hit = s => { const t = norm(s); return words.every(w => t.includes(w)); };
    for (const m of maps) {
      if (hit(m.title)) res.push({ map: m, box: null, kind: 'Map title', text: m.title });
      for (const { box: b } of readingOrder(m)) {
        if (hit(b.text)) res.push({ map: m, box: b.id, kind: b.added ? 'Added' : AO[b.ao], text: oneLine(b.text) });
        else if (hit(b.text + ' ' + b.detail + ' ' + b.detailSource)) res.push({ map: m, box: b.id, kind: 'Extra detail', text: oneLine(b.detail), detail: true });
        else if (hit(b.text + ' ' + b.source)) res.push({ map: m, box: b.id, kind: 'Source', text: b.source });
      }
      for (const a of m.arrows) if (a.label && hit(a.label)) res.push({ map: m, box: a.from, kind: 'Arrow', text: a.label });
    }
    return res;
  }
  return { COLOURS, AO, SHAPES, DIRS, GAP, newId, plain, oneLine, parseJson, checkMap, overlaps, separate, routeAll, pathData, headData, rectOf, clip, readingOrder, aiText, search, INSTRUCTION };
})();
if (typeof module !== 'undefined') module.exports = Core;
