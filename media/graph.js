// Interactive dependency graph (runs inside the VS Code webview; no external libraries).
(() => {
  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const post = (m) => vscode && vscode.postMessage(m);

  const canvas = $('#canvas');
  const ctx = canvas.getContext('2d');
  const PALETTE = ['#4fc1ff', '#c586c0', '#4ec9b0', '#dcdcaa', '#ce9178', '#9cdcfe', '#b5cea8', '#d7ba7d', '#f48771', '#6a9fb5', '#c3a6ff', '#7fd88f'];
  const css = (name, fb) => getComputedStyle(document.body).getPropertyValue(name).trim() || fb;

  let A = null;            // analysis
  let nodes = [], edges = [], byId = new Map();
  let cam = { x: 0, y: 0, k: 1 };
  let hover = null, selected = null, dragging = null, panning = null;
  let alpha = 0;
  const folderColor = new Map();

  // ---------------- data ----------------
  function load(analysis) {
    const old = new Map(nodes.map((n) => [n.id, n]));
    A = analysis;
    const maxDepth = Math.max(1, ...A.nodes.map((n) => n.depth));
    nodes = A.nodes.map((n, i) => {
      const prev = old.get(n.id);
      const angle = i * 2.399963; // golden-angle spiral as a stable starting layout
      const r = 30 * Math.sqrt(i + 1);
      return { ...n, x: prev ? prev.x : Math.cos(angle) * r, y: prev ? prev.y : (maxDepth / 2 - n.depth) * 60 + Math.sin(angle) * r * 0.3,
        vx: 0, vy: 0, r: 4 + Math.sqrt(n.fanIn) * 2.4 };
    });
    byId = new Map(nodes.map((n) => [n.id, n]));
    edges = A.edges.filter((e) => byId.has(e.from) && byId.has(e.to)).map((e) => ({ ...e, s: byId.get(e.from), t: byId.get(e.to),
      cyc: byId.get(e.from).cycle >= 0 && byId.get(e.from).cycle === byId.get(e.to).cycle }));
    [...new Set(nodes.map((n) => n.folder))].sort().forEach((f, i) => folderColor.set(f, PALETTE[i % PALETTE.length]));
    $('#empty').hidden = nodes.length > 0;
    alpha = 1;
    renderSide();
    if (!old.size) setTimeout(fit, 450);
    if (selected && !byId.has(selected.id)) selected = null;
  }

  // ---------------- force simulation ----------------
  function tick() {
    if (alpha < 0.005) return;
    const n = nodes.length;
    const rep = 1400;
    // repulsion: exact O(n²) for small graphs, sampled for large ones
    const step = n > 900 ? Math.ceil(n / 450) : 1;
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      for (let j = (i % step) + 1 + i - (i % step); j < n; j += step) {
        const b = nodes[j];
        let dx = a.x - b.x, dy = a.y - b.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 0.25; }
        if (d2 > 250000) continue;
        const f = (rep * step * alpha) / d2;
        const d = Math.sqrt(d2);
        a.vx += (dx / d) * f; a.vy += (dy / d) * f;
        b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
      }
    }
    for (const e of edges) {
      const dx = e.t.x - e.s.x, dy = e.t.y - e.s.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - 70) * 0.04 * alpha;
      e.s.vx += (dx / d) * f; e.s.vy += (dy / d) * f;
      e.t.vx -= (dx / d) * f; e.t.vy -= (dy / d) * f;
      // dependencies drift below their importers -> readable top-down flow
      e.s.vy -= 0.6 * alpha; e.t.vy += 0.6 * alpha;
    }
    for (const p of nodes) {
      p.vx -= p.x * 0.004 * alpha; p.vy -= p.y * 0.004 * alpha;
      if (p === dragging) { p.vx = p.vy = 0; continue; }
      p.vx *= 0.6; p.vy *= 0.6;
      p.x += Math.max(-30, Math.min(30, p.vx));
      p.y += Math.max(-30, Math.min(30, p.vy));
    }
    alpha *= 0.985;
  }

  // ---------------- rendering ----------------
  function color(n) {
    const by = $('#colorBy').value;
    if (n.external) return '#8a8a8a';
    if (by === 'instability') return `hsl(${120 - n.instability * 120}, 65%, 55%)`;
    if (by === 'depth') { const m = A.stats.maxDepth || 1; return `hsl(${210 - (n.depth / m) * 180}, 70%, 60%)`; }
    return folderColor.get(n.folder);
  }

  function visibleState() {
    const q = $('#search').value.trim().toLowerCase();
    const onlyCycles = $('#onlyCycles').checked;
    const near = new Set();
    if (selected) {
      near.add(selected.id);
      for (const e of edges) { if (e.s === selected) near.add(e.t.id); if (e.t === selected) near.add(e.s.id); }
    }
    return { q, onlyCycles, near };
  }

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!A) return;
    ctx.translate(w / 2 + cam.x, h / 2 + cam.y);
    ctx.scale(cam.k, cam.k);
    const fg = css('--vscode-editor-foreground', '#ccc');
    const { q, onlyCycles, near } = visibleState();
    const dim = (n) => (q && !n.id.toLowerCase().includes(q)) || (onlyCycles && n.cycle < 0) || (selected && !near.has(n.id));

    // edges
    for (const e of edges) {
      const faded = dim(e.s) || dim(e.t);
      const active = selected && (e.s === selected || e.t === selected);
      ctx.globalAlpha = faded ? 0.05 : active ? 0.95 : 0.35;
      ctx.strokeStyle = e.cyc ? '#f14c4c' : active ? (e.s === selected ? '#e5a14b' : '#4fc1ff') : fg;
      ctx.lineWidth = (e.cyc || active ? 1.8 : 0.8) / Math.sqrt(cam.k);
      const dx = e.t.x - e.s.x, dy = e.t.y - e.s.y, d = Math.hypot(dx, dy) || 1;
      const ex = e.t.x - (dx / d) * (e.t.r + 2), ey = e.t.y - (dy / d) * (e.t.r + 2);
      ctx.beginPath(); ctx.moveTo(e.s.x, e.s.y); ctx.lineTo(ex, ey); ctx.stroke();
      if (!faded && cam.k > 0.45) { // arrowhead
        const a = Math.atan2(dy, dx), s = 6 / Math.sqrt(cam.k);
        ctx.beginPath(); ctx.moveTo(ex, ey);
        ctx.lineTo(ex - s * Math.cos(a - 0.4), ey - s * Math.sin(a - 0.4));
        ctx.lineTo(ex - s * Math.cos(a + 0.4), ey - s * Math.sin(a + 0.4));
        ctx.closePath(); ctx.fillStyle = ctx.strokeStyle; ctx.fill();
      }
    }
    // nodes
    const showLabels = $('#showLabels').checked;
    for (const n of nodes) {
      const faded = dim(n);
      ctx.globalAlpha = faded ? 0.12 : 1;
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fillStyle = color(n); ctx.fill();
      if (n.cycle >= 0) { ctx.lineWidth = 2.2 / cam.k; ctx.strokeStyle = '#f14c4c'; ctx.stroke(); }
      if (n === selected || n === hover) { ctx.lineWidth = 2.5 / cam.k; ctx.strokeStyle = fg; ctx.stroke(); }
      if (!faded && showLabels && (cam.k > 0.75 || n.fanIn >= 3 || n === hover || near.has(n.id))) {
        ctx.font = `${12 / Math.max(cam.k, 0.6)}px var(--vscode-font-family, sans-serif)`;
        ctx.fillStyle = fg; ctx.textAlign = 'center';
        ctx.fillText(n.label, n.x, n.y - n.r - 4 / cam.k);
      }
    }
    ctx.globalAlpha = 1;
  }

  function loop() { tick(); draw(); requestAnimationFrame(loop); }

  // ---------------- interaction ----------------
  const toWorld = (ev) => {
    const r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left - r.width / 2 - cam.x) / cam.k, y: (ev.clientY - r.top - r.height / 2 - cam.y) / cam.k };
  };
  const pick = (ev) => {
    const p = toWorld(ev);
    let best = null, bd = Infinity;
    for (const n of nodes) { const d = Math.hypot(n.x - p.x, n.y - p.y); if (d < n.r + 5 / cam.k && d < bd) { best = n; bd = d; } }
    return best;
  };
  canvas.addEventListener('mousedown', (ev) => {
    const n = pick(ev);
    if (n) { dragging = n; alpha = Math.max(alpha, 0.3); } else panning = { x: ev.clientX - cam.x, y: ev.clientY - cam.y, moved: false };
  });
  window.addEventListener('mousemove', (ev) => {
    if (dragging) { const p = toWorld(ev); dragging.x = p.x; dragging.y = p.y; dragging.moved = true; alpha = Math.max(alpha, 0.2); return; }
    if (panning) { cam.x = ev.clientX - panning.x; cam.y = ev.clientY - panning.y; panning.moved = true; return; }
    hover = pick(ev);
    canvas.style.cursor = hover ? 'pointer' : 'grab';
    const tip = $('#tip');
    if (!hover) { tip.hidden = true; return; }
    tip.hidden = false;
    tip.innerHTML = `<b>${esc(hover.id.replace(/^pkg:/, '📦 '))}</b><br>imported by ${hover.fanIn} · imports ${hover.fanOut}<br>
      instability ${hover.instability} · depth ${hover.depth}${hover.loc ? ` · ${hover.loc} lines` : ''}${hover.cycle >= 0 ? '<br><span class="bad">● in circular dependency #' + (hover.cycle + 1) + '</span>' : ''}`;
    const r = canvas.getBoundingClientRect();
    tip.style.left = `${Math.min(ev.clientX - r.left + 14, r.width - 260)}px`;
    tip.style.top = `${ev.clientY - r.top + 14}px`;
  });
  window.addEventListener('mouseup', (ev) => {
    if (dragging && !dragging.moved) select(dragging);
    if (dragging) dragging.moved = false;
    if (panning && !panning.moved && !pick(ev)) select(null);
    dragging = null; panning = null;
  });
  canvas.addEventListener('dblclick', (ev) => { const n = pick(ev); if (n) post({ type: 'open', path: n.id }); });
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = canvas.getBoundingClientRect();
    const mx = ev.clientX - r.left - r.width / 2, my = ev.clientY - r.top - r.height / 2;
    const k = Math.min(4, Math.max(0.1, cam.k * Math.exp(-ev.deltaY * 0.0015)));
    cam.x = mx - ((mx - cam.x) * k) / cam.k; cam.y = my - ((my - cam.y) * k) / cam.k; cam.k = k;
  }, { passive: false });

  function fit() {
    if (!nodes.length) return;
    const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const w = canvas.clientWidth, h = canvas.clientHeight;
    cam.k = Math.min(2, Math.max(0.1, Math.min(w / (x1 - x0 + 120), h / (y1 - y0 + 120))));
    cam.x = -((x0 + x1) / 2) * cam.k; cam.y = -((y0 + y1) / 2) * cam.k;
  }

  function select(n) {
    selected = n;
    const d = $('#detail');
    if (!n) { d.hidden = true; return; }
    const imports = edges.filter((e) => e.s === n), importers = edges.filter((e) => e.t === n);
    const item = (id, line) => `<a class="file" data-open="${esc(id)}" ${line ? `data-line="${line}"` : ''}>${esc(id.replace(/^pkg:/, '📦 '))}</a>`;
    d.hidden = false;
    d.innerHTML = `<h3>${esc(n.label)}</h3><div class="muted">${esc(n.id)}</div>
      <div class="kv"><span>imported by</span><b>${n.fanIn}</b><span>imports</span><b>${n.fanOut}</b><span>instability</span><b>${n.instability}</b><span>depth</span><b>${n.depth}</b></div>
      ${n.external ? '' : `<button data-open="${esc(n.id)}">Open file</button>`}
      <h4>Imports (${imports.length})</h4>${imports.map((e) => item(e.t.id, null)).join('') || '<div class="muted">none</div>'}
      <h4>Imported by (${importers.length})</h4>${importers.map((e) => item(e.s.id, e.line)).join('') || '<div class="muted">none</div>'}`;
    d.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function focusPath(path) {
    const n = byId.get(path);
    if (!n) return;
    select(n);
    cam.k = Math.max(cam.k, 1.1);
    cam.x = -n.x * cam.k; cam.y = -n.y * cam.k;
  }

  // ---------------- side panel ----------------
  function renderSide() {
    const s = A.stats;
    $('#stats').innerHTML = [
      ['files', s.files], ['imports', s.edges], ['packages', s.externalPackages],
      ['cycles', s.cycles, s.cycles ? 'bad' : 'good'], ['max depth', s.maxDepth], ['analysed in', `${s.ms} ms`],
    ].map(([k, v, c]) => `<div class="stat ${c || ''}"><b>${v}</b><span>${k}</span></div>`).join('');

    $('#cycles').innerHTML = A.cycles.length ? A.cycles.map((c, i) => `
      <div class="cycle"><div class="c-head"><span class="bad">#${i + 1}</span> ${c.files.length} files
        <button class="link" data-focus-cycle="${i}">show</button></div>
        ${c.edges.map((e) => `<a class="file" data-open="${esc(e.from)}" data-line="${e.line}">${esc(e.from.split('/').pop())} <span class="muted">→ ${esc(e.to.split('/').pop())} (line ${e.line})</span></a>`).join('')}
      </div>`).join('') : '<div class="good">✓ No circular imports</div>';

    $('#chain').innerHTML = A.longestChain.length > 1
      ? `<ol class="chain">${A.longestChain.map((p) => `<li><a class="file" data-open="${esc(p)}">${esc(p)}</a></li>`).join('')}</ol>`
      : '<div class="muted">No dependencies yet</div>';

    const hubs = [...A.nodes].filter((n) => !n.external).sort((a, b) => b.fanIn - a.fanIn).slice(0, 6).filter((n) => n.fanIn > 0);
    const maxIn = hubs[0]?.fanIn || 1;
    $('#hubs').innerHTML = hubs.map((n) => `<a class="hub" data-focus="${esc(n.id)}"><span>${esc(n.id)}</span><i style="width:${(n.fanIn / maxIn) * 100}%"></i><b>${n.fanIn}</b></a>`).join('') || '<div class="muted">—</div>';

    $('#orphans').innerHTML = A.orphans.length
      ? A.orphans.slice(0, 12).map((p) => `<a class="file" data-open="${esc(p)}">${esc(p)}</a>`).join('') + (A.orphans.length > 12 ? `<div class="muted">+${A.orphans.length - 12} more</div>` : '')
      : '<div class="good">✓ Every file is imported somewhere</div>';

    const by = $('#colorBy').value;
    $('#legend').innerHTML = by === 'folder'
      ? [...folderColor.entries()].slice(0, 10).map(([f, c]) => `<span><i style="background:${c}"></i>${esc(f)}</span>`).join('')
      : by === 'instability' ? '<span><i style="background:hsl(120,65%,55%)"></i>stable (0)</span><span><i style="background:hsl(0,65%,55%)"></i>unstable (1)</span>'
        : '<span><i style="background:hsl(210,70%,60%)"></i>leaf</span><span><i style="background:hsl(30,70%,60%)"></i>deep</span>';
  }

  document.body.addEventListener('click', (ev) => {
    const o = ev.target.closest('[data-open]');
    if (o) { post({ type: 'open', path: o.dataset.open, line: Number(o.dataset.line) || 1 }); if (!vscode) focusPath(o.dataset.open); return; }
    const f = ev.target.closest('[data-focus]');
    if (f) { focusPath(f.dataset.focus); return; }
    const c = ev.target.closest('[data-focus-cycle]');
    if (c) { $('#onlyCycles').checked = true; focusPath(A.cycles[Number(c.dataset.focusCycle)].files[0]); }
  });
  $('#fit').onclick = fit;
  $('#refresh').onclick = () => post({ type: 'refresh' });
  $('#colorBy').onchange = renderSide;
  $('#search').addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    const q = ev.target.value.trim().toLowerCase();
    const hit = nodes.find((n) => n.id.toLowerCase().includes(q));
    if (hit) focusPath(hit.id);
  });

  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (m.type === 'data') load(m.analysis);
    if (m.type === 'focus') setTimeout(() => focusPath(m.path), 500);
  });
  if (window.__DEPGRAPH_DATA__) load(window.__DEPGRAPH_DATA__); // browser preview mode
  loop();
})();
