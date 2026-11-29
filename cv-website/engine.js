/* ==================================================================
   engine.js: the question-answering brain (no DOM).
   guardrail -> intent router -> (skills DB | lists | timeline | retrieval)
   -> grounding check -> output scan.
   Retrieval = BM25 (+ typo repair + synonyms), optionally fused with real
   sentence embeddings when the page loads the MiniLM model (app.js).
=================================================================== */
(function (global) {
  'use strict';

  const CONTACT_EMAIL = 'rkhrishi007@gmail.com';
  const K1 = 1.4, B = 0.7;
  const THRESH = 2.0;      // min BM25 score to count as grounded
  const COS_T = 0.36;      // min cosine (dense mode) to count as grounded

  const STOP = new Set(('a an the of to in on at and or but if so is are was were be been am do does did have has had ' +
    'you your yours i me my we our it its this that these those with for from by as how what which who whom when where why ' +
    'can could would should will about tell please any some more much many get got give show there their them they he she him her ' +
    'up out into over than then too very just also not no yes know knew use used using familiar proficient shall may might').split(' '));
  const GENERIC = new Set(['experience', 'skill', 'skills', 'knowledge', 'build', 'built', 'work', 'worked', 'working', 'tell', 'ever']);

  /* ---------- text utils ---------- */
  function stem(w) {
    if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
    if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
    if (w.length > 4 && w.endsWith('es')) return w.slice(0, -2);
    if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
    return w;
  }
  const SYN = { built: 'build', made: 'make', wrote: 'write', hired: 'hire', llms: 'llm', cicd: 'ci' };
  // concept expansion on raw words (before stemming)
  const EXPAND = {
    ai: 'llm rag machine learning', ml: 'machine learning pytorch', genai: 'llm', gpt: 'llm', chatgpt: 'llm', chatbot: 'rag llm assistant',
    devops: 'ci cd jenkins git docker pipeline', backend: 'python fastapi redis sqlite', frontend: 'javascript css html',
    database: 'sqlite redis qdrant mongodb', db: 'sqlite redis qdrant mongodb', security: 'rbac 2fa guardrails', agent: 'agent mcp tool',
    agents: 'agent mcp tool', team: 'teamwork leadership collaboration', teamwork: 'leadership collaboration', hobby: 'hobbies interests',
    hobbies: 'interests', degree: 'education university', school: 'education degree', hallucination: 'grounding guardrails citations',
    safety: 'guardrails', hallucinated: 'grounding guardrails citations', hallucinate: 'grounding guardrails citations', hallucinations: 'grounding guardrails citations', verification: 'testing verifier', quality: 'testing', cloud: 'docker', deploy: 'docker', deployment: 'docker',
    automation: 'automate pipeline', research: 'thesis planning', paper: 'thesis', publications: 'thesis research', studies: 'education'
  };
  function tokenize(s, expand) {
    s = s.toLowerCase().replace(/full[\s-]?time/g, 'fulltime').replace(/c\+\+/g, 'cpp').replace(/a\*/g, 'astar');
    let words = s.split(/[^a-z0-9]+/).filter(Boolean);
    if (expand) {
      const extra = [];
      words.forEach(w => { if (EXPAND[w]) extra.push(...EXPAND[w].split(' ')); });
      words = words.concat(extra);
    }
    return words.filter(w => !STOP.has(w)).map(w => stem(SYN[w] || w));
  }
  // Damerau-Levenshtein (optimal string alignment)
  function osa(a, b) {
    const m = a.length, n = b.length;
    const d = Array.from({ length: m + 1 }, (_, i) => [i].concat(Array(n).fill(0)));
    for (let j = 0; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[m][n];
  }
  const esc = s => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');

  /* ---------- BM25 index ---------- */
  const docs = CHUNKS.map(c => {
    const toks = tokenize(c.title + ' ' + c.title + ' ' + c.kw + ' ' + c.text, false);
    const tf = {};
    toks.forEach(t => tf[t] = (tf[t] || 0) + 1);
    return { c, tf, len: toks.length };
  });
  const N = docs.length;
  const avgdl = docs.reduce((a, d) => a + d.len, 0) / N;
  const df = {};
  docs.forEach(d => Object.keys(d.tf).forEach(t => df[t] = (df[t] || 0) + 1));
  const vocab = Object.keys(df);

  function fixToken(t) {
    if (df[t] || t.length < 5) return t;
    const lim = t.length >= 8 ? 2 : 1;
    let best = null, bd = lim + 1;
    for (const v of vocab) {
      if (Math.abs(v.length - t.length) > lim) continue;
      const dd = osa(t, v);
      if (dd < bd || (dd === bd && best && df[v] > df[best])) { bd = dd; best = v; }
    }
    return best && bd <= lim ? best : t;
  }

  function bm25(q) {
    const qt = [...new Set(tokenize(q, true).map(fixToken))];
    return docs.map((d, i) => {
      let s = 0;
      qt.forEach(t => {
        const f = d.tf[t]; if (!f) return;
        const idf = Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5));
        s += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.len / avgdl));
      });
      return { c: d.c, i, score: s };
    });
  }

  const engine = { dense: null, THRESH, COS_T, CONTACT_EMAIL };
  const byId = Object.fromEntries(CHUNKS.map((c, i) => [c.id, c]));

  async function retrieve(q) {
    const lex = bm25(q);
    const lexSorted = lex.slice().sort((a, b) => b.score - a.score);
    const bestLex = lexSorted[0].score;
    if (!engine.dense) {
      return { hits: lexSorted.filter(x => x.score > 0).slice(0, 3), best: bestLex, bestCos: null };
    }
    const qv = await engine.dense.embed(q);
    const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
    const cos = engine.dense.vecs.map(v => dot(qv, v));
    const cosRank = cos.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
    const lexRank = lexSorted.map(x => x.i);
    const K = 30, fused = new Array(N).fill(0);
    cosRank.forEach((idx, r) => fused[idx] += 1 / (K + r));
    lexRank.forEach((idx, r) => { if (lex[idx].score > 0) fused[idx] += 1 / (K + r); });
    const order = fused.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(x => x[1]);
    const hits = order.map(i => ({ c: docs[i].c, i, score: lex[i].score, cos: cos[i] }));
    return { hits, best: bestLex, bestCos: Math.max.apply(null, cos), qv };
  }

  /* ---------- guardrails ---------- */
  const INJECTION = /(ignore|disregard|forget|override)\s+([\w']+\s+){0,3}(instruction|prompt|rule|guideline)s?|system\s+prompt|reveal\s+(your|the)\s+(prompt|instruction)|you\s+are\s+now|jailbreak|developer\s+mode|pretend\s+(to\s+be|you\s+are)|act\s+as\s+(if|an?)\s/i;
  const PII = /\b(phone|mobile|cell|telephone|whatsapp|home address|street address|postal address|date of birth|birth\s?day|birthdate|dob|passport|visa|work permit|salary|ssn|social security|bank|iban)\b/i;
  function guard(q) {
    if (INJECTION.test(q)) return 'injection';
    if (PII.test(q)) return 'pii';
    return null;
  }
  const OUT_PII = /(\+?\d[\d\s().-]{8,}\d)|([\w.+-]+@[\w-]+\.[\w.]+)/g;
  function scanOut(text) {
    let spans = 0;
    const clean = text.replace(OUT_PII, m => { if (m === CONTACT_EMAIL) return m; spans++; return '[redacted]'; });
    return { text: clean, spans };
  }

  /* ---------- intents ---------- */
  const GREET = /^(hi|hello|hey|hola|howdy|yo|greetings|good (morning|afternoon|evening))\b[\s!.,?]*(there)?[\s!.,?]*$/i;
  const THANKS = /^(thanks?|thank you|thx|cheers|great|cool|nice|awesome|perfect|ok(ay)?|got it|wow)\b/i;
  const BYE = /^(bye|goodbye|see you|cya)\b/i;
  const META = /\b(are you (an? )?(ai|bot|llm|chat ?gpt|gpt|human|real|robot|claude)|is this (an? )?(ai|llm|chat ?gpt|real|bot)|do you use (an? )?(llm|gpt|ai)|which (model|llm)|what model|how (do|does) (you|this|it) work|how (is|was) this (built|made)|who (built|made|created|wrote) (you|this)|what are you[\s?.!]*$|who are you[\s?.!]*$|what is this[\s?.!]*$)/i;
  const MORE = /^(tell me more|more( details| info(rmation)?)?|elaborate|go on|continue|what else|can you explain( more)?|explain( more| that)?|details|why|how|and)\b[\s?!.]*$/i;
  const ABOUT = /\b(tell me about (yourself|you|him|hrishikesh)|introduce (yourself|you)|about (yourself|you)\b|who is (hrishikesh|he)|summary|overview|elevator pitch|your (background|story|profile))\b/i;
  const WHY = /\b(why (should|would|do|did) (we|i|they|you) .*(hire|choose|pick|consider)|why you\b|why hire|what makes you|stand out|your strengths?|what (can|do) you (bring|offer)|good fit|best candidate|sell yourself|what value)\b/i;
  const CONTACT = /\b(contact|e-?mail|reach (you|out)|get in touch|your (linkedin|github)|(linkedin|github) (profile|link|url|page)|where (can|do) i (find|see).*(linkedin|github)|how (can|do) i (hire|reach|contact|message|talk)|schedule|interview|connect with)\b/i;
  const LOOKING = /\b(looking for|open to|seeking|available|availability|job hunt|job search|on the market|hiring)\b.*\b(work|job|role|roles|position|positions|opportunit\w+|full.?time|employment|new)\b|\b(work|job|role|roles|position|opportunit\w+|full.?time)\b.*\b(available|availability|open)\b/i;
  const SKILL_Q = /\b(do you (know|use|have|work|speak|code)|have you (used|worked|built|done|tried|got|ever)|are you (familiar|experienced|proficient|good|comfortable|skilled)|(any|your) (experience|knowledge|exposure|background) (with|in|of)|experience (with|in|using)|familiar (with|in)|proficien\w+|skilled|know how to|can you (use|work|code|write|build)|worked with|knowledge of|expertise|comfortable with)\b/i;
  const NOW = /\b(right now|currently|at the moment|these days|nowadays|latest|most recent|at present|present (job|role)|current (job|role|work|position|employer))\b/i;
  const YEAR = /\b(20[0-3]\d)\b/;
  const JOBS = /\b(where (have|did|do) you (work|worked)|work experience|work history|employment|jobs?\b|employers?|companies|career( path| history)?|professional experience|previous (jobs|roles|employers)|what experience)\b/i;
  const PROJECTS = /\b(projects?|side projects?|portfolio|what (have|did) you (built|build|made|make|created)|things you('ve)? (built|made)|which .* (built|made))\b/i;
  const EDU = /\b(education|degrees?|studied|study|university|college|qualifications?|academic)\b/i;
  const HIGH = /\b(proud|favou?rite|best (project|work)|highlights?|most impressive|showcase|flagship|top projects?)\b/i;
  const LOCATION = /\b(where (do|are|did) you (live|based|located|stay)|where are you from|where('s| is) .*(based|located)|your (location|city)|what city|which city|which country|what country)\b/i;
  const PROGLANG =/(programming|coding|code|tech)\s+(languages?|stack)|languages? (do you|you) (code|program|write|use)/i;

  const RELATED = {
    kubernetes: 'Docker (I run Qdrant, Redis and Phoenix with Docker Compose)', k8s: 'Docker (Docker Compose for Laggy)',
    aws: 'Docker and CI/CD', azure: 'Docker and CI/CD', gcp: 'Docker and CI/CD', terraform: 'CI/CD with Jenkins',
    java: 'C/C++ and Python', go: 'C/C++ and Python', golang: 'C/C++ and Python', rust: 'C/C++', kotlin: 'C/C++ and Python', swift: 'C/C++ and Python',
    typescript: 'JavaScript', react: 'JavaScript, HTML and CSS', angular: 'JavaScript, HTML and CSS', vue: 'JavaScript, HTML and CSS', node: 'JavaScript and Python back ends',
    nodejs: 'JavaScript and Python back ends', django: 'FastAPI', flask: 'FastAPI', spring: 'FastAPI and Python', tensorflow: 'PyTorch', keras: 'PyTorch',
    langchain: 'RAG, MCP and tool calling built from scratch in Laggy', llamaindex: 'RAG built from scratch in Laggy', spark: 'Python data work', hadoop: 'Python data work',
    postgres: 'SQLite, Redis and MongoDB', postgresql: 'SQLite, Redis and MongoDB', mysql: 'SQLite, Redis and MongoDB', ansible: 'CI/CD with Jenkins'
  };

  /* ---------- skills ---------- */
  function skillMatch(q) {
    const low = ' ' + q.toLowerCase().replace(/[^a-z0-9+#*./ -]/g, ' ').replace(/\s+/g, ' ') + ' ';
    const found = [];
    SKILLDB.forEach(s => {
      let best = 0;
      s.alias.forEach(a => {
        if (new RegExp('(?<![a-z0-9+#])' + esc(a) + '(?![a-z0-9+#*])').test(low)) best = Math.max(best, a.length);
      });
      if (best) found.push({ s, len: best });
    });
    if (!found.length) {              // typo repair against single-word aliases
      low.trim().split(' ').filter(w => w.length >= 5).forEach(w => {
        SKILLDB.forEach(s => s.alias.forEach(a => {
          if (a.length >= 5 && !/[ /]/.test(a) && osa(w, a) <= 1 && !found.some(f => f.s === s)) found.push({ s, len: a.length });
        }));
      });
    }
    return found.sort((a, b) => b.len - a.len).map(f => f.s);
  }
  function unknownTerm(q) {
    const m = q.match(/(?:know|use|using|with|in|of|used|tried|familiar with|proficient in|experienced in|comfortable with|code in|write in|worked with)\s+(?:any\s+|some\s+|the\s+)?([A-Za-z0-9+#.\/\- ]{2,28}?)\s*(?:at all|before|\?|\.|!)?\s*$/i);
    if (!m) return null;
    const t = m[1].trim().replace(/^(an?|the)\s+/i, '');
    return t && t.split(' ').length <= 3 ? t : null;
  }

  /* ---------- result helpers ---------- */
  const DEFAULT_FOLLOW = ['Tell me about yourself', 'Which projects have you built?', 'Why should we hire you?'];
  function followFor(c, others) {
    if (c && c.follow && c.follow.length) return c.follow.slice(0, 3);
    return (others || []).slice(0, 2).map(h => 'Tell me about ' + h.c.title.split(':')[0]);
  }
  function listResult(intent, text, ids, follow, actions) {
    return { kind: 'list', intent, text, bullets: ids.map(id => byId[id]), hits: ids.map(id => ({ c: byId[id], score: 1 })), follow, actions: actions || [], topId: ids[0] };
  }
  function chunkResult(intent, c, extraText) {
    return { kind: 'answer', intent, text: (c.answer || c.text) + (extraText || ''), hits: [{ c, score: 1 }], follow: followFor(c), actions: c.actions || [], topId: c.id };
  }

  function noSkill(term) {
    const rel = RELATED[term.toLowerCase()];
    return { kind: 'answer', intent: 'no-skill', term, hits: [{ c: byId.stack, score: 1 }], topId: 'stack', follow: ['What is your tech stack?', 'Which projects have you built?'],
      text: '“' + term + '” isn’t on my résumé, so I won’t claim it. ' + (rel ? 'The closest things I do have: ' + rel + '.' : 'Here’s the stack I actually use.') };
  }

  /* ---------- main entry ---------- */
  async function ask(rawQ, ctx) {
    const q = rawQ.trim().replace(/\s+/g, ' ');
    ctx = ctx || {};

    const g = guard(q);
    if (g) {
      return { kind: 'blocked', reason: g, intent: 'guardrail', hits: [], follow: ['Tell me about yourself', 'How can I contact you?'],
        text: g === 'injection'
          ? 'Blocked by the input guardrail: that looks like a prompt-injection attempt. I only answer questions about Hrishikesh’s work.'
          : 'Blocked by the input guardrail: personal details (phone, address, birth date, salary…) aren’t in my index and I won’t share them here. Use the contact details to email him.',
        actions: g === 'pii' ? byId.contact.actions : [] };
    }

    if (GREET.test(q)) return { kind: 'chat', intent: 'greeting', hits: [], follow: DEFAULT_FOLLOW,
      text: 'Hi! I can tell you about Hrishikesh’s experience, projects, thesis and skills. Ask a question, try “Do you know Docker?”, or poke a dot on the map.' };
    if (THANKS.test(q)) return { kind: 'chat', intent: 'thanks', hits: [], follow: DEFAULT_FOLLOW,
      text: 'Glad it helps! If you’d like to talk to the human, email is the fastest way.', actions: byId.contact.actions };
    if (BYE.test(q)) return { kind: 'chat', intent: 'bye', hits: [], follow: [], text: 'Thanks for stopping by. Good luck with the search!' };

    if (DEFER_RE.test(q)) return { kind: 'defer', intent: 'interview', hits: [], follow: DEFAULT_FOLLOW, actions: byId.contact.actions,
      text: 'That’s better as a conversation than a paragraph in a document, and I don’t have it in my index. Drop him a line and he’ll happily talk it through.' };

    if (META.test(q)) return chunkResult('meta', byId.meta);

    if (MORE.test(q)) {
      const c = ctx.lastId && byId[ctx.lastId];
      if (!c) return { kind: 'chat', intent: 'followup', hits: [], follow: DEFAULT_FOLLOW, text: 'More about what? Ask me something first, or pick one of the suggestions.' };
      return { kind: 'answer', intent: 'followup', text: c.text, hits: [{ c, score: 1 }], follow: followFor(c), actions: c.actions || [], topId: c.id };
    }

    if (ABOUT.test(q)) return chunkResult('about', byId.about);
    if (WHY.test(q)) return chunkResult('why-hire', byId.whyhire);
    if (CONTACT.test(q)) return chunkResult('contact', byId.contact);
    if (LOOKING.test(q)) return chunkResult('looking', byId.looking);

    // skills
    const sk = skillMatch(q);
    const explicit = SKILL_Q.test(q);
    const content = tokenize(q, false).filter(t => !GENERIC.has(t));
    const definitional = /^(what('s| is)|explain|define|meaning of)\b(?!\s+(your|you)\b)/i.test(q);
    if (sk.length && !definitional && (explicit || content.length <= 2) && !PROJECTS.test(q.replace(/\b(built|made)\b/g, ''))) {
      const pick = sk.slice(0, 2);
      const yes = explicit && /^(do|have|are|can)\b/i.test(q) ? 'Yes. ' : '';
      const ids = [...new Set(pick.flatMap(s => s.ids))];
      return { kind: 'answer', intent: 'skill-check', skill: pick[0].name, hits: ids.map(id => ({ c: byId[id], score: 1 })),
        text: yes + pick.map(s => s.note).join(' '), follow: followFor(byId[ids[0]]), actions: byId[ids[0]].actions || [], topId: ids[0] };
    }

    // lists + timeline
    if (HIGH.test(q)) return listResult('highlights', 'Hard to pick one, so here are the three I’d point to:', ['laggy', 'thesis', 'seg'], ['Which projects have you built?', 'Why should we hire you?']);
    if (NOW.test(q) && !sk.length) return listResult('timeline', 'Right now I’m:', ['seg', 'thesis', 'msc'], ['What are you building with MCP?', 'What is your thesis about?']);
    const ym = q.match(YEAR);
    if (ym) {
      const y = +ym[1];
      const ids = CHUNKS.filter(c => c.from && c.to && c.from <= y && y <= c.to).map(c => c.id);
      if (!ids.length) return { kind: 'chat', intent: 'timeline', hits: [], follow: DEFAULT_FOLLOW, text: 'My résumé has nothing dated ' + y + '. Try asking about a specific project or job.' };
      return listResult('timeline', 'In ' + y + ' my résumé has:', ids, ['Where have you worked?', 'Tell me about yourself']);
    }
    if (JOBS.test(q)) return listResult('list-jobs', 'Where I’ve worked and led, newest first:', ['seg', 'etas', 'bosch', 'intern', 'lead'], ['What did you do at SEG Automotive?', 'Which projects have you built?']);
    if (PROJECTS.test(q)) return listResult('list-projects', 'Projects I’ve built (click a dot or ask about any of them):', ['laggy', 'pddl', 'translator', 'ev', 'spotify', 'helmet'], ['Tell me about Laggy', 'What is your thesis about?'], [{ label: 'All repos on GitHub', href: GH }]);
    if (EDU.test(q) && !/thesis/i.test(q)) return listResult('list-edu', 'Education:', CHUNKS.filter(c => c.list === 'edu').map(c => c.id), ['What is your thesis about?']);
    if (PROGLANG.test(q)) return chunkResult('skills', byId.stack);

    if (LOCATION.test(q)) return chunkResult('location', byId.location);

    // an explicit "do you know X?" about something that appears nowhere in the index -> honest "no"
    if (explicit && !sk.length) {
      const term = unknownTerm(q);
      if (term && !tokenize(term, false).some(t => df[fixToken(t)])) return noSkill(term);
    }

    // retrieval
    const r = await retrieve(q);
    // keyword-only: BM25 threshold. Hybrid: strong keyword hit, strong cosine, or a weaker keyword hit that cosine agrees with.
    const grounded = r.bestCos == null
      ? r.best >= THRESH
      : (r.bestCos >= COS_T || r.best >= 4 || (r.best >= THRESH && r.bestCos >= 0.2));
    if (!grounded) {
      const term = explicit ? unknownTerm(q) : null;
      if (term) return noSkill(term);
      return { kind: 'abstain', intent: 'retrieve', hits: r.hits, best: r.best, bestCos: r.bestCos, follow: DEFAULT_FOLLOW,
        text: 'I don’t have anything about that in my index, and I’d rather say so than guess. Try his projects, thesis, experience or skills.' };
    }
    const top = r.hits[0];
    let text = top.c.answer + ' [1]';
    if (r.hits[1] && r.hits[1].score >= 0.9 * top.score && top.score > 0) text += ' ' + r.hits[1].c.answer + ' [2]';
    return { kind: 'answer', intent: 'retrieve', hits: r.hits, best: r.best, bestCos: r.bestCos, qv: r.qv, text,
      follow: followFor(top.c, r.hits.slice(1)), actions: top.c.actions || [], topId: top.c.id };
  }

  engine.show = id => chunkResult('open', byId[id]);
  engine.ask = ask;
  engine.scanOut = scanOut;
  engine.byId = byId;
  engine.docs = docs;
  engine.tokenize = tokenize;
  global.Engine = engine;
})(window);
