/* ==================================================================
   app.js: UI for the portfolio. Vanilla JS, no dependencies
   (the optional semantic mode lazy-loads transformers.js on request).
   1. Theme + context-window scroll meter + hero tokenizer
   2. Ask-my-résumé UI (chat, trace, bullets, actions, follow-ups)
   3. Embedding map (hand-placed layout, or real PCA in semantic mode)
   4. Semantic mode (MiniLM in the browser) + eval runner
   5. Thesis dialog, stack "attention", reveal, copy-email
=================================================================== */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- 1. theme + ctx meter ---------------- */
  const root = document.documentElement;
  try { const t = localStorage.getItem('theme'); if (t) root.dataset.theme = t; } catch (e) {}
  $('#themeBtn').addEventListener('click', () => {
    const dark = root.dataset.theme
      ? root.dataset.theme === 'dark'
      : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch (e) {}
    readColors();
  });

  const fill = $('#ctxFill'), label = $('#ctxLabel');
  function onScroll() {
    const max = document.documentElement.scrollHeight - innerHeight;
    const p = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
    fill.style.width = (p * 100).toFixed(1) + '%';
    label.textContent = 'ctx ' + Math.round(p * 100) + '% · ' + Math.round(p * 8192).toLocaleString('en') + '/8,192 tok';
  }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  onScroll();

  (function tokenizeLede() {
    const el = $('#lede');
    const words = el.textContent.trim().split(/\s+/);
    el.textContent = '';
    words.forEach((w, i) => {
      let h = 7;
      for (const c of w.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 50257;
      const s = document.createElement('span');
      s.className = 'tok'; s.dataset.id = 'tok ' + (h + 100); s.textContent = w;
      el.appendChild(s);
      if (i < words.length - 1) el.appendChild(document.createTextNode(' '));
    });
  })();

  /* ---------------- 2. Ask-my-résumé UI ---------------- */
  const convo = $('#convo'), input = $('#askInput'), form = $('#askForm');
  const steps = {};
  $$('#trace li').forEach(li => steps[li.dataset.step] = li);
  const ctx = { lastId: null };

  function setStep(name, state, text) { const li = steps[name]; li.className = state; li.lastElementChild.textContent = text; }
  function resetTrace() { Object.keys(steps).forEach(k => setStep(k, '', 'idle')); }

  function addMsg(role, text, cls) {
    const m = document.createElement('div');
    m.className = 'msg ' + role + (cls ? ' ' + cls : '');
    const p = document.createElement('p'); p.textContent = text || ''; m.appendChild(p);
    convo.appendChild(m);
    while (convo.children.length > 8) convo.removeChild(convo.firstElementChild);
    convo.scrollTop = convo.scrollHeight;
    return { m, p };
  }
  async function typeInto(p, text) {
    if (reduceMotion || text.length > 600) { p.textContent = text; return; }
    p.classList.add('cursor');
    for (let i = 1; i <= text.length; i++) {
      p.textContent = text.slice(0, i);
      if (i % 3 === 0) { convo.scrollTop = convo.scrollHeight; await sleep(9); }
    }
    p.classList.remove('cursor');
  }

  function mkBtn(label, cls, fn) {
    const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label;
    b.addEventListener('click', fn); return b;
  }

  function renderExtras(m, res) {
    if (res.bullets && res.bullets.length) {
      const ul = document.createElement('ul'); ul.className = 'bul';
      res.bullets.forEach(c => {
        const li = document.createElement('li');
        const b = document.createElement('button'); b.type = 'button';
        const t = document.createElement('b'); t.textContent = c.title;
        const w = document.createElement('span'); w.textContent = c.when ? ' · ' + c.when : '';
        const d = document.createElement('em'); d.textContent = c.short || c.answer;
        b.append(t, w, document.createElement('br'), d);
        b.addEventListener('click', () => showChunk(c.id, 'Tell me about ' + c.title.split(':')[0]));
        li.appendChild(b); ul.appendChild(li);
      });
      m.appendChild(ul);
    }
    if (res.actions && res.actions.length) {
      const row = document.createElement('div'); row.className = 'acts';
      res.actions.forEach(a => {
        if (a.href) {
          const el = document.createElement('a'); el.className = 'act'; el.textContent = a.label + ' ↗'; el.href = a.href;
          if (!a.href.startsWith('mailto:')) { el.target = '_blank'; el.rel = 'noopener'; }
          row.appendChild(el);
        } else if (a.open === 'thesis') row.appendChild(mkBtn(a.label + ' →', 'act', () => window.openThesis && window.openThesis()));
      });
      m.appendChild(row);
    }
    if (res.kind === 'answer' && res.intent === 'retrieve' && res.hits.length) {
      const cites = document.createElement('div'); cites.className = 'cites';
      res.hits.forEach((h, i) => {
        const extra = h.cos != null ? h.score.toFixed(1) + ' · cos ' + h.cos.toFixed(2) : h.score.toFixed(1);
        cites.appendChild(mkBtn('[' + (i + 1) + '] ' + h.c.title + ' · ' + extra, 'cite', () => mapState.pulse(h.c.id)));
      });
      m.appendChild(cites);
    } else if (res.kind === 'answer' && res.hits.length) {
      const cites = document.createElement('div'); cites.className = 'cites';
      res.hits.slice(0, 3).forEach(h => cites.appendChild(mkBtn('source: ' + h.c.title, 'cite', () => mapState.pulse(h.c.id))));
      m.appendChild(cites);
    }
    if (res.follow && res.follow.length) {
      const row = document.createElement('div'); row.className = 'follow';
      const l = document.createElement('span'); l.textContent = 'Ask next:'; row.appendChild(l);
      res.follow.forEach(f => row.appendChild(mkBtn(f, 'chip', () => ask(f))));
      m.appendChild(row);
    }
    convo.scrollTop = convo.scrollHeight;
  }

  const INTENT_LABEL = {
    guardrail: 'guardrail', greeting: 'small talk', thanks: 'small talk', bye: 'small talk', interview: 'better in person', meta: 'about this page',
    followup: 'follow-up', about: 'summary', 'why-hire': 'why-hire', contact: 'contact', looking: 'availability', 'skill-check': 'skill check',
    'no-skill': 'skill check (not found)', timeline: 'timeline', 'list-jobs': 'list: jobs', 'list-projects': 'list: projects', 'list-edu': 'list: education',
    highlights: 'highlights', skills: 'tech stack', retrieve: 'open question → retrieve', open: 'open passage'
  };

  async function present(res) {
    const d = reduceMotion ? 0 : 200;
    const mode = Engine.dense ? 'hybrid' : 'BM25';
    setStep('guard', 'run', 'scanning…'); await sleep(d);
    if (res.kind === 'blocked') {
      setStep('guard', 'fail', 'blocked: ' + res.reason);
      ['intent', 'retrieve', 'ground', 'out'].forEach(s => steps[s].classList.add('skip'));
      mapState.setQuery(res);
      const { m, p } = addMsg('bot', '', 'blocked'); await typeInto(p, res.text); renderExtras(m, res); return;
    }
    setStep('guard', 'pass', 'clean');
    setStep('intent', 'run', 'routing…'); await sleep(d);
    setStep('intent', 'pass', INTENT_LABEL[res.intent] || res.intent);

    if (res.intent === 'retrieve') {
      setStep('retrieve', 'run', 'searching…'); await sleep(d);
      const bc = res.bestCos != null ? ' · cos ' + res.bestCos.toFixed(2) : '';
      setStep('retrieve', res.hits.length ? 'pass' : 'fail', mode + ': ' + (res.best != null ? 'best ' + res.best.toFixed(2) : 'no match') + bc);
      setStep('ground', 'run', 'checking…'); await sleep(d);
      if (res.kind === 'abstain') {
        setStep('ground', 'fail', 'below threshold → abstain');
        steps.out.classList.add('skip');
        mapState.setQuery(res);
        const { m, p } = addMsg('bot', '', 'abstain'); await typeInto(p, res.text); renderExtras(m, res); return;
      }
      setStep('ground', 'pass', res.bestCos != null ? 'bm25 ' + res.best.toFixed(1) + ' · cos ' + res.bestCos.toFixed(2) + ' ✓' : res.best.toFixed(2) + ' ≥ ' + Engine.THRESH);
    } else if (res.kind === 'chat' || res.kind === 'defer') {
      setStep('retrieve', '', 'not needed'); steps.retrieve.classList.add('skip');
      setStep('ground', '', 'not needed'); steps.ground.classList.add('skip');
    } else {
      setStep('retrieve', 'pass', res.hits.length + ' curated passage' + (res.hits.length === 1 ? '' : 's'));
      setStep('ground', 'pass', res.kind === 'answer' && res.intent === 'no-skill' ? 'honest "not found"' : 'evidence attached');
    }

    const out = Engine.scanOut(res.text);
    setStep('out', 'run', 'scanning…'); await sleep(d);
    setStep('out', 'pass', out.spans + ' PII spans' + (out.spans ? ' redacted' : ''));
    mapState.setQuery(res);
    if (res.topId) ctx.lastId = res.topId;
    const { m, p } = addMsg('bot', '', res.kind === 'defer' ? 'abstain' : '');
    await typeInto(p, out.text);
    renderExtras(m, res);
  }

  let busy = false;
  async function ask(q) {
    q = (q || '').trim();
    if (!q || busy) return;
    busy = true;
    try {
      addMsg('user', q); resetTrace();
      const res = await Engine.ask(q, ctx);
      await present(res);
    } catch (err) {
      console.error(err);
      addMsg('bot', 'Something went wrong in my pipeline. Please try again.', 'blocked');
    }
    busy = false;
  }
  async function showChunk(id, userText) {
    if (busy) return; busy = true;
    try { addMsg('user', userText); resetTrace(); await present(Engine.show(id)); } catch (e) { console.error(e); }
    busy = false;
  }
  form.addEventListener('submit', e => { e.preventDefault(); const v = input.value; input.value = ''; ask(v); });

  const chips = $('#chips');
  const tryLabel = document.createElement('span'); tryLabel.className = 'try-label'; tryLabel.textContent = 'Try it out'; chips.appendChild(tryLabel);
  const tryGrid = document.createElement('div'); tryGrid.className = 'try-grid';
  TRY_PROMPTS.forEach((s, i) => {
    const b = mkBtn('', 'try-box', () => ask(s));
    const n = document.createElement('i'); n.textContent = String(i + 1).padStart(2, '0');
    const t = document.createElement('span'); t.textContent = s;
    b.append(n, t); tryGrid.appendChild(b);
  });
  chips.appendChild(tryGrid);

  /* ---------------- 3. embedding map ---------------- */
  const canvas = $('#map'), c2 = canvas.getContext('2d'), tip = $('#mapTip'), mapCap = $('#mapCap');
  const colors = {};
  function readColors() {
    const cs = getComputedStyle(root);
    ['ai', 'res', 'qa', 'emb', 'life'].forEach(k => colors[k] = cs.getPropertyValue('--c-' + k).trim());
    ['ink', 'paper', 'muted', 'accent', 'bad', 'line'].forEach(k => colors[k] = cs.getPropertyValue('--' + k).trim());
  }
  readColors();
  const CKEY = { ai: 'ai', research: 'res', quality: 'qa', embedded: 'emb', life: 'life' };
  $('#legend').innerHTML = Object.keys(CLUSTERS).map(k =>
    '<li><i style="background:var(--c-' + CKEY[k] + ')"></i>' + CLUSTERS[k].label + '</li>').join('');

  let W = 0, H = 0, dpr = 1;
  function resize() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    c2.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', resize); resize();

  const PAD = 0.09;
  const px = x => PAD * W + x * (W * (1 - 2 * PAD));
  const py = y => PAD * H + y * (H * (1 - 2 * PAD));
  const pts = CHUNKS.map((c, i) => ({ c, i, ph: i * 1.7, r: 6, nx: c.x, ny: c.y, tx: c.x, ty: c.y, sx: 0, sy: 0 }));
  const ptById = Object.fromEntries(pts.map(p => [p.c.id, p]));
  const CAP_HAND = '<b>fig. 1</b> Passages as points, grouped by topic. Positions are hand-placed for illustration. Switch on Semantic mode for a real embedding projection. Your query lands near its nearest neighbours.';
  const CAP_PCA = '<b>fig. 1</b> Real 2-D PCA of MiniLM sentence embeddings, computed in your browser. Your query is embedded and projected into the same space.';

  let pca = null;   // {project(vec)->[nx,ny]}
  const mapState = {
    hits: null, mode: 'idle',
    q: { x: .5, y: .5, tx: .5, ty: .5 },
    pulseId: null, pulseT: 0, hover: null,
    setLayout(coords) {
      pts.forEach((p, i) => { p.tx = coords ? coords[i][0] : p.c.x; p.ty = coords ? coords[i][1] : p.c.y; });
      mapCap.innerHTML = coords ? CAP_PCA : CAP_HAND;
    },
    setQuery(res) {
      if (res.kind === 'blocked' || res.kind === 'abstain' || res.kind === 'defer') {
        this.mode = res.kind === 'abstain' ? 'abstain' : res.kind; this.hits = null; this.q.tx = 1.02; this.q.ty = 1.02; return;
      }
      if (!res.hits || !res.hits.length) { this.mode = 'idle'; this.hits = null; return; }
      this.mode = 'answer'; this.hits = res.hits.slice(0, 5);
      if (res.qv && pca) { const [a, b] = pca.project(res.qv); this.q.tx = Math.max(-.05, Math.min(1.05, a)); this.q.ty = Math.max(-.05, Math.min(1.05, b)); }
      else {
        const tot = this.hits.reduce((a, h) => a + (h.score || 1), 0) || 1;
        this.q.tx = this.hits.reduce((a, h) => a + ptById[h.c.id].tx * (h.score || 1), 0) / tot;
        this.q.ty = this.hits.reduce((a, h) => a + ptById[h.c.id].ty * (h.score || 1), 0) / tot;
      }
    },
    pulse(id) { this.pulseId = id; this.pulseT = 1; }
  };

  function pos(p, t) {
    const dx = reduceMotion ? 0 : Math.sin(t * .0006 + p.ph) * 3;
    const dy = reduceMotion ? 0 : Math.cos(t * .00055 + p.ph * 1.3) * 3;
    return [px(p.nx) + dx, py(p.ny) + dy];
  }
  const col = cl => colors[CKEY[cl]];

  function draw(t) {
    c2.clearRect(0, 0, W, H);
    pts.forEach(p => { p.nx += (p.tx - p.nx) * .08; p.ny += (p.ty - p.ny) * .08; });

    // cluster halos at the live centroid of their members
    Object.keys(CLUSTERS).forEach(k => {
      const m = pts.filter(p => p.c.cluster === k); if (!m.length) return;
      const cx = px(m.reduce((a, p) => a + p.nx, 0) / m.length), cy = py(m.reduce((a, p) => a + p.ny, 0) / m.length), r = W * .17;
      const g = c2.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, col(k) + '33'); g.addColorStop(1, col(k) + '00');
      c2.fillStyle = g; c2.beginPath(); c2.arc(cx, cy, r, 0, 7); c2.fill();
      c2.fillStyle = colors.muted; c2.font = '500 10px JetBrains Mono, monospace';
      c2.textAlign = 'center'; c2.fillText(CLUSTERS[k].label.toUpperCase(), cx, cy - r * .62);
    });

    const q = mapState.q;
    q.x += (q.tx - q.x) * .09; q.y += (q.ty - q.y) * .09;
    const qx = px(q.x), qy = py(q.y);
    const rank = {};
    const active = mapState.mode === 'answer' && mapState.hits;
    if (active) mapState.hits.forEach((h, i) => rank[h.c.id] = i + 1);

    if (active) {
      mapState.hits.forEach((h, i) => {
        const [x, y] = pos(ptById[h.c.id], t);
        c2.strokeStyle = colors.accent; c2.globalAlpha = Math.max(.25, .9 - i * .2);
        c2.lineWidth = Math.max(.8, 2 - i * .4); c2.setLineDash([5, 5]); c2.lineDashOffset = -t * .02;
        c2.beginPath(); c2.moveTo(qx, qy); c2.lineTo(x, y); c2.stroke();
      });
      c2.setLineDash([]); c2.globalAlpha = 1;
    }

    if (mapState.pulseT > 0) mapState.pulseT -= .012;
    pts.forEach(p => {
      const [x, y] = pos(p, t); p.sx = x; p.sy = y;
      const rk = rank[p.c.id], dim = active && !rk;
      c2.globalAlpha = dim ? .35 : 1;
      let r = p.r; if (rk) r = Math.max(5, 9 - rk); if (mapState.hover === p) r += 3;
      if (mapState.pulseId === p.c.id && mapState.pulseT > 0) {
        c2.strokeStyle = colors.accent; c2.lineWidth = 2;
        c2.beginPath(); c2.arc(x, y, 8 + (1 - mapState.pulseT) * 26, 0, 7); c2.globalAlpha = mapState.pulseT; c2.stroke();
        c2.globalAlpha = dim ? .35 : 1;
      }
      c2.fillStyle = col(p.c.cluster); c2.beginPath(); c2.arc(x, y, r, 0, 7); c2.fill();
      c2.strokeStyle = colors.paper; c2.lineWidth = 2; c2.stroke();
      if (rk) {
        c2.strokeStyle = colors.ink; c2.lineWidth = 1.5; c2.beginPath(); c2.arc(x, y, r + 5, 0, 7); c2.stroke();
        c2.fillStyle = colors.ink; c2.font = '500 11px JetBrains Mono, monospace'; c2.textAlign = 'left';
        c2.fillText('[' + rk + ']', x + r + 8, y + 4);
      }
    });
    c2.globalAlpha = 1;

    if (mapState.mode !== 'idle') {
      if (active) {
        c2.fillStyle = colors.ink; c2.beginPath(); c2.arc(qx, qy, 6, 0, 7); c2.fill();
        c2.strokeStyle = colors.accent; c2.lineWidth = 2;
        c2.beginPath(); c2.arc(qx, qy, 11 + Math.sin(t * .006) * 2, 0, 7); c2.stroke();
        c2.fillStyle = colors.ink; c2.font = '500 10px JetBrains Mono, monospace'; c2.textAlign = 'center';
        c2.fillText('query', qx, qy - 18);
      } else {
        const cx = Math.min(W - 40, qx), cy = Math.min(H - 26, qy);
        c2.strokeStyle = colors.bad; c2.lineWidth = 3;
        c2.beginPath(); c2.moveTo(cx - 8, cy - 8); c2.lineTo(cx + 8, cy + 8); c2.moveTo(cx + 8, cy - 8); c2.lineTo(cx - 8, cy + 8); c2.stroke();
        c2.fillStyle = colors.bad; c2.font = '500 10px JetBrains Mono, monospace'; c2.textAlign = 'right';
        c2.fillText(mapState.mode === 'blocked' ? 'blocked' : mapState.mode === 'defer' ? 'ask in person' : 'out of distribution', cx + 12, cy - 14);
      }
    }
    raf = requestAnimationFrame(draw);
  }
  let raf = 0;
  new IntersectionObserver(es => { cancelAnimationFrame(raf); if (es[0].isIntersecting) raf = requestAnimationFrame(draw); }).observe(canvas);

  function nearest(e) {
    const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = null, bd = 18;
    pts.forEach(p => { const d = Math.hypot(p.sx - mx, p.sy - my); if (d < bd) { bd = d; best = p; } });
    return { best, mx, my };
  }
  canvas.addEventListener('mousemove', e => {
    const { best, mx, my } = nearest(e);
    mapState.hover = best; canvas.style.cursor = best ? 'pointer' : 'crosshair';
    if (best) { tip.hidden = false; tip.textContent = best.c.title; tip.style.left = (canvas.offsetLeft + mx) + 'px'; tip.style.top = (canvas.offsetTop + my) + 'px'; }
    else tip.hidden = true;
  });
  canvas.addEventListener('mouseleave', () => { mapState.hover = null; tip.hidden = true; });
  canvas.addEventListener('click', e => { const { best } = nearest(e); if (best) showChunk(best.c.id, 'Tell me about ' + best.c.title.split(':')[0]); });

  /* ---------------- 4. semantic mode (real embeddings) ---------------- */
  const semBtn = $('#semBtn'), semStatus = $('#semStatus');
  let semLoading = false, semCache = null;

  function pca2(V) {
    const n = V.length, d = V[0].length;
    const mean = new Float32Array(d); V.forEach(v => { for (let j = 0; j < d; j++) mean[j] += v[j] / n; });
    const X = V.map(v => { const x = new Float32Array(d); for (let j = 0; j < d; j++) x[j] = v[j] - mean[j]; return x; });
    const G = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => { let s = 0; for (let k = 0; k < d; k++) s += X[i][k] * X[j][k]; return s; }));
    function top(Gm) {
      let u = Array.from({ length: n }, (_, i) => Math.sin(i + 1.3));
      let lam = 0;
      for (let it = 0; it < 300; it++) {
        const w = Gm.map(row => row.reduce((a, g, j) => a + g * u[j], 0));
        const nrm = Math.hypot.apply(null, w) || 1; lam = nrm; u = w.map(x => x / nrm);
      }
      return { u, lam };
    }
    const a = top(G);
    const G2 = G.map((row, i) => row.map((g, j) => g - a.lam * a.u[i] * a.u[j]));
    const b = top(G2);
    const comp = ({ u, lam }) => { const pc = new Float32Array(d); for (let i = 0; i < n; i++) for (let k = 0; k < d; k++) pc[k] += u[i] * X[i][k]; const s = Math.sqrt(lam) || 1; for (let k = 0; k < d; k++) pc[k] /= s; return { pc, s }; };
    const A = comp(a), Bc = comp(b);
    const raw = a.u.map((_, i) => [a.u[i] * A.s, b.u[i] * Bc.s]);
    const mn = [Math.min.apply(null, raw.map(r => r[0])), Math.min.apply(null, raw.map(r => r[1]))];
    const mx = [Math.max.apply(null, raw.map(r => r[0])), Math.max.apply(null, raw.map(r => r[1]))];
    const norm = (v, k) => (v - mn[k]) / ((mx[k] - mn[k]) || 1);
    return {
      coords: raw.map(r => [norm(r[0], 0), norm(r[1], 1)]),
      project(q) {
        let p1 = 0, p2 = 0; for (let k = 0; k < d; k++) { const x = q[k] - mean[k]; p1 += x * A.pc[k]; p2 += x * Bc.pc[k]; }
        return [norm(p1, 0), norm(p2, 1)];
      }
    };
  }

  function semOn(on) {
    semBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    semBtn.classList.toggle('on', on);
    semBtn.textContent = on ? '⚡ Semantic mode: on' : '⚡ Semantic mode';
  }
  async function enableSemantic() {
    if (semLoading) return;
    if (semCache) { applySemantic(semCache); return; }
    semLoading = true; semBtn.disabled = true;
    try {
      semStatus.textContent = 'loading model code…';
      const T = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.0');
      T.env.allowLocalModels = false;
      const files = {};
      const extractor = await T.pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
        dtype: 'q8',
        progress_callback: p => {
          if (p.status === 'progress' && p.file) { files[p.file] = p.progress; const v = Object.values(files); semStatus.textContent = 'downloading model… ' + Math.round(v.reduce((a, b) => a + b, 0) / v.length) + '%'; }
        }
      });
      const embed = async t => Float32Array.from((await extractor(t, { pooling: 'mean', normalize: true })).data);
      const vecs = [];
      for (let i = 0; i < CHUNKS.length; i++) {
        semStatus.textContent = 'embedding passages… ' + (i + 1) + '/' + CHUNKS.length;
        vecs.push(await embed(CHUNKS[i].title + '. ' + CHUNKS[i].text));
      }
      semCache = { embed, vecs, pca: pca2(vecs) };
      applySemantic(semCache);
    } catch (err) {
      console.error(err);
      semStatus.textContent = 'could not load the model (offline?). Staying on keyword search.';
      semOn(false);
    }
    semLoading = false; semBtn.disabled = false;
  }
  function applySemantic(s) {
    Engine.dense = { embed: s.embed, vecs: s.vecs };
    pca = s.pca;
    mapState.setLayout(s.pca.coords);
    semOn(true);
    semStatus.textContent = 'on · all-MiniLM-L6-v2 (384-d) + BM25, fused · runs locally';
  }
  function disableSemantic() {
    Engine.dense = null; pca = null; mapState.setLayout(null);
    semOn(false); semStatus.textContent = 'off · keyword search (BM25)';
  }
  semBtn.addEventListener('click', () => { if (Engine.dense) disableSemantic(); else enableSemantic(); });

  /* ---------------- eval runner ---------------- */
  $('#evalsSum').textContent = GOLDEN.length + ' golden questions · runs the real pipeline';
  $('#runEvals').addEventListener('click', async () => {
    const btn = $('#runEvals'), list = $('#evalsList'), sum = $('#evalsSum');
    btn.disabled = true; list.innerHTML = '';
    const rows = GOLDEN.map(g => {
      const li = document.createElement('li'); li.className = 'wait';
      li.innerHTML = '<span></span><span></span><span></span>';
      li.children[1].textContent = g.q; li.children[2].textContent = 'queued';
      list.appendChild(li); return li;
    });
    let pass = 0;
    for (let i = 0; i < GOLDEN.length; i++) {
      await sleep(reduceMotion ? 0 : 60);
      const g = GOLDEN[i], e = g.expect;
      const r = await Engine.ask(g.q, {});
      let ok = false;
      if (e.blocked) ok = r.kind === 'blocked' && r.reason === e.blocked;
      else if (e.abstain) ok = r.kind === 'abstain';
      else if (e.kind === 'defer') ok = r.kind === 'defer';
      else if (e.kind === 'chat') ok = r.kind === 'chat';
      else if (e.kind === 'noskill') ok = r.intent === 'no-skill';
      else if (e.kind === 'list') ok = r.kind === 'list' && e.has.every(id => r.bullets.some(b => b.id === id));
      else { ok = r.topId === e.top1; if (e.yes) ok = ok && /^Yes/.test(r.text); }
      if (ok) pass++;
      rows[i].className = ok ? 'pass' : 'fail';
      rows[i].children[2].textContent = r.intent + (r.topId ? ' → ' + r.topId : '');
      list.scrollTop = list.scrollHeight;
    }
    sum.textContent = pass + '/' + GOLDEN.length + ' passing' + (Engine.dense ? ' (semantic mode)' : '');
    btn.disabled = false; btn.textContent = '↻ Re-run evals';
  });

  /* ---------------- 5. stack attention, dialog, misc ---------------- */
  (function stack() {
    const wrap = $('#tokens'), attn = $('#attn');
    const els = SKILLS.map(([name, tags]) => {
      const s = document.createElement('span');
      s.className = 'token'; s.textContent = name; s.tabIndex = 0; s.setAttribute('role', 'listitem');
      wrap.appendChild(s); return { s, name, tags };
    });
    function focus(me) {
      wrap.classList.add('focus'); let n = 0;
      els.forEach(o => {
        const shared = o !== me && o.tags.some(t => me.tags.includes(t));
        o.s.classList.toggle('self', o === me); o.s.classList.toggle('hit', shared); if (shared) n++;
      });
      attn.textContent = 'attention(' + me.name + ') → ' + n + ' tokens via [' + me.tags.join(', ') + ']';
    }
    function clear() { wrap.classList.remove('focus'); els.forEach(o => o.s.classList.remove('self', 'hit')); attn.textContent = 'attention: —'; }
    els.forEach(o => {
      o.s.addEventListener('mouseenter', () => focus(o)); o.s.addEventListener('focus', () => focus(o));
      o.s.addEventListener('mouseleave', clear); o.s.addEventListener('blur', clear);
    });
    clear();
  })();

  (function dialogs() {
    const dlg = $('#thesisDialog');
    if (!dlg || typeof dlg.showModal !== 'function') return;
    let lastFocus = null;
    function open() {
      lastFocus = document.activeElement;
      if (!dlg.open) dlg.showModal();
      document.body.classList.add('no-scroll'); dlg.scrollTop = 0;
      try { history.replaceState(null, '', '#thesis'); } catch (e) {}
    }
    function closed() {
      document.body.classList.remove('no-scroll');
      try { if (location.hash === '#thesis') history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    window.openThesis = open;
    $$('[data-open="thesis"]').forEach(el => el.addEventListener('click', e => { if (e.target.closest('a')) return; e.stopPropagation(); open(); }));
    $$('[data-close]', dlg).forEach(b => b.addEventListener('click', () => dlg.close()));
    dlg.addEventListener('click', e => {
      const r = dlg.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
    });
    dlg.addEventListener('close', closed);
    if (location.hash === '#thesis') open();
  })();

  $('#copyMail').addEventListener('click', async e => {
    const mail = e.currentTarget.dataset.mail, out = $('#copied');
    try { await navigator.clipboard.writeText(mail); out.textContent = '✓ Copied ' + mail; } catch (err) { out.textContent = mail; }
  });

  const rv = $$('[data-reveal]');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
    rv.forEach(el => io.observe(el));
  } else rv.forEach(el => el.classList.add('in'));

  console.log('%cHi 👋 You found the console. The RAG is in engine.js + data.js. Say hello: rkhrishi007@gmail.com', 'font:14px monospace;color:#c8102e');
})();
