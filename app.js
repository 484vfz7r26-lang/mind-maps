(() => {
  'use strict';
  const $ = id => document.getElementById(id), C = Core, PREVIEW = window.PREVIEW || null;
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const k in props) { const v = props[k]; if (v == null || v === false) continue;
      if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k in n && typeof v !== 'string') n[k] = v; else n.setAttribute(k, v); }
    n.append(...kids.flat().filter(x => x != null && x !== false)); return n;
  };
  const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const isApple = /iPad|iPhone/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const clone = o => JSON.parse(JSON.stringify(o));
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

  const S = { lib: { subjects: [] }, maps: new Map(), meta: {}, map: null, edit: false, open: new Set(), lastOpen: null, sel: null, pick: null, undo: [], redo: [], saved: true };
  const V = { x: 0, y: 0, k: 1, fitted: true };
  let laid = new Map(), routes = new Map(), els = new Map(), savingOk = true, editOk = false;

  /* ---------- small dialogs ---------- */
  let toastT;
  function toast(msg, ms = 2600) { $('toast').textContent = msg; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, ms); }
  let closeSheet = () => {};
  // Shows a card with buttons; resolves with the chosen value (null if cancelled).
  function ask(title, body, actions, focus) {
    closeSheet(null); const back = document.activeElement;
    return new Promise(res => {
      closeSheet = v => { $('sheet').hidden = true; $('sheet').textContent = ''; closeSheet = () => {}; if (back && back.isConnected) back.focus({ preventScroll: true }); res(v); };
      const card = el('div', { class: 'card', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, el('h3', {}, title),
        ...[].concat(body || []).map(b => typeof b === 'string' ? el('p', {}, b) : b),
        el('div', { class: 'acts' }, actions.map(([label, value, cls]) => el('button', { class: cls || '', onclick: () => closeSheet(typeof value === 'function' ? value() : value) }, label))));
      $('sheet').replaceChildren(card); $('sheet').hidden = false;
      (focus || card.querySelector('button')).focus({ preventScroll: true });
    });
  }
  $('sheet').addEventListener('pointerdown', e => { if (e.target === $('sheet')) closeSheet(null); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(null); });
  async function askText(title, value = '', label = 'Name') {
    const i = el('input', { type: 'text', 'aria-label': label }); i.value = value;
    i.addEventListener('keydown', e => { if (e.key === 'Enter') closeSheet(i.value); });
    const v = await ask(title, i, [['Save', () => i.value, 'primary'], ['Cancel', null]], i);
    return v && v.trim() ? v.trim() : null;
  }
  const askDelete = (what, detail) => ask(`Delete ${what}?`, detail, [['Delete', true, 'danger'], ['Keep it', false, 'primary']]);

  /* ---------- saving ---------- */
  async function save(job) {
    try {
      await Store.write(job);
      const first = !savingOk; savingOk = true; if (first) notices(); return true;
    } catch (e) { console.error(e); savingOk = false; notices(); toast('This change could not be saved. Your iPad may be out of space. Back up now.', 7000); return false; }
  }
  const changedMeta = () => { S.meta.changedAt = Date.now(); if (!S.meta.firstChange) S.meta.firstChange = Date.now(); return { changedAt: S.meta.changedAt, firstChange: S.meta.firstChange }; };
  const saveLib = () => save({ meta: { library: S.lib, ...changedMeta() } });
  let mapT = null;
  function saveMapSoon(wait = 0) { clearTimeout(mapT); mapT = setTimeout(flush, wait); }
  function flush() { if (mapT === null || !S.map) return Promise.resolve(); clearTimeout(mapT); mapT = null; S.map.changed = Date.now(); return save({ put: [clone(S.map)], meta: changedMeta() }); }
  addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  /* ---------- library ---------- */
  const topics = () => S.lib.subjects.flatMap(s => s.sections.flatMap(c => c.topics.map(t => ({ s, c, t }))));
  const where = m => { const f = topics().find(x => x.t.id === m.topicId); return f ? { subject: f.s.name, section: f.c.name, topic: f.t.name } : { subject: m.subject, section: m.section, topic: m.topic }; };
  const mapsIn = t => [...S.maps.values()].filter(m => m.topicId === t.id).sort((a, b) => a.title.localeCompare(b.title));
  function topicFor(lib, names) { // find by name, or create
    let s = lib.subjects.find(x => same(x.name, names.subject)); if (!s) lib.subjects.push(s = { id: C.newId('s'), name: names.subject, sections: [] });
    let c = s.sections.find(x => same(x.name, names.section)); if (!c) s.sections.push(c = { id: C.newId('c'), name: names.section, topics: [] });
    let t = c.topics.find(x => same(x.name, names.topic)); if (!t) c.topics.push(t = { id: C.newId('t'), name: names.topic });
    return t.id;
  }
  const starter = () => ({ subjects: [{ id: 'rs', name: 'Religious Studies (OCR H573)', sections: ['Philosophy of Religion', 'Religion and Ethics', 'Developments in Religious Thought (Christianity)'].map((name, i) => ({ id: 'rs' + i, name, topics: [] })) }] });

  function drawHome() {
    const dots = (label, fn) => el('button', { class: 'dots', 'aria-label': `Options for ${label}`, onclick: fn }, '⋯');
    $('library').replaceChildren(...S.lib.subjects.map(s => el('div', { class: 'subject' },
      el('div', { class: 'head' }, el('h2', {}, s.name), dots(s.name, () => manage('subject', s, S.lib.subjects, 'section', s.sections, () => ({ id: C.newId('c'), topics: [] }), s.sections.flatMap(c => c.topics)))),
      s.sections.map(c => el('div', { class: 'section' },
        el('div', { class: 'head' }, el('h3', {}, c.name), dots(c.name, () => manage('section', c, s.sections, 'topic', c.topics, () => ({ id: C.newId('t') }), c.topics))),
        c.topics.length ? null : el('p', { class: 'empty' }, 'No topics yet. Importing a map adds its topic.'),
        c.topics.map(t => el('div', { class: 'topic' },
          el('div', { class: 'head' }, el('h4', {}, t.name), dots(t.name, () => manage('topic', t, c.topics, 'blank mind map', null, null, [t]))),
          mapsIn(t).map(m => el('button', { class: 'maplink', onclick: () => openMap(m.id) }, m.title, el('small', {}, `${m.boxes.length} box${m.boxes.length === 1 ? '' : 'es'}, ${m.arrows.length} arrows`))))))))),
      el('div', { class: 'row', style: 'margin-top:24px' }, el('button', { onclick: async () => { const n = await askText('New subject'); if (n) { S.lib.subjects.push({ id: C.newId('s'), name: n, sections: [] }); await saveLib(); drawHome(); } } }, 'Add subject')));
  }
  async function manage(kind, item, list, childName, children, make, tops) {
    const v = await ask(item.name, null, [[`Add ${childName}`, 'add'], [`Rename ${kind}`, 'rename'], [`Delete ${kind}`, 'del', 'danger'], ['Cancel', null]]);
    if (v === 'add') {
      const n = await askText(`New ${childName}`); if (!n) return;
      if (children) { children.push({ ...make(), name: n }); await saveLib(); }
      else {
        const w = topics().find(x => x.t === item), m = { format: 'mindmap', version: 1, id: C.newId('map-'), topicId: item.id, title: n, subject: w.s.name, section: w.c.name, topic: item.name, report: [], arrows: [], boxes: [{ id: 'b1', text: n, x: 800, y: 500, colour: 'teal', ao: 'none', shape: 'title', detail: '', detailSource: '', added: false, source: '' }] };
        S.maps.set(m.id, m); await save({ put: [m], meta: changedMeta() });
      }
    } else if (v === 'rename') { const n = await askText(`Rename ${kind}`, item.name); if (!n) return; item.name = n; await saveLib(); }
    else if (v === 'del') {
      const gone = tops.flatMap(t => mapsIn(t));
      if (!await askDelete(`“${item.name}”`, gone.length ? `This also deletes ${gone.length} mind map${gone.length > 1 ? 's' : ''} inside it: ${gone.map(m => m.title).join(', ')}. This can’t be undone unless you have a backup.` : 'There are no mind maps inside it.')) return;
      list.splice(list.indexOf(item), 1); gone.forEach(m => S.maps.delete(m.id));
      await save({ remove: gone.map(m => m.id), meta: { library: S.lib, ...changedMeta() } });
    }
    drawHome(); notices();
  }

  let updateReady = null;
  function notices() {
    const N = [], add = (text, warn, ...btns) => N.push(el('div', { class: 'notice' + (warn ? ' warn' : '') }, el('p', {}, text), ...btns));
    if (PREVIEW) add('Preview only: have a look round and try things out, but don’t do your real editing here. Anything you change here is reset next time you open it.', true);
    else {
      if (S.noStorage) add('This browser isn’t letting the website save. Turn off Private Browsing before you edit.', true);
      if (isApple && !standalone()) add('Before you edit anything: in Safari, tap Share, then “Add to Home Screen”. After that, always open your maps from that icon. Edits made in Safari don’t appear in the icon version.', true);
      if (updateReady) add('A website update is ready. Your maps and edits stay as they are.', false, el('button', { onclick: async () => { await flush(); updateReady.postMessage('update'); } }, 'Update now'));
    }
    if (!savingOk) add('Your last change was not saved. Back up everything now, then free up some space on your iPad.', true, el('button', { onclick: backup }, 'Back up'));
    const ch = S.meta.changedAt || 0, bk = S.meta.backedUpAt || 0;
    if (!PREVIEW && ch > bk && Date.now() - (bk || S.meta.firstChange || ch) > 7 * 864e5) add(bk ? 'It’s been over a week since your last backup, and you’ve made changes since.' : 'You haven’t backed up yet. A backup protects your maps if the iPad is lost or its data is cleared.', false, el('button', { onclick: backup }, 'Back up everything'));
    $('notices').replaceChildren(...N);
  }

  /* ---------- search ---------- */
  $('search').addEventListener('input', () => {
    const q = $('search').value.trim(), on = q.length > 1; $('results').hidden = !on; $('library').hidden = on; if (!on) return;
    const r = C.search([...S.maps.values()], q);
    $('results').replaceChildren(el('p', { class: 'empty' }, r.length ? `${r.length} result${r.length > 1 ? 's' : ''}${r.length > 100 ? ', showing the first 100' : ''}` : 'Nothing found. Try fewer words.'),
      ...r.slice(0, 100).map(x => { const w = where(x.map); return el('button', { class: 'result', onclick: () => openMap(x.map.id, x) }, x.text, el('small', {}, [w.topic, x.map.title !== w.topic && x.map.title, x.kind].filter(Boolean).join(' · '))); }));
  });

  /* ---------- drawing a map ---------- */
  function rich(text) { // **highlight** and __underline__
    const root = document.createDocumentFragment(); let hi = false, un = false;
    for (const part of String(text).split(/(\*\*|__)/)) {
      if (part === '**') { hi = !hi; continue; } if (part === '__') { un = !un; continue; } if (!part) continue;
      let n = document.createTextNode(part); if (un) n = el('u', {}, n); if (hi) n = el('mark', {}, n); root.append(n);
    } return root;
  }
  function source(text) {
    const d = el('div', { class: 'src' }, 'Source: ');
    for (const p of text.split(/(https?:\/\/[^\s]+)/)) d.append(/^https?:/.test(p) ? el('a', { href: p, target: '_blank', rel: 'noopener noreferrer' }, p.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)) : p);
    return d;
  }
  // The highlighter matches the colour of the map's title.
  const HIGHLIGHT = { blue: '#b3c3ec', red: '#f6b09c', purple: '#d3bdf0', orange: '#f7cf8f', green: '#b5dfae', pink: '#f7b6cf' };
  function boxEl(b) {
    const open = S.open.has(b.id) && b.detail && !S.edit, lines = b.text.split('\n'), tri = b.shape === 'triangle' && lines.length === 3 && !open && lines.every(l => C.plain(l).length < 30);
    const d = el('div', { class: `box ${b.shape === 'triangle' ? (tri ? 'triangle' : 'outline') : b.shape} ${b.ao}${b.added ? ' added' : ''}${open ? ' open' : ''}${S.sel && S.sel.box === b.id ? ' sel' : ''}` });
    d.dataset.id = b.id; d.style.color = C.COLOURS[b.colour]; const top = S.map.boxes.find(x => x.shape === 'title'), hi = top && HIGHLIGHT[top.colour]; if (hi) d.style.setProperty('--teal', hi); if (b.w && !tri) { d.style.width = Math.max(b.w, open ? 260 : 0) + 'px'; d.style.maxWidth = 'none'; }
    if (tri) {
      d.innerHTML = '<svg viewBox="0 0 230 186"><path d="M115 3L227 183H3ZM59 96H171M115 96V183"/></svg>';
      lines.forEach((l, i) => d.append(el('div', { class: 'p p' + i }, el('span', {}, rich(l)))));
    } else {
      const tags = []; if (b.added) tags.push(el('span', { class: 'tag' }, 'Added')); if (b.ao === 'for') tags.push(el('span', { class: 'tag for' }, 'For')); if (b.ao === 'against') tags.push(el('span', { class: 'tag against' }, 'Against'));
      d.append(...tags, el('span', { class: 't' }, rich(b.text)));
    }
    if (b.detail) d.append(el('button', { class: 'plus', 'aria-label': open ? 'Hide extra detail' : 'Show extra detail', 'aria-expanded': String(!!open) }, open ? '−' : '+'));
    if (open) d.append(el('div', { class: 'detail' }, rich(b.detail)), b.detailSource ? source(b.detailSource) : null || '');
    if (b.added && b.source) d.append(source(b.source));
    return d;
  }
  // Rebuild every box, MEASURE it on screen, then space the boxes and route the arrows.
  function render() {
    const m = S.map, holder = $('boxes'); els = new Map(); holder.textContent = '';
    for (const b of m.boxes) { const d = boxEl(b); els.set(b.id, d); holder.append(d); }
    layout(S.sel && S.sel.box && S.edit ? S.sel.box : null);
    $('undoBtn').disabled = !S.undo.length; $('redoBtn').disabled = !S.redo.length;
  }
  const size = b => { const d = els.get(b.id); return { id: b.id, x: b.x, y: b.y, w: d.offsetWidth, h: d.offsetHeight }; };
  function layout(pin, quick) {
    const m = S.map, items = m.boxes.map(size);
    if (S.open.size && !S.edit) { // first settle the closed map, then let the opened box grow downwards and push others away
      const closed = items.map(i => { if (!S.open.has(i.id)) return { ...i }; const b = m.boxes.find(x => x.id === i.id), o = S.open; S.open = new Set(); const t = boxEl(b); S.open = o; $('boxes').append(t); const r = { ...i, w: t.offsetWidth, h: t.offsetHeight }; t.remove(); return r; });
      C.separate(closed, m.arrows);
      items.forEach((i, n) => { i.x = closed[n].x; i.y = closed[n].y + (i.h - closed[n].h) / 2; });
      pin = S.lastOpen;
    }
    C.separate(items, m.arrows, pin);
    laid = new Map(items.map(i => [i.id, i]));
    for (const i of items) els.get(i.id).style.transform = `translate(${(i.x - i.w / 2).toFixed(1)}px,${(i.y - i.h / 2).toFixed(1)}px)`;
    routes = C.routeAll(items, m.arrows, quick); drawLines();
  }
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (t, a, txt) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); if (txt) n.textContent = txt; return n; };
  function drawLines() {
    const out = [];
    for (const a of S.map.arrows) {
      const p = routes.get(a.id); if (!p) continue;
      const col = C.COLOURS[a.colour] || C.COLOURS.black, sel = S.sel && S.sel.arrow === a.id, g = sv('g', { 'data-arrow': a.id, stroke: col, class: sel ? 'sel' : '' });
      const d = C.pathData(p); let heads = '';
      if (a.direction === 'forward' || a.direction === 'both') heads += C.headData(p);
      if (a.direction === 'back' || a.direction === 'both') heads += C.headData([...p].reverse());
      g.append(sv('path', { d: d + heads }), sv('path', { d, class: 'hit' }));
      if (a.label) g.append(labelAt(p, a.label, col));
      out.push(g);
    }
    $('lines').replaceChildren(...out);
  }
  function labelAt(p, text, col) { // the point on the line furthest from any box
    let best = null, score = -1;
    for (let i = 1; i < p.length; i++) for (let t = 0.1; t < 1; t += 0.2) {
      const q = { x: p[i - 1].x + (p[i].x - p[i - 1].x) * t, y: p[i - 1].y + (p[i].y - p[i - 1].y) * t }; let c = 1e9;
      for (const b of laid.values()) c = Math.min(c, Math.hypot(Math.max(0, Math.abs(q.x - b.x) - b.w / 2), Math.max(0, Math.abs(q.y - b.y) - b.h / 2)));
      if (c > score) { score = c; best = q; }
    }
    return sv('text', { x: best.x, y: best.y + 5, fill: col }, text);
  }

  /* ---------- moving around ---------- */
  const applyView = () => { $('world').style.transform = `translate(${V.x}px,${V.y}px) scale(${V.k})`; };
  function bounds() { let l = 1e9, r = -1e9, t = 1e9, b = -1e9; for (const i of laid.values()) { l = Math.min(l, i.x - i.w / 2); r = Math.max(r, i.x + i.w / 2); t = Math.min(t, i.y - i.h / 2); b = Math.max(b, i.y + i.h / 2); }
    for (const p of routes.values()) for (const q of p) { l = Math.min(l, q.x); r = Math.max(r, q.x); t = Math.min(t, q.y); b = Math.max(b, q.y); } return { l, r, t, b }; }
  function fit() {
    const vp = $('viewport'), W = vp.clientWidth, H = vp.clientHeight, b = bounds(); if (!W || !H) return;
    V.k = Math.min(2, (W - 24) / (b.r - b.l), (H - 24) / (b.b - b.t)); V.x = W / 2 - (b.l + b.r) / 2 * V.k; V.y = H / 2 - (b.t + b.b) / 2 * V.k; V.fitted = true; applyView();
  }
  function zoomAt(px, py, k) { k = Math.max(0.12, Math.min(4, k)); V.x = px - (px - V.x) * k / V.k; V.y = py - (py - V.y) * k / V.k; V.k = k; V.fitted = false; applyView(); }
  function centreOn(id, k) { const i = laid.get(id), vp = $('viewport'); if (!i) return; V.k = k || V.k; V.x = vp.clientWidth / 2 - i.x * V.k; V.y = vp.clientHeight / 2 - i.y * V.k; V.fitted = false; applyView(); }
  function reveal(id) { const i = laid.get(id), vp = $('viewport'); if (!i) return; const l = (i.x - i.w / 2) * V.k + V.x, r = l + i.w * V.k, t = (i.y - i.h / 2) * V.k + V.y, b = t + i.h * V.k; let dx = 0, dy = 0;
    if (r > vp.clientWidth - 10) dx = vp.clientWidth - 10 - r; if (l + dx < 10) dx = 10 - l; if (b > vp.clientHeight - 10) dy = vp.clientHeight - 10 - b; if (t + dy < 10) dy = 10 - t; if (dx || dy) { V.x += dx; V.y += dy; V.fitted = false; applyView(); } }

  const vp = $('viewport'), P = new Map(); let G = null;
  const local = e => { const r = vp.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  vp.addEventListener('pointerdown', e => {
    if ((e.pointerType === 'mouse' && e.button)) return;
    if (document.activeElement && document.activeElement !== document.body && $('panel').contains(document.activeElement)) document.activeElement.blur();
    P.set(e.pointerId, local(e));
    if (P.size === 1) { const b = e.target.closest('.box'), a = e.target.closest('[data-arrow]'); G = { start: local(e), vx: V.x, vy: V.y, target: e.target, box: b && b.dataset.id, arrow: a && a.dataset.arrow, moved: false }; }
    else if (P.size === 2) { if (G && G.drag) dropBox(); const [p, q] = [...P.values()]; G = { pinch: true, d: Math.hypot(p.x - q.x, p.y - q.y) || 1, k: V.k, wx: ((p.x + q.x) / 2 - V.x) / V.k, wy: ((p.y + q.y) / 2 - V.y) / V.k }; for (const id of P.keys()) try { vp.setPointerCapture(id); } catch (_) {} }
  });
  vp.addEventListener('pointermove', e => {
    if (!P.has(e.pointerId) || !G) return; P.set(e.pointerId, local(e));
    if (G.pinch) { if (P.size < 2) return; const [p, q] = [...P.values()]; V.k = Math.max(0.12, Math.min(4, G.k * Math.hypot(p.x - q.x, p.y - q.y) / G.d)); V.x = (p.x + q.x) / 2 - G.wx * V.k; V.y = (p.y + q.y) / 2 - G.wy * V.k; V.fitted = false; applyView(); return; }
    const p = local(e), dx = p.x - G.start.x, dy = p.y - G.start.y;
    if (!G.moved) { if (Math.hypot(dx, dy) < 7) return; G.moved = true; try { vp.setPointerCapture(e.pointerId); } catch (_) {}
      if (S.edit && G.box && !S.pick) { before(); const b = S.map.boxes.find(x => x.id === G.box); G.drag = { b, x: b.x, y: b.y }; } }
    if (G.drag) { G.drag.b.x = G.drag.x + dx / V.k; G.drag.b.y = G.drag.y + dy / V.k; if (!G.raf) { const g = G; G.raf = requestAnimationFrame(() => { g.raf = 0; if (g.drag) layout(g.drag.b.id, true); }); } }
    else { V.x = G.vx + dx; V.y = G.vy + dy; V.fitted = false; applyView(); }
  });
  function dropBox() { const id = G.drag.b.id; cancelAnimationFrame(G.raf); G.drag = null; S.sel = { box: id }; render(); after(); panel(); }
  function up(e) {
    if (!P.delete(e.pointerId) || !G) return;
    if (G.pinch) { if (P.size === 1) { const p = [...P.values()][0]; G = { start: p, vx: V.x, vy: V.y, moved: true }; } else G = null; return; }
    const g = G; if (g.drag) dropBox(); G = null;
    if (!g.moved && e.type === 'pointerup') tap(g);
  }
  vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up);
  vp.addEventListener('wheel', e => { e.preventDefault(); const p = local(e); if (e.ctrlKey || e.metaKey) zoomAt(p.x, p.y, V.k * Math.exp(-e.deltaY * 0.01)); else { V.x -= e.deltaX; V.y -= e.deltaY; V.fitted = false; applyView(); } }, { passive: false });
  for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
  // Keyboard users: the + button is a real button (pointer taps are handled in tap()).
  $('boxes').addEventListener('click', e => { if (e.detail === 0 && e.target.closest('.plus') && !S.edit) toggle(e.target.closest('.box').dataset.id); });
  function toggle(id) { if (S.open.has(id)) S.open.delete(id); else { S.open.add(id); } S.lastOpen = id; render(); reveal(id); }
  function tap(g) {
    if (g.target.closest('a')) return;
    if (!S.edit) { const b = g.box && S.map.boxes.find(x => x.id === g.box); if (b && b.detail) toggle(b.id); return; }
    if (S.pick) { if (g.box) picked(g.box); else { S.pick = null; hint(); } return; }
    S.sel = g.box ? { box: g.box } : g.arrow ? { arrow: g.arrow } : null; render(); panel();
  }
  $('zoomIn').onclick = () => zoomAt(vp.clientWidth / 2, vp.clientHeight / 2, V.k * 1.3);
  $('zoomOut').onclick = () => zoomAt(vp.clientWidth / 2, vp.clientHeight / 2, V.k / 1.3);
  $('fitBtn').onclick = fit;
  let vw = 0, vhh = 0;
  new ResizeObserver(() => { if (!S.map) return; const w = vp.clientWidth, h = vp.clientHeight; if (!w || !h) return; if (V.fitted) fit(); else { V.x += (w - vw) / 2; V.y += (h - vhh) / 2; applyView(); } vw = w; vhh = h; }).observe(vp);
  if (window.visualViewport) { const f = () => { document.documentElement.style.setProperty('--vh', visualViewport.height + 'px'); scrollTo(0, 0); }; visualViewport.addEventListener('resize', f); f(); }

  function openMap(id, found) {
    const m = S.maps.get(id); if (!m) return;
    S.map = m; S.edit = false; S.open = new Set(found && found.detail ? [found.box] : []); S.lastOpen = found ? found.box : null; S.sel = null; S.pick = null; S.undo = []; S.redo = [];
    $('home').hidden = true; $('mapview').hidden = false; $('mapview').classList.remove('editing'); $('panel').hidden = true; hint();
    $('mapTitle').textContent = m.title; render(); vw = vp.clientWidth; vhh = vp.clientHeight; fit();
    if (found && found.box) { centreOn(found.box, 1.25); els.get(found.box).classList.add('found'); }
    if (location.hash !== '#map') location.hash = 'map';
  }
  async function goHome() { await flush(); S.map = null; mapT = null; $('mapview').hidden = true; $('home').hidden = false; drawHome(); notices(); if (location.hash === '#map') history.replaceState(null, '', '#home'); $('search').dispatchEvent(new Event('input')); }
  $('backBtn').onclick = goHome;
  addEventListener('hashchange', () => { if (location.hash !== '#map' && S.map) goHome(); });

  /* ---------- editing ---------- */
  const snap = () => JSON.stringify({ title: S.map.title, boxes: S.map.boxes, arrows: S.map.arrows });
  function before() { S.undo.push(snap()); if (S.undo.length > 100) S.undo.shift(); S.redo = []; typing = null; }
  // After any edit, keep the tidied positions so nothing jumps next time, then save.
  function after(wait = 0) { for (const b of S.map.boxes) { const i = laid.get(b.id); if (i) { b.x = Math.round(i.x * 10) / 10; b.y = Math.round(i.y * 10) / 10; } } $('undoBtn').disabled = !S.undo.length; $('redoBtn').disabled = !S.redo.length; saveMapSoon(wait); }
  function change(fn, keepPanel) { before(); fn(); render(); after(); if (!keepPanel) panel(); }
  let typing = null; // one undo step per spell of typing in one field
  function typed(key, fn) { if (typing !== key) { before(); typing = key; } fn(); render(); after(400); }
  function timeTravel(from, to) { if (!from.length) return; to.push(snap()); Object.assign(S.map, JSON.parse(from.pop())); typing = null; if (S.sel && !(S.map.boxes.some(b => b.id === S.sel.box) || S.map.arrows.some(a => a.id === S.sel.arrow))) S.sel = null; $('mapTitle').textContent = S.map.title; render(); after(); panel(); }
  $('undoBtn').onclick = () => timeTravel(S.undo, S.redo); $('redoBtn').onclick = () => timeTravel(S.redo, S.undo);
  $('editBtn').onclick = async () => {
    if (isApple && !standalone() && !PREVIEW && !editOk) {
      if (!await ask('Open from your Home Screen first', 'You’re in Safari. Edits made here won’t appear when you open the Home Screen icon.\n\nTap Share, then “Add to Home Screen”, and open your maps from that icon.', [['OK, I’ll do that', false, 'primary'], ['Edit here anyway', true]])) return;
      editOk = true;
    }
    S.edit = true; S.open.clear(); S.sel = null; $('mapview').classList.add('editing'); render(); panel(); hint('Tap a box or arrow to change it. Drag a box to move it.'); setTimeout(() => { if (!S.pick) hint(); }, 4000);
  };
  $('doneBtn').onclick = async () => { S.edit = false; S.sel = S.pick = null; $('mapview').classList.remove('editing'); hint(); panel(); render(); await flush(); if (savingOk) toast('Saved on this device'); };
  function hint(t) { $('hint').hidden = !t; $('hint').textContent = t || ''; }
  const blank = () => ({ id: C.newId('b'), text: 'New box', x: 0, y: 0, colour: 'black', ao: 'ao1', shape: 'text', detail: '', detailSource: '', added: false, source: '' });
  $('addBoxBtn').onclick = () => { change(() => { const b = blank(); b.x = (vp.clientWidth / 2 - V.x) / V.k; b.y = (vp.clientHeight / 2 - V.y) / V.k; S.map.boxes.push(b); S.sel = { box: b.id }; }); focusText(); };
  function focusText() { const t = $('panel').querySelector('textarea'); if (t) { t.focus(); t.select(); } reveal(S.sel.box); }
  function picked(id) {
    const p = S.pick, m = S.map; const from = p.end === 'from' ? id : p.from, to = p.end === 'from' ? p.to : id;
    if (from === to) return toast('An arrow needs two different boxes.');
    if (m.arrows.some(a => a.id !== p.arrow && ((a.from === from && a.to === to) || (a.from === to && a.to === from)))) return toast('Those boxes are already joined.');
    S.pick = null; hint();
    change(() => { let a = m.arrows.find(x => x.id === p.arrow); if (a) { a.from = from; a.to = to; } else { const t = m.boxes.find(b => b.id === to); a = { id: C.newId('a'), from, to, label: '', direction: 'forward', colour: /for|against/.test(t.ao) ? t.colour : 'black' }; m.arrows.push(a); } S.sel = { arrow: a.id }; });
  }
  const chips = (label, opts, cur, fn) => [el('span', { class: 'lab' }, label), el('div', { class: 'chips', role: 'group', 'aria-label': label }, opts.map(([v, t]) => el('button', { 'aria-pressed': String(v === cur), onclick: () => fn(v) }, t)))];
  const swatches = (cur, fn) => [el('span', { class: 'lab' }, 'Colour'), el('div', { class: 'chips', role: 'group', 'aria-label': 'Colour' }, Object.entries(C.COLOURS).map(([n, c]) => el('button', { class: 'sw', style: `--c:${c}`, 'aria-label': n, 'aria-pressed': String(n === cur), onclick: () => fn(n) })))];
  const field = (label, value, key, set, area) => { const i = el(area ? 'textarea' : 'input', area ? {} : { type: 'text' }); i.value = value || ''; i.addEventListener('input', () => typed(key, () => set(i.value))); i.addEventListener('blur', () => { typing = null; }); return el('label', { class: 'field' }, el('span', {}, label), i); };
  function wrapSel(t, mark) { const s = t.selectionStart, e = t.selectionEnd; if (s === e) return toast('Select some words in the text first.'); let v = t.value, sel = v.slice(s, e), l = mark.length;
    if (v.slice(s - l, s) === mark && v.slice(e, e + l) === mark) { v = v.slice(0, s - l) + sel + v.slice(e + l); } else v = v.slice(0, s) + mark + sel.split(mark).join('') + mark + v.slice(e); t.value = v; t.dispatchEvent(new Event('input')); t.focus(); }
  function panel() {
    const p = $('panel'), m = S.map, was = p.hidden; if (!S.edit || !S.sel) { p.hidden = true; return; }
    p.hidden = false; const kids = [];
    if (S.sel.box) {
      const b = m.boxes.find(x => x.id === S.sel.box), k = b.id; const ta = field('Text', b.text, k + 'text', v => { b.text = v; }, true), t = ta.querySelector('textarea'), keep = e => e.preventDefault();
      kids.push(el('h3', {}, 'Box'), ta, el('div', { class: 'chips' }, el('button', { onpointerdown: keep, onclick: () => wrapSel(t, '**') }, 'Highlight'), el('button', { onpointerdown: keep, onclick: () => wrapSel(t, '__') }, 'Underline')),
        ...chips('Type', [['ao1', 'AO1'], ['for', 'AO2 for'], ['against', 'AO2 against'], ['none', 'None']], b.ao, v => change(() => { const old = b.ao; b.ao = v; if (v === 'for') b.colour = 'green'; else if (v === 'against') b.colour = 'pink'; else if (old === 'for' || old === 'against') b.colour = 'black'; })),
        ...(b.ao === 'for' || b.ao === 'against' ? [el('p', { class: 'empty' }, 'AO2 boxes are always green for “For” and pink for “Against”.')] : swatches(b.colour, v => change(() => { b.colour = v; }))),
        el('span', { class: 'lab' }, 'Width'), el('div', { class: 'chips' }, el('button', { onclick: () => change(() => { b.w = Math.max(70, laid.get(k).w - 30); }) }, 'Narrower'), el('button', { onclick: () => change(() => { b.w = Math.min(700, laid.get(k).w + 30); }) }, 'Wider')),
        el('span', { class: 'lab' }, 'Arrows'), el('div', { class: 'chips' }, el('button', { onclick: () => { S.pick = { end: 'to', from: k }; hint('Tap the box the arrow should point to. Tap empty space to cancel.'); } }, 'Add arrow from here'),
          el('button', { onclick: () => { change(() => { const n = blank(), i = laid.get(k); n.x = i.x + i.w / 2 + 90; n.y = i.y; m.boxes.push(n); m.arrows.push({ id: C.newId('a'), from: k, to: n.id, label: '', direction: 'forward', colour: 'black' }); S.sel = { box: n.id }; }); focusText(); } }, 'Add joined box')),
        field('Hidden detail (shown by tapping +)', b.detail, k + 'detail', v => { b.detail = v; }, true), field('Source of hidden detail', b.detailSource, k + 'ds', v => { b.detailSource = v; }));
      const c = el('input', { type: 'checkbox' }); c.checked = b.added; c.onchange = () => change(() => { b.added = c.checked; });
      kids.push(el('label', { class: 'check' }, c, 'Added information, not my own notes')); if (b.added) kids.push(field('Source', b.source, k + 'src', v => { b.source = v; }));
      kids.push(el('button', { class: 'danger', onclick: () => { change(() => { m.boxes = m.boxes.filter(x => x !== b); m.arrows = m.arrows.filter(a => a.from !== k && a.to !== k); S.sel = null; }); toast('Box deleted. Tap Undo to get it back.'); } }, 'Delete box and its arrows'));
    } else {
      const a = m.arrows.find(x => x.id === S.sel.arrow), nm = id => C.oneLine(m.boxes.find(b => b.id === id).text).slice(0, 60);
      const re = end => () => { S.pick = { end, arrow: a.id, from: a.from, to: a.to }; hint(`Tap the box this arrow should ${end === 'from' ? 'start from' : 'point to'}. Tap empty space to cancel.`); };
      kids.push(el('h3', {}, 'Arrow'), el('p', {}, `From: ${nm(a.from)}`), el('p', {}, `To: ${nm(a.to)}`), el('div', { class: 'chips' }, el('button', { onclick: re('from') }, 'Change start'), el('button', { onclick: re('to') }, 'Change end'), el('button', { onclick: () => change(() => { [a.from, a.to] = [a.to, a.from]; }) }, 'Swap ends')),
        ...chips('Arrowheads', [['forward', 'At end'], ['back', 'At start'], ['both', 'Both'], ['none', 'None']], a.direction, v => change(() => { a.direction = v; })), field('Words on the arrow', a.label, a.id + 'l', v => { a.label = v; }), ...swatches(a.colour, v => change(() => { a.colour = v; })),
        el('button', { class: 'danger', onclick: () => { change(() => { m.arrows = m.arrows.filter(x => x !== a); S.sel = null; }); toast('Arrow deleted. Tap Undo to get it back.'); } }, 'Delete arrow'));
    }
    const top = p.dataset.for === JSON.stringify(S.sel) && !was ? p.scrollTop : 0; p.replaceChildren(...kids); p.scrollTop = top; p.dataset.for = JSON.stringify(S.sel);
  }

  /* ---------- copying, files ---------- */
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) {
      const t = el('textarea', { style: 'position:fixed;top:0;left:0;opacity:0', readonly: '' }); t.value = text; document.body.append(t); t.focus(); t.select(); t.setSelectionRange(0, text.length); let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} t.remove(); return ok; }
  }
  async function copyOrShow(text) { if (await copy(text)) return toast('Copied'); const t = el('textarea', { style: 'min-height:260px' }); t.value = text; ask('Copy this text', ['Your browser blocked copying. Select all of this text and copy it.', t], [['Close', null]], t); }
  $('copyBtn').onclick = () => copyOrShow(C.aiText(S.map, where(S.map)));
  // Resolves true when the file was handed over, false if cancelled.
  async function giveFile(name, obj) {
    const text = JSON.stringify(obj, null, 1);
    if (PREVIEW) { await ask('Not in the preview', 'Saving files only works in the finished website.', [['OK', null]]); return false; }
    if (isApple && navigator.canShare) {
      for (const [n, type] of [[name, 'application/json'], [name + '.txt', 'text/plain']]) { const f = new File([text], n, { type });
        if (navigator.canShare({ files: [f] })) try { await navigator.share({ files: [f] }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
    }
    const u = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = el('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    return !!await ask('Did the file save?', 'Check it is in your Files or Downloads.', [['Yes, it saved', true, 'primary'], ['No', false]]);
  }
  const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const exportMap = m => { const { topicId, changed, ...x } = clone(m); return { ...x, ...where(m) }; };
  async function backup() {
    const at = Date.now(); if (await giveFile(`mind-maps-backup-${day()}.json`, { format: 'mindmap-backup', version: 1, date: new Date().toISOString(), library: S.lib, maps: [...S.maps.values()] })) { S.meta.backedUpAt = at; await save({ meta: { backedUpAt: at } }); toast('Backup saved'); }
    notices();
  }
  $('backupBtn').onclick = backup;
  const pickFile = () => new Promise(res => { const f = $('file'); f.value = ''; f.onchange = async () => { try { res(f.files[0] ? await f.files[0].text() : null); } catch (e) { toast('That file couldn’t be opened.'); res(null); } }; f.oncancel = () => res(null); f.click(); });
  $('importBtn').onclick = async () => {
    const t = el('textarea', { placeholder: 'Or paste the map text here', 'aria-label': 'Map text' });
    const v = await ask('Import map', ['Choose the map file the AI made, or paste its text.', t], [['Choose a file', () => 'file', 'primary'], ['Use pasted text', () => 'x' + t.value], ['Cancel', null]]);
    if (!v) return; const text = v === 'file' ? await pickFile() : v.slice(1); if (text == null) return; if (!text.trim()) return toast('There’s nothing pasted yet.'); importText(text);
  };
  async function importText(text) {
    let r; try { r = C.checkMap(C.parseJson(text)); } catch (e) { return ask('This map can’t be imported', e.message, [['OK', null]]); }
    if (r.errors.length) { const msg = r.errors.slice(0, 12); const v = await ask('This map needs fixing first', ['Nothing was changed. Copy these problems, send them to the AI and ask for a corrected file.', el('ul', {}, msg.map(x => el('li', {}, x)))], [['Copy the problems', 'c', 'primary'], ['Close', null]]); if (v) copyOrShow(r.errors.join('\n')); return; }
    const m = r.map, lib = clone(S.lib); m.topicId = topicFor(lib, m);
    const clash = S.maps.get(m.id) || [...S.maps.values()].find(x => x.topicId === m.topicId && same(x.title, m.title));
    if (clash) {
      const v = await ask('You already have this map', `“${clash.title}” is already saved, with any edits you’ve made. What should happen?`, [['Keep both', 'both', 'primary'], ['Replace mine with the new one', 'rep', 'danger'], ['Cancel', null]]);
      if (!v) return; if (v === 'both') { m.id = C.newId('map-'); let n = 2; const base = m.title; while ([...S.maps.values()].some(x => x.topicId === m.topicId && same(x.title, m.title))) m.title = `${base} (${n++})`; } else m.id = clash.id;
    }
    m.changed = Date.now();
    if (!await save({ put: [m], meta: { library: lib, ...changedMeta() } })) return;
    S.lib = lib; S.maps.set(m.id, m); drawHome(); notices(); openMap(m.id); toast(`Imported ${m.boxes.length} boxes and ${m.arrows.length} arrows`);
  }
  async function restore() {
    const text = await pickFile(); if (text == null) return; let d; try { d = C.parseJson(text); } catch (e) { return ask('This backup can’t be opened', e.message, [['OK', null]]); }
    if (d.format !== 'mindmap-backup' || !Array.isArray(d.maps) || !d.library || !Array.isArray(d.library.subjects)) return ask('This isn’t a full backup', 'Use Import map for a single map. Nothing was changed.', [['OK', null]]);
    const names = new Map(); let maps = [], bad = [];
    try { for (const s of d.library.subjects) for (const c of s.sections) for (const t of c.topics) names.set(t.id, { subject: String(s.name), section: String(c.name), topic: String(t.name) }); } catch (e) { return ask('This backup is damaged', 'Its list of subjects can’t be read. Nothing was changed.', [['OK', null]]); }
    for (const x of d.maps) { const r = C.checkMap({ ...x, ...(names.get(x && x.topicId) || {}) }); // half-finished edits are allowed in a backup
      const real = r.errors.filter(e => !/has no text|has no source/.test(e)); if (real.length) bad.push((x && x.title) || 'Untitled'); else maps.push(r.map); }
    if (bad.length) return ask('This backup is damaged', `These maps can’t be read: ${bad.join(', ')}. Nothing was changed.`, [['OK', null]]);
    const how = await ask('Restore a backup', `This backup has ${maps.length} map${maps.length === 1 ? '' : 's'}${d.date ? `, saved on ${new Date(d.date).toLocaleDateString('en-GB')}` : ''}.`, [['Add to what I have now', 'add', 'primary'], ['Replace everything with the backup', 'all', 'danger'], ['Cancel', null]]); if (!how) return;
    let lib, put = []; const content = m => { const c = C.checkMap(m).map; return JSON.stringify([c.title, c.boxes, c.arrows]); };
    if (how === 'all') {
      if (!await ask('Replace everything?', `This removes the ${S.maps.size} map${S.maps.size === 1 ? '' : 's'} on this device now, and any changes since the backup. You can undo it from More.`, [['Replace everything', true, 'danger'], ['Cancel', null, 'primary']])) return;
      lib = { subjects: [] }; for (const s of d.library.subjects) { const ns = { id: C.newId('s'), name: String(s.name), sections: [] }; lib.subjects.push(ns); for (const c of s.sections) { const nc = { id: C.newId('c'), name: String(c.name), topics: [] }; ns.sections.push(nc); for (const t of c.topics) nc.topics.push({ id: C.newId('t'), name: String(t.name) }); } }
      put = maps;
    } else {
      lib = clone(S.lib); const clash = maps.filter(m => S.maps.has(m.id) && content(m) !== content(S.maps.get(m.id))); let v = 'both';
      if (clash.length) { v = await ask('Some maps are different', `You have changed versions of: ${clash.map(m => m.title).join(', ')}.`, [['Keep both versions', 'both', 'primary'], ['Keep mine only', 'mine'], ['Use the backup’s versions', 'rep', 'danger'], ['Cancel', null]]); if (!v) return; }
      for (const m of maps) { if (!S.maps.has(m.id)) put.push(m); else if (clash.includes(m)) { if (v === 'rep') put.push(m); else if (v === 'both') put.push({ ...m, id: C.newId('map-'), title: m.title + ' (from backup)' }); } }
      for (const s of d.library.subjects) for (const c of s.sections) for (const t of c.topics) topicFor(lib, { subject: String(s.name), section: String(c.name), topic: String(t.name) });
    }
    put.forEach(m => { m.topicId = topicFor(lib, m); });
    const undo = { library: S.lib, maps: [...S.maps.values()] };
    if (!await save({ clearMaps: how === 'all', put, meta: { library: lib, beforeRestore: undo, ...changedMeta() } })) return;
    S.lib = lib; S.meta.beforeRestore = undo; if (how === 'all') S.maps.clear(); put.forEach(m => S.maps.set(m.id, m)); drawHome(); notices(); toast(put.length ? `Restored ${put.length} map${put.length > 1 ? 's' : ''}` : 'Everything in that backup is already here');
  }
  $('homeMore').onclick = async () => {
    const v = await ask('More', null, [['Prompt for turning a new photo into a map', 'p'], ['Restore a backup', 'r'], ...(S.meta.beforeRestore ? [['Undo last restore', 'u']] : []), ['Help', 'h'], ['Close', null]]);
    if (v === 'r') restore();
    if (v === 'p') { const t = el('textarea', { readonly: '', style: 'min-height:260px;font-size:14px', 'aria-label': 'Prompt' }); t.value = MAP_PROMPT; if (await ask('Prompt for new maps', ['Paste this into an AI chat along with your photo. Then import the file it gives you.', t], [['Copy prompt', 1, 'primary'], ['Close', null]])) copyOrShow(MAP_PROMPT); }
    if (v === 'u' && await ask('Undo last restore?', 'This puts back the maps you had just before it. Changes made since then are lost.', [['Undo restore', true, 'danger'], ['Cancel', null, 'primary']])) { const b = S.meta.beforeRestore; if (await save({ clearMaps: true, put: b.maps, meta: { library: b.library, beforeRestore: null, ...changedMeta() } })) { S.lib = b.library; S.maps = new Map(b.maps.map(m => [m.id, m])); S.meta.beforeRestore = null; drawHome(); toast('Restore undone'); } }
    if (v === 'h') ask('Help', el('ul', {}, ['Pinch to zoom and drag to move around. “Fit to screen” shows the whole map.', 'Tap a box with a + to see extra detail and its source.', 'Dashed boxes labelled “Added” are not from your notes.', 'Tap Edit to change a map. It saves by itself as you go.', 'Always open your maps from the Home Screen icon.', 'Back up often, and save the file in iCloud Drive or somewhere else off this iPad. Deleting the icon or clearing Safari’s website data can delete your maps.'].map(x => el('li', {}, x))), [['Close', null]]);
  };
  $('mapMore').onclick = async () => {
    const m = S.map, v = await ask(m.title, null, [['Additions and corrections', 'n'], ['Export this map', 'e'], ['Rename map', 'r'], ['Move to another topic', 'm'], ['Delete map', 'd', 'danger'], ['Close', null]]);
    if (v === 'n') ask('Additions and corrections', [m.report && m.report.length ? el('ul', {}, m.report.map(x => el('li', {}, x))) : 'None were recorded for this map.'], [['Close', null]]);
    if (v === 'e') { await flush(); giveFile(`${m.title.replace(/[^\w -]+/g, '').trim() || 'map'}.json`, exportMap(m)); }
    if (v === 'r') { const n = await askText('Rename map', m.title); if (n) { m.title = n; $('mapTitle').textContent = n; saveMapSoon(); } }
    if (v === 'm') { const s = el('select', { 'aria-label': 'Topic' }, topics().map(x => { const o = el('option', { value: x.t.id }, `${x.c.name} › ${x.t.name}`); o.selected = x.t.id === m.topicId; return o; })); const t = await ask('Move to another topic', s, [['Move', () => s.value, 'primary'], ['Cancel', null]]); if (t && t !== m.topicId) { m.topicId = t; saveMapSoon(); toast('Moved'); } }
    if (v === 'd' && await askDelete(`“${m.title}”`, 'This can’t be undone unless you have a backup.')) { clearTimeout(mapT); mapT = null; S.maps.delete(m.id); await save({ remove: [m.id], meta: changedMeta() }); S.map = null; goHome(); }
  };

  /* ---------- start ---------- */
  function serviceWorker() {
    if (PREVIEW || !('serviceWorker' in navigator)) return; const had = !!navigator.serviceWorker.controller; let once = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !once) { once = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js').then(r => {
      const wait = w => { updateReady = w; notices(); }; if (r.waiting && had) wait(r.waiting);
      r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) wait(w); }); });
    }).catch(e => console.warn('Offline mode is not available', e));
  }
  (async () => {
    S.noStorage = !await Store.start();
    try { const d = await Store.read(); S.meta = d.meta; S.lib = d.meta.library || starter(); d.maps.forEach(m => S.maps.set(m.id, m)); if (!d.meta.library) await Store.write({ meta: { library: S.lib } }); }
    catch (e) { console.error(e); return ask('Your maps couldn’t be opened', 'Nothing has been deleted. Close the website fully, then open it again.', [['OK', null]]); }
    try { await document.fonts.load('17px "Patrick Hand"'); } catch (_) {}
    if (location.hash) history.replaceState(null, '', '#home');
    if (PREVIEW) { S.maps.clear(); S.lib = starter(); const m = C.checkMap(PREVIEW).map; m.topicId = topicFor(S.lib, m); S.maps.set(m.id, m); await save({ clearMaps: true, put: [m], meta: { library: S.lib } }); }
    drawHome(); notices(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if (PREVIEW) openMap(PREVIEW.id);
    serviceWorker();
  })();
  window.__test = { S, V, laid: () => laid, routes: () => routes };
})();
