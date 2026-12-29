/* ============================================================
   刷题：组题、答题、判分、结果页
   ============================================================ */

// 切题时暂存未提交的作答草稿（只在当前页面生命周期内有效）
const sessionDrafts = new Map();
let questionSearchQuery = '';
let searchTabWasActive = false;

function searchQuestionText(q) {
  const parts = [q.question || '', q.title || '', q.explanation || '', q.courseShort || '', q.typeName || typeBadgeLabel(q)];
  if (q.type === 'cloze') {
    parts.push(q.fullAnswer || '', q.text || '');
    (q.blanks || []).forEach(b => parts.push((b.answers || []).join(' ')));
  } else {
    (q.options || []).forEach(o => parts.push(o.text));
    (q.answer || []).forEach(k => parts.push(k, optionText(q, k)));
  }
  return parts.join(' ').toLowerCase();
}

function searchQuestions(query) {
  const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return { total: 0, list: [] };
  const list = [];
  let total = 0;
  for (const q of QUESTIONS) {
    const hay = searchQuestionText(q);
    if (tokens.every(t => hay.includes(t))) {
      total += 1;
      if (list.length < 50) list.push(q);
    }
  }
  return { total, list };
}

function searchResultsHtml() {
  const query = questionSearchQuery.trim();
  if (!query) return '';
  const { total, list } = searchQuestions(query);
  if (!total) return `<div class="search-empty">没有找到包含「${escapeHtml(query)}」的题目，换个关键词试试。</div>`;
  const items = list.map(q => {
    const optionsHtml = q.type !== 'cloze' && q.options
      ? `<div class="qi-options">${q.options.map(o => `<span class="${q.answer.includes(o.key) ? 'opt-correct' : ''}"><b>${o.key}.</b> ${escapeHtml(o.text)}</span>`).join('')}</div>`
      : '';
    const clozeLine = q.type === 'cloze'
      ? `<div class="qi-question">${escapeHtml(q.question)}</div><div class="qi-answer">答案：${escapeHtml(q.blanks.map(b => b.answers[0]).join('；'))}</div>`
      : `<div class="qi-question">${escapeHtml(q.question)}</div>${optionsHtml}<div class="qi-answer">正确答案：${correctAnswerHtml(q)}</div>`;
    return `
      <article class="question-item">
        <div class="qi-head">
          <span class="badge badge-course ${courseTone(q.course)}">${escapeHtml(q.courseShort)}</span>
          <span class="badge badge-type type-${q.type}">${escapeHtml(q.typeName || typeBadgeLabel(q))}</span>
          ${q.custom ? '<span class="badge badge-soft">自建</span>' : ''}
          <span class="qi-spacer"></span>
        </div>
        ${clozeLine}
        <div class="qi-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="search-practice" data-id="${q.id}">试做本题</button>
        </div>
      </article>`;
  }).join('');
  const more = total > list.length ? `，仅显示前 ${list.length} 道` : '';
  return `<div class="search-count">找到 <strong>${total}</strong> 道相关题目${more}</div>${items}`;
}

function getConfigTypes(config) {
  if (Array.isArray(config.types)) return config.types;
  if (config.type && config.type !== 'all') return [config.type];
  return [];
}

function getFilteredPool(config) {
  let pool = QUESTIONS.filter(q => config.course === 'all' || q.course === config.course);
  const selectedTypes = getConfigTypes(config);
  if (selectedTypes.length) pool = pool.filter(q => selectedTypes.includes(q.type));
  if (config.range === 'unseen') pool = pool.filter(q => !getProgress(q.id).seen);
  else if (config.range === 'wrong') pool = pool.filter(q => state.wrongIds.includes(q.id));
  else if (config.range === 'fav') pool = pool.filter(q => state.favIds.includes(q.id));
  else if (config.range === 'weak') {
    const p = getProgress(q.id);
    pool = pool.filter(q => p.seen > 0 && p.mastery < 80);
  }
  return pool;
}

function selectQuestions(config) {
  let pool = getFilteredPool(config);
  if (config.order === 'random') pool = shuffle(pool.slice());
  if (config.count !== 'all') pool = pool.slice(0, Number(config.count));
  return pool;
}

function buildOptionOrders(qs, config) {
  const orders = {};
  if (!config || !config.shuffleOptions) return orders;
  qs.forEach(q => {
    if ((q.type === 'single' || q.type === 'multiple') && Array.isArray(q.options) && q.options.length > 1) {
      const idx = q.options.map((_, i) => i);
      const shuffled = shuffle(idx);
      if (shuffled.every((v, i) => v === i)) {
        [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
      }
      orders[q.id] = shuffled;
    }
  });
  return orders;
}

function getSessionQuestion(q) {
  if (!q) return q;
  const s = state.session;
  if (!s || !s.optionOrders) return q;
  const order = s.optionOrders[q.id];
  if (!order || (q.type !== 'single' && q.type !== 'multiple') || !Array.isArray(q.options)) return q;
  const options = order.map((origIdx, i) => {
    const orig = q.options[origIdx];
    return { key: String.fromCharCode(65 + i), text: orig ? orig.text : '' };
  });
  const answer = q.answer.map(k => {
    const origIdx = q.options.findIndex(o => o.key === k);
    const newIdx = order.indexOf(origIdx);
    return newIdx >= 0 ? String.fromCharCode(65 + newIdx) : k;
  }).sort();
  return { ...q, options, answer };
}

function startQuiz(config, explicitIds) {
  sessionDrafts.clear();
  let qs;
  if (explicitIds && explicitIds.length) {
    const ids = shuffle(explicitIds.slice());
    qs = ids.map(id => BY_ID.get(id)).filter(Boolean);
  } else {
    qs = selectQuestions(config);
  }
  if (!qs.length) { toast('当前筛选下没有题目，换个条件试试'); return; }
  state.session = {
    ids: qs.map(q => q.id),
    index: 0,
    answers: {},
    config: { ...config },
    optionOrders: buildOptionOrders(qs, config),
    startedAt: Date.now(),
    finished: false,
    finishedAt: null,
  };
  state.draft = null;
  state.tab = 'quiz';
  saveState();
  renderAll();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function makeDraft(q) {
  if (q.type === 'cloze') return { inputs: Array(q.blanks.length).fill('') };
  return { selected: [] };
}

function renderSetupView() {
  const cfg = state.setup;
  const available = getFilteredPool({ ...cfg, count: 'all' }).length;
  const take = cfg.count === 'all' ? available : Math.min(available, Number(cfg.count));
  const today = state.activity[todayKey()] || { total: 0, correct: 0 };
  const courseOptions = courseList();
  const activeCourses = courseOptions.filter(c => QUESTIONS.some(q => q.course === c.id));
  const courseStats = activeCourses.map(c => {
    const total = QUESTIONS.filter(q => q.course === c.id).length;
    const seen = QUESTIONS.filter(q => q.course === c.id && getProgress(q.id).seen > 0).length;
    return { cid: c.id, total, seen, pct: total ? Math.round(seen / total * 100) : 0 };
  });

  const chip = (filter, value, label, count, active) =>
    `<button type="button" class="chip${active ? ' active' : ''}" data-filter="${filter}" data-value="${value}">${escapeHtml(label)}${count != null ? `<span class="chip-count">${count}</span>` : ''}</button>`;

  const courses = [['all', '全部']].concat(courseOptions.map(c => [c.id, c.short]));
  const types = [['single', '单选'], ['multiple', '多选'], ['judge', '判断'], ['cloze', '填空']];
  const selectedTypes = getConfigTypes(cfg);
  const ranges = [
    ['all', '全部', null],
    ['unseen', '没练过', QUESTIONS.filter(q => !getProgress(q.id).seen).length],
    ['wrong', '错题', state.wrongIds.length],
    ['fav', '收藏', state.favIds.length],
    ['weak', '未掌握', QUESTIONS.filter(q => { const p = getProgress(q.id); return p.seen > 0 && p.mastery < 80; }).length],
  ];
  const counts = [['10', '10 题'], ['20', '20 题'], ['40', '40 题'], ['all', '全部']];
  const orders = [['random', '随机出题'], ['sequential', '顺序出题']];

  const courseChip = (value, label) => {
    const c = value === 'all' ? QUESTIONS.length : QUESTIONS.filter(q => q.course === value).length;
    return chip('course', value, label, c, cfg.course === value);
  };

  return `
    <div class="hero">
      <div class="hero-copy">
        <span class="eyebrow">2026 秋季期末 · 刷题助手</span>
        <h1>把重点，刷成<span class="accent">肌肉记忆</span>。</h1>
        <p class="hero-desc">${activeCourses.map(c => escapeHtml(c.short)).join(' + ')}，共 ${QUESTIONS.length} 道题。选择题随机抽题，简答与论述直接挖空；答错自动进错题本，答对自动订正出列。</p>
        <div class="hero-actions">
          <button class="btn btn-primary" type="button" data-action="quick-start">随机抽 20 题</button>
          <button class="btn btn-ghost" type="button" data-action="quick-cloze">只刷简答挖空</button>
        </div>
      </div>
      <div class="bank-preview" aria-label="题库速览">
        <div class="bank-preview-head">
          <strong>题库速览</strong>
          <span>今日已练 ${today.total} 题${today.total ? ` · 正确率 ${Math.round(today.correct / today.total * 100)}%` : ''}</span>
        </div>
        ${courseStats.map(cs => `
          <div class="bank-row ${courseTone(cs.cid)}">
            <div class="bank-icon ${courseTone(cs.cid)}">${cs.cid === 'xin' ? '习' : cs.cid === 'gangyao' ? '纲' : escapeHtml(courseMeta(cs.cid).short.slice(0, 1) || '自')}</div>
            <div class="bank-info">
              <div class="bank-name">
                <span>${escapeHtml(courseMeta(cs.cid).name)}</span>
                <em>${cs.seen}/${cs.total} 题</em>
              </div>
              <div class="mini-progress"><span style="width:${cs.pct}%"></span></div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">组一套题</h2>
          <p class="panel-sub">选好范围后开始，题目会按你的选择随机抽取。</p>
        </div>
        <button class="link-btn" type="button" data-action="reset-setup">重置筛选</button>
      </div>
      <div class="setup-grid">
        <div class="filter-row">
          <div class="filter-label">题库</div>
          <div class="chip-row">${courses.map(([v, l]) => courseChip(v, l)).join('')}</div>
        </div>
        <div class="filter-row">
          <div class="filter-label">题型<small>可多选</small></div>
          <div class="chip-row">
            ${chip('types', 'all', '全部', null, selectedTypes.length === 0)}
            ${types.map(([v, l]) => chip('types', v, l, null, selectedTypes.includes(v))).join('')}
          </div>
        </div>
        <div class="filter-row">
          <div class="filter-label">范围</div>
          <div class="chip-row">${ranges.map(([v, l, c]) => chip('range', v, l, c, cfg.range === v)).join('')}</div>
        </div>
        <div class="filter-row">
          <div class="filter-label">题量</div>
          <div class="chip-row">${counts.map(([v, l]) => chip('count', v, l, null, String(cfg.count) === v)).join('')}</div>
        </div>
        <div class="filter-row">
          <div class="filter-label">顺序</div>
          <div class="chip-row">${orders.map(([v, l]) => chip('order', v, l, null, cfg.order === v)).join('')}</div>
        </div>
        <div class="filter-row">
          <div class="filter-label">选项</div>
          <div class="chip-row">
            ${chip('shuffleOptions', 'false', '保持原序', null, !cfg.shuffleOptions)}
            ${chip('shuffleOptions', 'true', '打乱选项', null, !!cfg.shuffleOptions)}
          </div>
        </div>
      </div>
      <div class="setup-footer">
        <div class="setup-preview">
          ${available > 0
            ? `当前可抽 <strong>${available}</strong> 题，本组将抽取 <strong>${take}</strong> 题${cfg.order === 'random' ? '，顺序随机' : '，按题库顺序'}${cfg.shuffleOptions ? '，选项打乱' : ''}。`
            : `<span class="empty-hint">当前筛选下没有题目，试试切换题库、题型或范围。</span>`}
        </div>
        <div class="setup-actions">
          <button class="btn btn-ghost" type="button" data-action="start-cloze">简答挖空专项</button>
          <button class="btn btn-primary" type="button" data-action="start" ${available === 0 ? 'disabled' : ''}>开始刷题</button>
        </div>
      </div>
    </section>
  `;
}

function bindSetupEvents(root) {
  root.querySelectorAll('.chip[data-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      const f = btn.dataset.filter;
      const v = btn.dataset.value;
      if (f === 'types') {
        if (v === 'all') {
          state.setup.types = [];
        } else {
          const cur = getConfigTypes(state.setup).slice();
          const i = cur.indexOf(v);
          if (i >= 0) cur.splice(i, 1);
          else cur.push(v);
          state.setup.types = cur;
        }
      } else if (f === 'shuffleOptions') {
        state.setup.shuffleOptions = v === 'true';
      } else {
        state.setup[f] = f === 'count' ? (v === 'all' ? 'all' : Number(v)) : v;
      }
      saveState();
      renderQuizView();
    });
  });
  const start = root.querySelector('[data-action="start"]');
  if (start) start.addEventListener('click', () => startQuiz({ ...state.setup }));
  const cloze = root.querySelector('[data-action="start-cloze"]');
  if (cloze) cloze.addEventListener('click', () => {
    const cfg = { ...state.setup, types: ['cloze'], range: 'all', count: 'all', order: 'random', shuffleOptions: !!state.setup.shuffleOptions };
    startQuiz(cfg);
  });
  const reset = root.querySelector('[data-action="reset-setup"]');
  if (reset) reset.addEventListener('click', () => {
    state.setup = { ...DEFAULT_SETUP };
    saveState();
    renderQuizView();
  });
  const quick = root.querySelector('[data-action="quick-start"]');
  if (quick) quick.addEventListener('click', () => {
    const cfg = { course: 'all', types: [], range: 'all', count: 20, order: 'random', shuffleOptions: !!state.setup.shuffleOptions };
    state.setup = { ...cfg };
    startQuiz(cfg);
  });
  const quickCloze = root.querySelector('[data-action="quick-cloze"]');
  if (quickCloze) quickCloze.addEventListener('click', () => {
    const cfg = { course: 'all', types: ['cloze'], range: 'all', count: 'all', order: 'random', shuffleOptions: !!state.setup.shuffleOptions };
    state.setup = { ...cfg };
    startQuiz(cfg);
  });
}

function searchViewHtml() {
  return `
    <section class="panel search-panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">搜索题目</h2>
          <p class="panel-sub">输入题干、选项或答案里的关键词，立即看答案或单独试做。</p>
        </div>
      </div>
      <div class="search-box">
        <input id="questionSearch" class="form-control search-input" type="search" placeholder="搜索题干 / 选项 / 答案关键词…" value="${escapeHtml(questionSearchQuery)}" autocomplete="off" aria-label="搜索题目">
        <button type="button" class="btn btn-ghost btn-sm" data-action="clear-search" id="searchClearBtn" ${questionSearchQuery ? '' : 'hidden'}>清空</button>
      </div>
      <div id="searchResults" class="search-results">${searchResultsHtml()}</div>
    </section>
  `;
}

function bindSearchEvents(root) {
  const searchInput = root.querySelector('#questionSearch');
  const searchResults = root.querySelector('#searchResults');
  const searchClear = root.querySelector('#searchClearBtn');
  if (!searchInput || !searchResults) return;
  searchInput.addEventListener('input', () => {
    questionSearchQuery = searchInput.value;
    searchResults.innerHTML = searchResultsHtml();
    if (searchClear) searchClear.hidden = !questionSearchQuery.trim();
  });
  searchResults.addEventListener('click', e => {
    const btn = e.target.closest('[data-action="search-practice"]');
    if (!btn) return;
    const id = btn.dataset.id;
    if (!id || !BY_ID.has(id)) return;
    startQuiz({ ...state.setup, range: 'all', count: 1, order: 'random' }, [id]);
  });
  if (searchClear) searchClear.addEventListener('click', () => {
    questionSearchQuery = '';
    searchInput.value = '';
    searchResults.innerHTML = '';
    searchClear.hidden = true;
    searchInput.focus();
  });
}

function renderSearchView() {
  const root = document.getElementById('view-search');
  if (!root) return;
  const active = state.tab === 'search';
  if (!root.dataset.ready) {
    root.innerHTML = searchViewHtml();
    bindSearchEvents(root);
    root.dataset.ready = '1';
  } else {
    const results = root.querySelector('#searchResults');
    if (results) results.innerHTML = searchResultsHtml();
    const clear = root.querySelector('#searchClearBtn');
    if (clear) clear.hidden = !questionSearchQuery.trim();
  }
  if (active && !searchTabWasActive && window.innerWidth > 900) {
    const input = root.querySelector('#questionSearch');
    if (input) input.focus();
  }
  searchTabWasActive = active;
}

function renderQuizView() {
  const root = document.getElementById('view-quiz');
  if (!root) return;
  if (!state.session) {
    root.innerHTML = renderSetupView();
    bindSetupEvents(root);
    return;
  }
  const s = state.session;
  if (s.finished) {
    root.innerHTML = renderSummaryView();
    bindSummaryEvents(root);
    return;
  }
  const q = getSessionQuestion(BY_ID.get(s.ids[s.index]));
  if (!q) { state.session = null; renderQuizView(); return; }
  if (!state.draft) state.draft = sessionDrafts.get(q.id) || makeDraft(q);
  root.innerHTML = renderQuizCard(q);
  bindQuizEvents(root, q);
  if (s.answers[q.id]) fillFeedbackCloze(q);
}

function optionText(q, key) {
  const o = q.options.find(x => x.key === key);
  return o ? o.text : '';
}

function typeBadgeLabel(q) {
  return q.type === 'single' ? '单选题' : q.type === 'multiple' ? '多选题' : q.type === 'judge' ? '判断题' : '填空题';
}

function choiceTypeMeta(type) {
  if (type === 'multiple') {
    return { label: '多选题', desc: '选出全部正确答案（可多选，漏选或错选不得分）', sub: '多项选择 · 可多选，选全才得分' };
  }
  if (type === 'judge') {
    return { label: '判断题', desc: '判断下面的说法是否正确', sub: '判断正误 · 二选一' };
  }
  return { label: '单选题', desc: '只有一个正确答案', sub: '单项选择 · 只能选 1 项' };
}

function renderChoicePrompt(q, answered) {
  const selected = answered ? answered.selected : (state.draft ? state.draft.selected : []);
  const locked = !!answered;
  const meta = choiceTypeMeta(q.type);
  const optionClass = q.type === 'judge' ? 'judge-grid' : q.type === 'multiple' ? 'multi-choice' : 'single-choice';
  return `
    <div class="q-type-line ${q.type}">
      <span class="q-type-tag">${meta.label}</span>
      <span class="q-type-desc">${meta.desc}</span>
    </div>
    <h2 class="quiz-question"><span class="q-sub">${meta.sub}</span>${escapeHtml(q.question)}</h2>
    <div class="options ${optionClass}" role="${q.type === 'multiple' ? 'group' : 'radiogroup'}" aria-label="选项">
      ${q.options.map(o => {
        let cls = '';
        let tag = '';
        if (locked) {
          const isCorrect = q.answer.includes(o.key);
          const isSelected = selected.includes(o.key);
          if (isCorrect) { cls = 'correct locked'; tag = '<span class="opt-tag">正确答案</span>'; }
          else if (isSelected) { cls = 'wrong locked'; tag = '<span class="opt-tag">你的选择</span>'; }
          else { cls = 'dimmed locked'; }
        } else if (selected.includes(o.key)) {
          cls = 'selected';
        }
        return `<button type="button" class="option ${q.type === 'judge' ? 'judge ' : ''}${cls}" data-key="${o.key}" ${locked ? 'disabled' : ''} aria-pressed="${selected.includes(o.key)}">
          <span class="opt-key">${o.key}</span>
          <span class="opt-text">${escapeHtml(o.text)}</span>
          ${tag}
        </button>`;
      }).join('')}
    </div>
  `;
}

function blankWidth(answer) {
  const len = String(answer || '').replace(/\s/g, '').length;
  return Math.min(Math.max(len, 3), 12);
}

function buildClozeParagraphs(container, q, values, mode, details) {
  const parts = q.text.split('\n');
  parts.forEach(part => {
    const p = document.createElement('p');
    p.className = 'cloze-p';
    const tokens = part.split(/\{\{(\d+)\}\}/);
    tokens.forEach((tok, i) => {
      if (i % 2 === 0) {
        if (tok) p.appendChild(document.createTextNode(tok));
        return;
      }
      const n = Number(tok);
      const idx = n - 1;
      const blank = q.blanks[idx];
      if (mode === 'filled') {
        const span = document.createElement('span');
        span.className = 'ans-blank';
        span.textContent = blank.answers[0];
        p.appendChild(span);
        return;
      }
      const wrap = document.createElement('span');
      wrap.className = 'blank-wrap';
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'blank-input';
      input.dataset.blank = String(idx);
      input.value = values[idx] || '';
      input.placeholder = `第${n}空`;
      input.setAttribute('aria-label', `第${n}空`);
      input.autocomplete = 'off';
      input.spellcheck = false;
      const fullBlank = q.blanks.length === 1 && q.text.trim() === '{{1}}';
      const rawWidth = blankWidth(blank.answers[0]);
      const widthChars = fullBlank ? Math.max(rawWidth, Math.min(Math.max(String(blank.answers[0] || '').length, 8), 24)) : rawWidth;
      input.style.width = (widthChars + 2.4) + 'em';
      if (mode === 'answered') {
        input.disabled = true;
        const ok = details && details[idx] ? details[idx].correct : false;
        input.classList.add(ok ? 'is-correct' : 'is-wrong');
        wrap.appendChild(input);
        const mark = document.createElement('span');
        mark.className = 'blank-mark ' + (ok ? 'correct' : 'wrong');
        mark.textContent = ok ? '✓' : '✗';
        wrap.appendChild(mark);
      } else {
        wrap.appendChild(input);
      }
      p.appendChild(wrap);
    });
    container.appendChild(p);
  });
}

function renderClozePrompt(q, answered) {
  const values = answered ? answered.inputs : (state.draft ? state.draft.inputs : []);
  const fullBlank = q.blanks.length === 1 && q.text.trim() === '{{1}}';
  return `
    <h2 class="quiz-question"><span class="q-sub">${fullBlank ? '整句作答 · 完整写出答案' : '简答挖空 · 把关键词补全'}</span>${escapeHtml(q.title)}</h2>
    <div class="cloze-text" id="clozeText"></div>
    <div class="cloze-hint" id="clozeHint">${answered ? '对照下方逐空结果，看看哪一空没想起来。' : fullBlank ? '答案已全部挖空，写出完整答案后提交，或点「不会，看答案」。' : '点击空格查看提示；不确定可以先提交，再对照答案。'}</div>
  `;
}

function renderQuizCard(q) {
  const s = state.session;
  const total = s.ids.length;
  const answered = s.answers[q.id] || null;
  const p = getProgress(q.id);
  const isFav = state.favIds.includes(q.id);
  const pct = Math.round(((s.index + (answered ? 1 : 0)) / total) * 100);
  const isLast = s.index >= total - 1;

  return `
    <div class="quiz-shell">
      <div class="quiz-layout">
        <button type="button" class="quiz-side quiz-side-prev" data-action="prev" ${s.index <= 0 ? 'disabled' : ''} aria-label="上一题" title="上一题（←）">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
          <span>上一题</span>
        </button>
        <div class="quiz-card">
        <div class="quiz-top">
          <div class="quiz-meta">
            <span class="quiz-index">第 ${s.index + 1} / ${total} 题</span>
            <span class="badge badge-course ${courseTone(q.course)}">${q.courseShort}</span>
            <span class="badge badge-type type-${q.type}">${typeBadgeLabel(q)}</span>
            <span class="badge badge-soft">${p.seen ? `掌握度 ${Math.round(p.mastery)}%` : '未练习'}</span>
          </div>
          <div class="quiz-tools">
            <button type="button" class="fav-btn ${isFav ? 'active' : ''}" data-action="fav" aria-label="${isFav ? '取消收藏' : '收藏本题'}" aria-pressed="${isFav}" title="${isFav ? '取消收藏' : '收藏本题'}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.8 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7L6.8 20l1-5.9L3.5 10l5.9-.9L12 3.8Z"/></svg>
            </button>
            <button type="button" class="link-btn" data-action="exit-quiz">退出</button>
          </div>
        </div>
        <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div id="promptArea">
          ${q.type === 'cloze' ? renderClozePrompt(q, answered) : renderChoicePrompt(q, answered)}
        </div>
        <div id="actionArea">
          ${answered ? '' : `
            <div class="quiz-actions">
              <span class="kbd-hint">${q.type === 'cloze' ? 'Tab 切换空格 · Enter 提交' : q.type === 'multiple' ? '多选 · 可多选 · 按 A–E 或数字键选择 · Enter 提交' : q.type === 'judge' ? '判断 · 按 A–B 或数字键选择 · Enter 提交' : '单选 · 按 A–D 或数字键选择 · Enter 提交'}</span>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                <button type="button" class="link-btn" data-action="reveal">不会，看答案</button>
                <button type="button" class="btn btn-primary" data-action="submit" ${q.type !== 'cloze' && !(state.draft && state.draft.selected.length) ? 'disabled' : ''}>提交答案</button>
              </div>
            </div>
          `}
        </div>
        <div id="feedbackArea">${answered ? renderFeedback(q, answered, isLast) : ''}</div>
        <div class="quiz-nav">
          <button type="button" class="btn btn-ghost btn-sm" data-action="prev" ${s.index <= 0 ? 'disabled' : ''}>← 上一题</button>
          <span class="quiz-nav-pos">${s.index + 1} / ${total}</span>
          ${isLast
            ? `<button type="button" class="btn btn-primary btn-sm" data-action="next" ${answered ? '' : 'disabled'}>查看本组结果</button>`
            : `<button type="button" class="btn btn-ghost btn-sm" data-action="next">下一题 →</button>`}
        </div>
        </div>
        <button type="button" class="quiz-side quiz-side-next" data-action="next" ${isLast && !answered ? 'disabled' : ''} aria-label="${isLast ? '查看本组结果' : '下一题'}" title="${isLast ? '查看本组结果' : '下一题（→）'}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>
          <span>${isLast ? '看结果' : '下一题'}</span>
        </button>
      </div>
    </div>
  `;
}

function bindQuizEvents(root, q) {
  const s = state.session;
  const answered = s.answers[q.id] || null;
  const favBtn = root.querySelector('[data-action="fav"]');
  if (favBtn) favBtn.addEventListener('click', () => toggleFav(q.id, favBtn));
  const exitBtn = root.querySelector('[data-action="exit-quiz"]');
  if (exitBtn) exitBtn.addEventListener('click', exitQuiz);
  root.querySelectorAll('[data-action="prev"]').forEach(btn => btn.addEventListener('click', prevQuestion));
  root.querySelectorAll('[data-action="next"]').forEach(btn => btn.addEventListener('click', nextQuestion));

  if (q.type === 'cloze') {
    const clozeText = root.querySelector('#clozeText');
    if (clozeText) {
      const values = answered ? answered.inputs : (state.draft ? state.draft.inputs : []);
      buildClozeParagraphs(clozeText, q, values, answered ? 'answered' : 'edit', answered ? answered.details : null);
    }
    if (!answered) {
      const hint = root.querySelector('#clozeHint');
      root.querySelectorAll('.blank-input').forEach(inp => {
        inp.addEventListener('input', () => {
          const idx = Number(inp.dataset.blank);
          state.draft.inputs[idx] = inp.value;
        });
        inp.addEventListener('focus', () => {
          const idx = Number(inp.dataset.blank);
          if (hint) hint.textContent = q.blanks[idx].hint ? `第${idx + 1}空提示：${q.blanks[idx].hint}` : `第${idx + 1}空：完整写出答案`;
        });
      });
    }
  } else if (!answered) {
    root.querySelectorAll('.option').forEach(btn => {
      btn.addEventListener('click', () => selectOption(q, btn.dataset.key));
    });
  }

  if (!answered) {
    const submit = root.querySelector('[data-action="submit"]');
    if (submit) submit.addEventListener('click', () => submitAnswer(q));
    const reveal = root.querySelector('[data-action="reveal"]');
    if (reveal) reveal.addEventListener('click', () => submitAnswer(q, { revealed: true }));
    return;
  }

  const note = root.querySelector('textarea[data-note]');
  if (note) {
    let timer = null;
    note.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => saveNote(q.id, note.value), 300);
    });
    note.addEventListener('blur', () => { clearTimeout(timer); saveNote(q.id, note.value); });
  }
}

function selectOption(q, key) {
  if (!state.draft || !q.options.some(o => o.key === key)) return;
  if (q.type === 'multiple') {
    const i = state.draft.selected.indexOf(key);
    if (i >= 0) state.draft.selected.splice(i, 1);
    else state.draft.selected.push(key);
    state.draft.selected.sort();
  } else {
    state.draft.selected = [key];
  }
  const root = document.getElementById('view-quiz');
  root.querySelectorAll('.option').forEach(btn => {
    const on = state.draft.selected.includes(btn.dataset.key);
    btn.classList.toggle('selected', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  const submit = root.querySelector('[data-action="submit"]');
  if (submit) submit.disabled = state.draft.selected.length === 0;
}

function applyResultToProgress(q, result) {
  const p = state.progress[q.id] || (state.progress[q.id] = { seen: 0, correct: 0, wrong: 0, mastery: 0, streak: 0, wrongCount: 0, note: '', lastSeen: 0, lastStatus: '' });
  const full = result.status === 'correct';
  p.seen += 1;
  p.lastSeen = Date.now();
  p.lastStatus = result.status;
  if (full) {
    p.correct += 1;
    p.streak = (p.streak || 0) + 1;
    p.mastery = p.mastery > 0 ? Math.min(100, Math.round(p.mastery + (100 - p.mastery) * 0.45)) : 45;
    state.wrongIds = state.wrongIds.filter(id => id !== q.id);
  } else {
    p.wrong += 1;
    p.streak = 0;
    p.wrongCount = (p.wrongCount || 0) + 1;
    if (result.status === 'partial') p.mastery = Math.max(0, Math.round(p.mastery * 0.55) - 3);
    else p.mastery = Math.max(0, Math.round(p.mastery * 0.35) - 5);
    if (!state.wrongIds.includes(q.id)) state.wrongIds.push(q.id);
  }
  const day = todayKey();
  const a = state.activity[day] || (state.activity[day] = { total: 0, correct: 0 });
  a.total += 1;
  if (full) a.correct += 1;
}

function submitAnswer(q, opts = {}) {
  const s = state.session;
  if (!s || s.finished || s.answers[q.id]) return;
  const revealed = !!opts.revealed;
  let result;
  if (q.type === 'cloze') {
    const inputs = (state.draft ? state.draft.inputs : []).map(x => (x || '').trim());
    if (!revealed && inputs.every(x => !x)) { toast('请先填写至少一个空'); return; }
    const details = q.blanks.map((b, i) => {
      const user = inputs[i] || '';
      const correct = revealed ? false : b.answers.some(a => normalizeAnswer(a) === normalizeAnswer(user));
      return { user, correct, answers: b.answers };
    });
    const correctCount = details.filter(d => d.correct).length;
    const total = q.blanks.length;
    const status = revealed ? 'revealed' : correctCount === total ? 'correct' : correctCount > 0 ? 'partial' : 'wrong';
    result = { type: 'cloze', status, selected: [], inputs, details, correctCount, total, revealed };
  } else {
    const selected = revealed ? [] : (state.draft ? state.draft.selected.slice().sort() : []);
    if (!revealed && !selected.length) { toast('请先选择答案'); return; }
    const correct = !revealed && selected.length === q.answer.length && selected.every(a => q.answer.includes(a));
    result = { type: q.type, status: revealed ? 'revealed' : correct ? 'correct' : 'wrong', selected, answer: q.answer.slice(), revealed };
  }
  s.answers[q.id] = result;
  applyResultToProgress(q, result);
  saveState();
  renderAll();
}

function renderFeedback(q, ans, isLast) {
  const p = getProgress(q.id);
  const titles = { correct: '回答正确', wrong: '回答错误', partial: '部分正确', revealed: '已查看答案' };
  const icons = { correct: '✓', wrong: '✗', partial: '◐', revealed: '!' };
  let score = '';
  if (q.type === 'cloze') score = `答对 ${ans.correctCount} / ${ans.total} 空`;
  else score = `正确答案：${q.answer.join('、')}`;
  const yourSelected = ans.selected || [];

  let body = '';
  if (q.type === 'cloze') {
    body += `<div class="blank-results">${q.blanks.map((b, i) => {
      const d = ans.details[i];
      if (d.correct) {
        return `<div class="blank-result"><span class="br-num">第${i + 1}空</span><div class="br-body"><span class="br-ok">✓ 正确：${escapeHtml(d.user)}</span></div></div>`;
      }
      const userTxt = d.user ? escapeHtml(d.user) : '未作答';
      const rightTxt = b.answers.map(escapeHtml).join(' / ');
      return `<div class="blank-result"><span class="br-num">第${i + 1}空</span><div class="br-body"><span class="your-ans">你的：<b>${userTxt}</b></span><span class="right-ans">正确：<b>${rightTxt}</b></span></div></div>`;
    }).join('')}</div>`;
    body += `<div class="full-answer" id="fullClozeAnswer"></div>`;
    body += `<details class="original"><summary>${q.custom ? '查看完整原文' : '查看教材完整原文'}</summary><div class="original-body">${escapeHtml(q.fullAnswer || '')}</div></details>`;
  } else {
    if (ans.status !== 'correct' && yourSelected.length) {
      body += `<div class="answer-line your-line">你的答案：<strong>${yourSelected.map(k => `${k}. ${escapeHtml(optionText(q, k))}`).join('；')}</strong></div>`;
    }
    body += `<div class="answer-line"><strong>正确答案：</strong>${q.answer.map(k => `<span class="answer-chip"><b>${k}</b> ${escapeHtml(optionText(q, k))}</span>`).join('')}</div>`;
  }

  const note = p.note || '';
  return `
    <div class="feedback ${ans.status}">
      <div class="feedback-head">
        <span class="feedback-icon" aria-hidden="true">${icons[ans.status]}</span>
        <span class="feedback-title">${titles[ans.status]}</span>
        <span class="feedback-score">${score}</span>
      </div>
      <div class="feedback-body">
        ${body}
        ${q.explanation ? `<div class="explain-line"><strong>解析：</strong>${escapeHtml(q.explanation)}</div>` : ''}
        <div class="source-line">来源：${q.courseShort} · ${q.section}</div>
        <details class="note-box" ${note ? 'open' : ''}>
          <summary>我的笔记${note ? ' · 已保存' : ''}</summary>
          <textarea data-note="${q.id}" placeholder="写下易错点、口诀或老师强调的话…">${escapeHtml(note)}</textarea>
        </details>
      </div>
      <div class="next-row">
        <button type="button" class="btn btn-primary" data-action="next">${isLast ? '查看本组结果' : '下一题'} →</button>
      </div>
    </div>
  `;
}

function fillFeedbackCloze(q) {
  const holder = document.getElementById('fullClozeAnswer');
  if (holder) buildClozeParagraphs(holder, q, [], 'filled', null);
}

function saveNote(id, value) {
  const p = state.progress[id] || (state.progress[id] = { seen: 0, correct: 0, wrong: 0, mastery: 0, streak: 0, wrongCount: 0, note: '', lastSeen: 0, lastStatus: '' });
  p.note = value.trim();
  saveState();
}

function saveCurrentDraft() {
  const s = state.session;
  if (!s || s.finished) return;
  const id = s.ids[s.index];
  if (!id || s.answers[id] || !state.draft) return;
  sessionDrafts.set(id, state.draft);
}

function goToQuestion(index) {
  const s = state.session;
  if (!s || s.finished) return;
  if (index < 0 || index >= s.ids.length || index === s.index) return;
  saveCurrentDraft();
  s.index = index;
  state.draft = null;
  saveState();
  renderAll();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function prevQuestion() {
  const s = state.session;
  if (!s || s.finished) return;
  goToQuestion(s.index - 1);
}

function nextQuestion() {
  const s = state.session;
  if (!s || s.finished) return;
  if (s.index >= s.ids.length - 1) {
    s.finished = true;
    s.finishedAt = Date.now();
    state.draft = null;
    sessionDrafts.clear();
    saveState();
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  goToQuestion(s.index + 1);
}

function exitQuiz() {
  showModal({
    title: '退出本组练习？',
    body: '当前这组题不会保留，但已经答过的题目会继续计入掌握度和错题本。',
    okText: '退出',
    danger: true,
    onOk: () => {
      state.session = null;
      state.draft = null;
      saveState();
      renderAll();
    },
  });
}

function renderSummaryView() {
  const s = state.session;
  const total = s.ids.length;
  const answeredList = s.ids.map(id => ({ id, ans: s.answers[id] })).filter(x => x.ans);
  const answered = answeredList.length;
  const correct = answeredList.filter(x => x.ans.status === 'correct').length;
  const wrongItems = answeredList.filter(x => x.ans.status !== 'correct');
  const accuracy = answered ? Math.round(correct / answered * 100) : 0;
  const seconds = Math.max(1, Math.round(((s.finishedAt || Date.now()) - s.startedAt) / 1000));
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  const message = accuracy >= 90 ? '太稳了，继续保持这个手感。' : accuracy >= 70 ? '整体不错，把错题再过一遍就稳了。' : '别慌，先把这组错题吃透，下次就会好很多。';
  const wrongHtml = wrongItems.map(({ id, ans }, i) => {
    const q = getSessionQuestion(BY_ID.get(id));
    if (!q) return '';
    let your = '';
    let right = '';
    if (q.type === 'cloze') {
      your = `答对 ${ans.correctCount} / ${ans.total} 空`;
      right = q.blanks.map(b => b.answers[0]).join('；');
    } else {
      your = ans.selected && ans.selected.length ? ans.selected.join('、') : '未作答';
      right = q.answer.map(k => `${k}. ${optionText(q, k)}`).join('；');
    }
    return `<div class="summary-item">
      <span class="si-num">${i + 1}</span>
      <div class="si-body">
        <div class="si-q">${escapeHtml(q.question)}</div>
        <div class="si-a">你的答案：<span style="color:var(--err)">${escapeHtml(your)}</span>　·　正确答案：<b>${escapeHtml(right)}</b></div>
      </div>
    </div>`;
  }).join('');

  return `
    <div class="summary">
      <div class="summary-card">
        <div class="summary-hero">
          <div class="score-ring" style="--pct:${accuracy}">
            <div class="score-ring-inner"><strong>${accuracy}%</strong><span>正确率</span></div>
          </div>
          <div class="summary-copy">
            <h2>本组完成</h2>
            <p>${message}</p>
          </div>
        </div>
        <div class="summary-stats">
          <div class="summary-stat"><strong>${correct}</strong><span>答对</span></div>
          <div class="summary-stat"><strong>${wrongItems.length}</strong><span>答错 / 未掌握</span></div>
          <div class="summary-stat"><strong>${answered}/${total}</strong><span>已完成</span></div>
          <div class="summary-stat"><strong>${mm}:${ss}</strong><span>用时</span></div>
        </div>
        ${wrongItems.length ? `
          <div class="summary-section-title">本组错题（${wrongItems.length}）</div>
          ${wrongHtml}
        ` : `<div class="summary-section-title">本组全对，没有错题。</div>`}
        <div class="summary-actions">
          ${wrongItems.length ? `<button class="btn btn-primary" type="button" data-action="retry-wrong">重练本组错题</button>` : ''}
          <button class="btn ${wrongItems.length ? 'btn-ghost' : 'btn-primary'}" type="button" data-action="again">再来一组</button>
          <button class="btn btn-ghost" type="button" data-action="back-setup">返回组题</button>
        </div>
      </div>
    </div>
  `;
}

function bindSummaryEvents(root) {
  const s = state.session;
  if (!s) return;
  const retry = root.querySelector('[data-action="retry-wrong"]');
  if (retry) retry.addEventListener('click', () => {
    const ids = s.ids.filter(id => s.answers[id] && s.answers[id].status !== 'correct');
    if (!ids.length) return;
    startQuiz({ ...s.config, range: 'all', count: ids.length }, ids);
  });
  const again = root.querySelector('[data-action="again"]');
  if (again) again.addEventListener('click', () => {
    // 单题试做（搜索/错题/收藏/自建里的「试做本题」）结束后，按组题页的筛选设置再来一组，而不是只出 1 题
    const cfg = s.config && Number(s.config.count) === 1
      ? { ...state.setup }
      : { ...s.config };
    if (cfg.range !== 'all') {
      const pool = selectQuestions(cfg);
      if (!pool.length) cfg.range = 'all';
    }
    startQuiz(cfg);
  });
  const back = root.querySelector('[data-action="back-setup"]');
  if (back) back.addEventListener('click', () => {
    state.session = null;
    state.draft = null;
    saveState();
    renderAll();
  });
}

function handleGlobalKeydown(e) {
  if (e.isComposing || e.keyCode === 229) return;
  if (!state.session || state.session.finished || state.tab !== 'quiz') return;
  const modal = document.getElementById('modal');
  if (modal && !modal.hidden) return;
  const t = e.target;
  const tag = t && t.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (tag === 'INPUT' && !t.classList.contains('blank-input')) return;
  const q = getSessionQuestion(BY_ID.get(state.session.ids[state.session.index]));
  if (!q) return;
  const ans = state.session.answers[q.id];
  const inputLike = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (e.key === 'ArrowLeft' && !inputLike) {
    e.preventDefault();
    prevQuestion();
    return;
  }
  if (e.key === 'ArrowRight' && !inputLike) {
    if (state.session.index < state.session.ids.length - 1 || ans) {
      e.preventDefault();
      nextQuestion();
    }
    return;
  }
  if (ans) {
    if (e.key === 'Enter') {
      if (tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A' || tag === 'INPUT') return;
      e.preventDefault();
      nextQuestion();
    }
    return;
  }
  if (q.type === 'cloze') {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitAnswer(q);
    }
    return;
  }
  const k = e.key.toUpperCase();
  let key = null;
  if (q.options.some(o => o.key === k)) key = k;
  else if (/^[1-9]$/.test(k)) {
    const idx = Number(k) - 1;
    if (idx < q.options.length) key = q.options[idx].key;
  }
  if (key) {
    e.preventDefault();
    selectOption(q, key);
    return;
  }
  if (e.key === 'Enter') {
    if (tag === 'BUTTON' && !t.closest('.option')) return;
    e.preventDefault();
    submitAnswer(q);
  }
}
