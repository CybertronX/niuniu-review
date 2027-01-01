/* ============================================================
   基础：数据、状态、工具、导航
   ============================================================ */

const DATA = window.QUIZ_DATA;
const BASE_QUESTIONS = DATA.questions;
let QUESTIONS = BASE_QUESTIONS.slice();
let BY_ID = new Map(QUESTIONS.map(q => [q.id, q]));
const COURSES = {
  ...DATA.meta.courses,
  own: { id: 'own', name: '我的题库', short: '自建', desc: '自己添加的题目' },
};
const CUSTOM_COURSE_RE = /^cc-[a-z0-9-]+$/i;
let ALL_COURSES = { ...COURSES };
const TYPE_NAMES = { single: '单选', multiple: '多选', judge: '判断', cloze: '填空' };
const TYPE_LABELS = { single: '单选题', multiple: '多选题', judge: '判断题', cloze: '填空题（简答挖空）' };
const STORAGE_KEY = 'final_quiz_state_v2';
const DEFAULT_SETUP = { course: 'all', types: [], range: 'all', count: 20, order: 'random', shuffleOptions: false };
const MASTERED_LINE = 80;

function normalizeCustomCourse(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && CUSTOM_COURSE_RE.test(raw.id) ? raw.id : '';
  const name = String(raw.name || '').trim().slice(0, 30);
  if (!id || !name) return null;
  const short = String(raw.short || '').trim().slice(0, 6) || name.slice(0, 4);
  return { id, name, short, createdAt: Number(raw.createdAt) || Date.now() };
}

function buildCourseMap(customCourses) {
  const map = { ...COURSES };
  (Array.isArray(customCourses) ? customCourses : []).forEach(c => {
    map[c.id] = { id: c.id, name: c.name, short: c.short, custom: true };
  });
  return map;
}

function syncCourseMap() {
  ALL_COURSES = buildCourseMap(state && Array.isArray(state.customCourses) ? state.customCourses : []);
}

function courseMeta(course) {
  const c = ALL_COURSES[course] || COURSES[course] || COURSES.own;
  return { name: c.name, short: c.short };
}

function courseTone(course) {
  return course === 'xin' ? 'xin' : course === 'gangyao' ? 'gangyao' : 'own';
}

function courseList() {
  const list = [
    { id: 'xin', name: DATA.meta.courses.xin.name, short: DATA.meta.courses.xin.short },
    { id: 'gangyao', name: DATA.meta.courses.gangyao.name, short: DATA.meta.courses.gangyao.short },
  ];
  const custom = state && Array.isArray(state.customCourses) ? state.customCourses : [];
  custom.forEach(c => list.push({ id: c.id, name: c.name, short: c.short }));
  if (QUESTIONS.some(q => q.course === 'own')) list.push({ id: 'own', name: '我的题库', short: '自建' });
  return list;
}

function normalizeCustomQuestion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : '';
  const type = ['single', 'multiple', 'judge', 'cloze'].includes(raw.type) ? raw.type : '';
  let course = typeof raw.course === 'string' && raw.course ? raw.course : 'own';
  if (!['own', 'xin', 'gangyao'].includes(course) && !(CUSTOM_COURSE_RE.test(course) && ALL_COURSES[course])) course = 'own';
  const question = String(raw.question || '').trim();
  if (!id || !type || !question) return null;
  const meta = courseMeta(course);
  const base = {
    id,
    custom: true,
    course,
    type,
    section: '自建题库',
    question,
    courseName: meta.name,
    courseShort: meta.short,
    typeName: TYPE_NAMES[type],
    explanation: String(raw.explanation || '').trim(),
    createdAt: Number(raw.createdAt) || Date.now(),
  };
  if (type === 'cloze') {
    const text = String(raw.text || '').trim();
    const prompt = String(raw.prompt || '').trim();
    const blanks = Array.isArray(raw.blanks) ? raw.blanks.map(b => ({
      answers: Array.isArray(b && b.answers) ? b.answers.map(x => String(x || '').trim()).filter(Boolean) : [],
      hint: String((b && b.hint) || '').trim(),
    })) : [];
    if (!text || !blanks.length || blanks.some(b => !b.answers.length)) return null;
    const filled = text.replace(/\{\{(\d+)\}\}/g, (_, n) => (blanks[Number(n) - 1] ? blanks[Number(n) - 1].answers[0] : ''));
    return { ...base, title: prompt || question, prompt, text, blanks, fullAnswer: String(raw.fullAnswer || '').trim() || filled };
  }
  const options = Array.isArray(raw.options) ? raw.options.map((o, i) => ({
    key: String((o && o.key) || String.fromCharCode(65 + i)).toUpperCase(),
    text: String((o && o.text) || '').trim(),
  })).filter(o => o.text) : [];
  const answer = Array.isArray(raw.answer) ? Array.from(new Set(raw.answer.map(x => String(x || '').toUpperCase()).filter(Boolean))).sort() : [];
  if (options.length < 2 || !answer.length || answer.some(k => !options.some(o => o.key === k))) return null;
  if (type === 'single' && answer.length !== 1) return null;
  if (type === 'multiple' && answer.length < 2) return null;
  if (type === 'judge' && answer.length !== 1) return null;
  return { ...base, options, answer };
}

function normalizeNote(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const content = String(raw.content || '').trim();
  if (!content) return null;
  const course = ['xin', 'gangyao', 'general'].includes(raw.course) ? raw.course : 'general';
  const now = Date.now();
  const title = String(raw.title || '').trim() || content.split('\n')[0].slice(0, 24);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : 'note-' + now.toString(36) + Math.random().toString(36).slice(2, 7),
    title,
    content,
    course,
    createdAt: Number(raw.createdAt) || now,
    updatedAt: Number(raw.updatedAt) || Number(raw.createdAt) || now,
  };
}

function refreshQuestionIndex() {
  syncCourseMap();
  const custom = state && Array.isArray(state.customQuestions) ? state.customQuestions : [];
  custom.forEach(q => {
    const meta = courseMeta(q.course);
    q.courseName = meta.name;
    q.courseShort = meta.short;
  });
  QUESTIONS = BASE_QUESTIONS.concat(custom);
  BY_ID = new Map(QUESTIONS.map(q => [q.id, q]));
}

/* 修复历史存档里格式不完整/版本不匹配的作答记录，避免渲染时整页空白 */
function sanitizeSessionAnswers() {
  const s = state && state.session;
  if (!s) return;
  if (!s.answers || typeof s.answers !== 'object' || Array.isArray(s.answers)) s.answers = {};
  if (!s.optionOrders || typeof s.optionOrders !== 'object') s.optionOrders = {};
  if (!s.config || typeof s.config !== 'object') s.config = { ...state.setup };
  Object.keys(s.answers).forEach(id => {
    const a = s.answers[id];
    const q = BY_ID.get(id);
    let ok = !!(a && typeof a === 'object' && typeof a.status === 'string');
    if (ok && q && q.type === 'cloze') {
      ok = Array.isArray(q.blanks) && Array.isArray(a.details) && a.details.length === q.blanks.length &&
        a.details.every(d => d && typeof d === 'object' && typeof d.correct === 'boolean');
      if (ok) {
        a.inputs = Array.isArray(a.inputs) ? a.inputs : a.details.map(d => d.user || '');
        a.total = q.blanks.length;
        a.correctCount = a.details.filter(d => d.correct).length;
      }
    } else if (ok && q && Array.isArray(q.options)) {
      ok = Array.isArray(a.selected);
      if (ok) a.selected = a.selected.filter(k => q.options.some(o => o.key === k));
    }
    if (!ok) delete s.answers[id];
  });
}

function defaultState() {
  return {
    theme: 'light',
    tab: 'quiz',
    setup: { ...DEFAULT_SETUP },
    progress: {},
    wrongIds: [],
    favIds: [],
    activity: {},
    session: null,
    draft: null,
    customCourses: [],
    customQuestions: [],
    notes: [],
  };
}

function loadState() {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; } catch (e) { raw = {}; }
  const base = defaultState();
  const rawSetup = raw.setup && typeof raw.setup === 'object' ? { ...raw.setup } : {};
  if (!Array.isArray(rawSetup.types)) {
    rawSetup.types = rawSetup.type && rawSetup.type !== 'all' ? [rawSetup.type] : [];
  }
  delete rawSetup.type;
  const customCourses = Array.isArray(raw.customCourses) ? raw.customCourses.map(normalizeCustomCourse).filter(Boolean) : [];
  ALL_COURSES = buildCourseMap(customCourses);
  const customQuestions = Array.isArray(raw.customQuestions) ? raw.customQuestions.map(normalizeCustomQuestion).filter(Boolean) : [];
  const notes = Array.isArray(raw.notes) ? raw.notes.map(normalizeNote).filter(Boolean) : [];
  const validIds = new Set(BASE_QUESTIONS.map(q => q.id).concat(customQuestions.map(q => q.id)));
  const validCourses = new Set(['all', 'xin', 'gangyao', 'own'].concat(customCourses.map(c => c.id)));
  const s = {
    ...base,
    ...raw,
    setup: { ...base.setup, ...rawSetup },
    progress: raw.progress && typeof raw.progress === 'object' ? raw.progress : {},
    wrongIds: Array.isArray(raw.wrongIds) ? raw.wrongIds.filter(id => validIds.has(id)) : [],
    favIds: Array.isArray(raw.favIds) ? raw.favIds.filter(id => validIds.has(id)) : [],
    activity: raw.activity && typeof raw.activity === 'object' ? raw.activity : {},
    session: raw.session && Array.isArray(raw.session.ids) ? raw.session : null,
    draft: null,
    customCourses,
    customQuestions,
    notes,
  };
  if (!validCourses.has(s.setup.course)) s.setup.course = 'all';
  const validTypes = ['single', 'multiple', 'judge', 'cloze'];
  s.setup.types = s.setup.types.filter(t => validTypes.includes(t));
  s.setup.shuffleOptions = s.setup.shuffleOptions === true || s.setup.shuffleOptions === 'true';
  if (!['quiz', 'recite', 'search', 'wrong', 'fav', 'stats', 'custom'].includes(s.tab)) s.tab = 'quiz';
  if (s.session) {
    s.session.ids = s.session.ids.filter(id => validIds.has(id));
    if (!s.session.ids.length) s.session = null;
    else {
      s.session.index = Math.max(0, Math.min(Number(s.session.index) || 0, s.session.ids.length - 1));
      s.session.answers = s.session.answers || {};
      s.session.optionOrders = s.session.optionOrders && typeof s.session.optionOrders === 'object' ? s.session.optionOrders : {};
    }
  }
  if (s.theme !== 'dark' && s.theme !== 'light') s.theme = base.theme;
  return s;
}

let state = loadState();
refreshQuestionIndex();
sanitizeSessionAnswers();
let noteSaveTimer = null;
let toastTimer = null;
let reciteRevealed = {};
let reciteCourse = 'all';
let wrongCourse = 'all';
let favCourse = 'all';
let customTab = 'questions';
let editingQuestionId = null;
let editingNoteId = null;
let customCourse = 'own';
let customTypeMode = 'auto';
let noteCourse = 'general';
let uploadPreview = null;
let uploadBusy = false;
let customListExpanded = false;

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, draft: null }));
  } catch (e) { /* 存储不可用时静默降级 */ }
}

function getProgress(id) {
  return state.progress[id] || { seen: 0, correct: 0, wrong: 0, mastery: 0, streak: 0, wrongCount: 0, note: '', lastSeen: 0, lastStatus: '' };
}

function todayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (todayKey(d) === todayKey(now)) return `今天 ${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalizeAnswer(str) {
  return String(str == null ? '' : str)
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, '')
    .replace(/[\s，。、；：？！“”‘’"'（）()《》〈〉,.;:?!·\-—…]/g, '')
    .toLowerCase();
}

function toast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1900);
}

let modalAction = null;
function closeModal() {
  const modal = document.getElementById('modal');
  if (modal) modal.hidden = true;
  modalAction = null;
}
function showModal({ title, body, okText = '确定', cancelText = '取消', altText = '', altDanger = false, danger = true, onOk, onAlt }) {
  const modal = document.getElementById('modal');
  if (!modal) return;
  document.getElementById('modalTitle').textContent = title || '确认操作';
  document.getElementById('modalBody').textContent = body || '';
  const ok = document.getElementById('modalOk');
  const cancel = document.getElementById('modalCancel');
  const actions = ok.parentElement;
  let alt = document.getElementById('modalAlt');
  if (!alt) {
    alt = document.createElement('button');
    alt.id = 'modalAlt';
    alt.type = 'button';
    actions.insertBefore(alt, cancel);
  }
  if (altText) {
    alt.textContent = altText;
    alt.className = 'btn btn-ghost' + (altDanger ? ' alt-danger' : '');
    alt.hidden = false;
    alt.onclick = () => { const fn = onAlt; closeModal(); if (fn) fn(); };
  } else {
    alt.hidden = true;
    alt.onclick = null;
  }
  ok.textContent = okText;
  ok.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
  cancel.textContent = cancelText;
  modalAction = onOk || null;
  ok.onclick = () => { const fn = modalAction; closeModal(); if (fn) fn(); };
  cancel.onclick = closeModal;
  modal.onclick = e => { if (e.target === modal) closeModal(); };
  modal.hidden = false;
}

function renderHeaderBadges() {
  const bw = document.getElementById('badgeWrong');
  const bf = document.getElementById('badgeFav');
  if (bw) { bw.textContent = String(state.wrongIds.length); bw.hidden = state.wrongIds.length === 0; }
  if (bf) { bf.textContent = String(state.favIds.length); bf.hidden = state.favIds.length === 0; }
}

function updateTodayPill() {
  const el = document.getElementById('todayPill');
  if (!el) return;
  const today = state.activity[todayKey()] || { total: 0, correct: 0 };
  el.textContent = `今日 ${today.total} 题`;
}

function toggleFav(id, btn) {
  const i = state.favIds.indexOf(id);
  if (i >= 0) {
    state.favIds.splice(i, 1);
    toast('已取消收藏');
  } else {
    state.favIds.push(id);
    toast('已收藏，可在收藏夹里找到');
  }
  saveState();
  renderHeaderBadges();
  if (btn) {
    const active = state.favIds.includes(id);
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
    btn.setAttribute('aria-label', active ? '取消收藏' : '收藏本题');
    btn.title = active ? '取消收藏' : '收藏本题';
  }
  renderFavView();
}

function switchTab(tab) {
  state.tab = tab;
  saveState();
  renderAll();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderViewSafe(tab, fn) {
  const el = document.getElementById('view-' + tab);
  if (!el) return;
  try {
    fn();
  } catch (err) {
    console.error('[牛牛复习] 渲染异常：' + tab, err);
    const msg = (err && (err.message || String(err))) || '未知错误';
    el.innerHTML = `
      <div class="empty-state render-error">
        <h3>这一块加载出错了</h3>
        <p>错误信息：<code>${escapeHtml(msg)}</code></p>
        <p>多数是本机「当前这一组练习」的旧存档格式不兼容导致的，做题记录、错题、收藏、自建题库和笔记都不受影响。</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:12px">
          <button class="btn btn-primary" type="button" data-repair="1">修复并重试</button>
          <button class="btn btn-ghost" type="button" data-hard-reload="1">强制刷新</button>
        </div>
      </div>`;
    const repair = el.querySelector('[data-repair]');
    if (repair) repair.addEventListener('click', () => {
      state.session = null;
      state.draft = null;
      sanitizeSessionAnswers();
      saveState();
      renderAll();
      toast('已修复，练习记录未受影响');
    });
    const reload = el.querySelector('[data-hard-reload]');
    if (reload) reload.addEventListener('click', () => {
      location.href = location.pathname + '?r=' + Date.now();
    });
  }
}

function renderAll() {
  document.documentElement.dataset.theme = state.theme;
  document.querySelectorAll('.tab').forEach(t => {
    const on = t.dataset.tab === state.tab;
    t.classList.toggle('active', on);
    t.setAttribute('aria-current', on ? 'page' : 'false');
  });
  ['quiz', 'recite', 'search', 'wrong', 'fav', 'custom', 'stats'].forEach(tab => {
    const el = document.getElementById('view-' + tab);
    if (el) el.hidden = tab !== state.tab;
  });
  renderHeaderBadges();
  updateTodayPill();
  renderViewSafe('quiz', renderQuizView);
  renderViewSafe('recite', renderReciteView);
  renderViewSafe('search', renderSearchView);
  renderViewSafe('wrong', renderWrongView);
  renderViewSafe('fav', renderFavView);
  renderViewSafe('custom', renderCustomView);
  renderViewSafe('stats', renderStatsView);
}

/* ============================================================
   背知识点：简答 / 论述挖空
   ============================================================ */

function renderClozeStaticHtml(q, revealAll) {
  return q.text.split('\n').map(part => {
    const tokens = part.split(/\{\{(\d+)\}\}/);
    let html = '';
    tokens.forEach((tok, i) => {
      if (i % 2 === 0) { html += escapeHtml(tok); return; }
      const idx = Number(tok) - 1;
      const key = q.id + ':' + idx;
      const shown = revealAll || reciteRevealed[key];
      const answer = q.blanks[idx].answers[0];
      html += `<button type="button" class="cloze-blank-btn${shown ? ' revealed' : ''}" data-qid="${q.id}" data-idx="${idx}" title="${shown ? '已显示' : '点击显示关键词'}">${shown ? escapeHtml(answer) : '点击显示'}</button>`;
    });
    return `<p>${html}</p>`;
  }).join('');
}

function renderReciteView() {
  const root = document.getElementById('view-recite');
  if (!root) return;
  const allCloze = QUESTIONS.filter(q => q.type === 'cloze');
  const courseOptions = courseList();
  if (reciteCourse !== 'all' && !courseOptions.some(c => c.id === reciteCourse)) reciteCourse = 'all';
  const list = allCloze.filter(q => reciteCourse === 'all' || q.course === reciteCourse);
  const customCloze = allCloze.filter(q => q.custom).length;
  const chip = (value, label, count) =>
    `<button type="button" class="chip${reciteCourse === value ? ' active' : ''}" data-recite-course="${value}">${label}<span class="chip-count">${count}</span></button>`;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">简答 · 论述挖空背诵</h1>
        <p class="page-sub">把关键词遮住，先在心里默背，再点开对照。共 ${allCloze.length} 张挖空卡${customCloze ? `（含自建/上传 ${customCloze} 张）` : ''}，覆盖题库里的全部简答与论述题。</p>
      </div>
    </div>
    <div class="recite-toolbar">
      <div class="chip-row">
        ${chip('all', '全部', allCloze.length)}
        ${courseOptions.map(c => chip(c.id, c.short, allCloze.filter(q => q.course === c.id).length)).join('')}
      </div>
      <button type="button" class="btn btn-ghost btn-sm" data-action="recite-reset">全部重新遮挡</button>
    </div>
    ${list.length ? `<div class="recite-grid">${list.map(q => {
      const cardRevealed = q.blanks.every((_, idx) => reciteRevealed[q.id + ':' + idx]);
      return `
        <article class="recite-card" data-card="${q.id}">
          <div class="recite-card-head">
            <span class="badge badge-course ${courseTone(q.course)}">${q.courseShort}</span>
            <span class="badge badge-type">${escapeHtml(q.section.replace(' · 挖空', ''))}</span>
          </div>
          <h3>${escapeHtml(q.title)}</h3>
          <div class="recite-text">${renderClozeStaticHtml(q, false)}</div>
          <div class="recite-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-action="reveal-card" data-qid="${q.id}" ${cardRevealed ? 'disabled' : ''}>显示本卡全部</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="hide-card" data-qid="${q.id}">重新遮挡</button>
            <button type="button" class="link-btn" data-action="toggle-original" data-qid="${q.id}">完整原文</button>
          </div>
          <div class="original" data-original="${q.id}" hidden>
            <div class="original-body">${escapeHtml(q.fullAnswer || '')}</div>
          </div>
        </article>`;
    }).join('')}</div>` : `<div class="empty-state"><h3>这个分类下没有内容</h3><p>换一个题库分类看看。</p></div>`}
  `;

  root.onclick = e => {
    const courseBtn = e.target.closest('[data-recite-course]');
    if (courseBtn) { reciteCourse = courseBtn.dataset.reciteCourse; renderReciteView(); return; }
    const reset = e.target.closest('[data-action="recite-reset"]');
    if (reset) {
      list.forEach(q => q.blanks.forEach((_, idx) => { delete reciteRevealed[q.id + ':' + idx]; }));
      renderReciteView();
      return;
    }
    const blankBtn = e.target.closest('.cloze-blank-btn');
    if (blankBtn) {
      const { qid, idx } = blankBtn.dataset;
      reciteRevealed[qid + ':' + idx] = true;
      const q = BY_ID.get(qid);
      blankBtn.classList.add('revealed');
      blankBtn.textContent = q.blanks[Number(idx)].answers[0];
      blankBtn.title = '已显示';
      return;
    }
    const revealCard = e.target.closest('[data-action="reveal-card"]');
    if (revealCard) {
      const qid = revealCard.dataset.qid;
      const q = BY_ID.get(qid);
      q.blanks.forEach((_, idx) => { reciteRevealed[qid + ':' + idx] = true; });
      const card = root.querySelector(`.recite-card[data-card="${qid}"]`);
      if (card) {
        card.querySelectorAll('.cloze-blank-btn').forEach(btn => {
          const idx = Number(btn.dataset.idx);
          btn.classList.add('revealed');
          btn.textContent = q.blanks[idx].answers[0];
          btn.title = '已显示';
        });
        revealCard.disabled = true;
      }
      return;
    }
    const hideCard = e.target.closest('[data-action="hide-card"]');
    if (hideCard) {
      const qid = hideCard.dataset.qid;
      const q = BY_ID.get(qid);
      q.blanks.forEach((_, idx) => { delete reciteRevealed[qid + ':' + idx]; });
      const card = root.querySelector(`.recite-card[data-card="${qid}"]`);
      if (card) {
        card.querySelectorAll('.cloze-blank-btn').forEach(btn => {
          btn.classList.remove('revealed');
          btn.textContent = '点击显示';
          btn.title = '点击显示关键词';
        });
        const revealBtn = card.querySelector('[data-action="reveal-card"]');
        if (revealBtn) revealBtn.disabled = false;
      }
      return;
    }
    const toggleOriginal = e.target.closest('[data-action="toggle-original"]');
    if (toggleOriginal) {
      const qid = toggleOriginal.dataset.qid;
      const card = root.querySelector(`.recite-card[data-card="${qid}"]`);
      const original = card && card.querySelector(`.original[data-original="${qid}"]`);
      if (original) original.hidden = !original.hidden;
    }
  };
}

/* ============================================================
   通用：题目列表（错题本 / 收藏夹）
   ============================================================ */

function correctAnswerHtml(q) {
  if (q.type === 'cloze') {
    return q.blanks.map((b, i) => `第${i + 1}空：${escapeHtml(b.answers[0])}`).join('；');
  }
  return q.answer.map(k => `<b>${k}</b> ${escapeHtml(optionText(q, k))}`).join('；');
}

function renderQuestionListItem(q, opts = {}) {
  const p = getProgress(q.id);
  const answer = correctAnswerHtml(q);
  const meta = opts.meta || '';
  return `
    <article class="question-item">
      <div class="qi-head">
        <span class="badge badge-course ${courseTone(q.course)}">${q.courseShort}</span>
        <span class="badge badge-type type-${q.type}">${q.typeName}</span>
        ${meta}
        <span class="qi-spacer"></span>
        ${opts.headExtra || ''}
      </div>
      <div class="qi-question">${escapeHtml(q.question)}</div>
      <div class="qi-answer">正确答案：${answer}</div>
      ${q.explanation ? `<div class="qi-explain">解析：${escapeHtml(q.explanation)}</div>` : ''}
      <div class="qi-actions">
        ${opts.actions || ''}
      </div>
    </article>
  `;
}

/* ============================================================
   错题本
   ============================================================ */

function renderWrongView() {
  const root = document.getElementById('view-wrong');
  if (!root) return;
  const allWrong = state.wrongIds.slice().reverse().map(id => BY_ID.get(id)).filter(Boolean);
  const courseOptions = courseList();
  if (wrongCourse !== 'all' && !courseOptions.some(c => c.id === wrongCourse)) wrongCourse = 'all';
  const list = allWrong.filter(q => wrongCourse === 'all' || q.course === wrongCourse);
  const chip = (value, label, count) =>
    `<button type="button" class="chip${wrongCourse === value ? ' active' : ''}" data-wrong-course="${value}">${label}<span class="chip-count">${count}</span></button>`;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">错题本</h1>
        <p class="page-sub">答错或部分正确的题会自动收进来；重做答对后自动移出。也可以手动移出已经掌握的题。</p>
      </div>
    </div>
    <div class="list-toolbar">
      <div class="chip-row">
        ${chip('all', '全部', allWrong.length)}
        ${courseOptions.map(c => chip(c.id, c.short, allWrong.filter(q => q.course === c.id).length)).join('')}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${allWrong.length ? `<button type="button" class="link-btn" data-action="clear-wrong">清空错题本</button>` : ''}
        <button type="button" class="btn btn-primary btn-sm" data-action="practice-wrong" ${list.length ? '' : 'disabled'}>错题重练</button>
      </div>
    </div>
    ${list.length ? `<div class="question-list">${list.map(q => {
      const p = getProgress(q.id);
      return renderQuestionListItem(q, {
        meta: `<span class="badge badge-type">错 ${p.wrongCount || 1} 次</span>${p.lastSeen ? `<span class="badge badge-soft">${formatTime(p.lastSeen)}</span>` : ''}`,
        actions: `
          <button type="button" class="btn btn-primary btn-sm" data-action="redo-one" data-id="${q.id}">重做本题</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="remove-wrong" data-id="${q.id}">移出错题本</button>`,
      });
    }).join('')}</div>` : `
      <div class="empty-state">
        <div class="empty-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16l-7-3.5L5 20V4Z"/><path d="m9 9 6 6m0-6-6 6"/></svg></div>
        <h3>${allWrong.length ? '这个分类下没有错题' : '错题本还是空的'}</h3>
        <p>${allWrong.length ? '换一个题库分类，或者去刷一组新题。' : '去刷一组题，答错或部分正确的题会自动收进来；重做答对后会自动移出。'}</p>
        <button type="button" class="btn btn-primary" data-action="go-quiz">去刷题</button>
      </div>`}
  `;

  root.onclick = e => {
    const courseBtn = e.target.closest('[data-wrong-course]');
    if (courseBtn) { wrongCourse = courseBtn.dataset.wrongCourse; renderWrongView(); return; }
    const go = e.target.closest('[data-action="go-quiz"]');
    if (go) { switchTab('quiz'); return; }
    const practice = e.target.closest('[data-action="practice-wrong"]');
    if (practice) {
      startQuiz({ ...state.setup, course: wrongCourse, types: [], range: 'wrong', count: 'all', order: 'random' });
      return;
    }
    const redo = e.target.closest('[data-action="redo-one"]');
    if (redo) {
      const id = redo.dataset.id;
      startQuiz({ ...state.setup, range: 'all', count: 1, order: 'random' }, [id]);
      return;
    }
    const remove = e.target.closest('[data-action="remove-wrong"]');
    if (remove) {
      const id = remove.dataset.id;
      state.wrongIds = state.wrongIds.filter(x => x !== id);
      saveState();
      renderAll();
      toast('已移出错题本');
      return;
    }
    const clear = e.target.closest('[data-action="clear-wrong"]');
    if (clear) {
      showModal({
        title: '清空错题本？',
        body: '会清空当前所有错题记录，但不会影响已练题数和正确率统计。',
        okText: '清空',
        danger: true,
        onOk: () => {
          state.wrongIds = [];
          saveState();
          renderAll();
          toast('错题本已清空');
        },
      });
    }
  };
}

/* ============================================================
   收藏夹
   ============================================================ */

function renderFavView() {
  const root = document.getElementById('view-fav');
  if (!root) return;
  const allFav = state.favIds.slice().reverse().map(id => BY_ID.get(id)).filter(Boolean);
  const courseOptions = courseList();
  if (favCourse !== 'all' && !courseOptions.some(c => c.id === favCourse)) favCourse = 'all';
  const list = allFav.filter(q => favCourse === 'all' || q.course === favCourse);
  const chip = (value, label, count) =>
    `<button type="button" class="chip${favCourse === value ? ' active' : ''}" data-fav-course="${value}">${label}<span class="chip-count">${count}</span></button>`;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">收藏夹</h1>
        <p class="page-sub">刷题时点右上角的星标，把易错题、重点题收进来，考前集中刷一遍。</p>
      </div>
    </div>
    <div class="list-toolbar">
      <div class="chip-row">
        ${chip('all', '全部', allFav.length)}
        ${courseOptions.map(c => chip(c.id, c.short, allFav.filter(q => q.course === c.id).length)).join('')}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${allFav.length ? `<button type="button" class="link-btn" data-action="clear-fav">清空收藏</button>` : ''}
        <button type="button" class="btn btn-primary btn-sm" data-action="practice-fav" ${list.length ? '' : 'disabled'}>刷收藏题</button>
      </div>
    </div>
    ${list.length ? `<div class="question-list">${list.map(q => renderQuestionListItem(q, {
      actions: `
        <button type="button" class="btn btn-primary btn-sm" data-action="redo-one" data-id="${q.id}">做这题</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="unfav" data-id="${q.id}">取消收藏</button>`,
    })).join('')}</div>` : `
      <div class="empty-state">
        <div class="empty-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.8 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7L6.8 20l1-5.9L3.5 10l5.9-.9L12 3.8Z"/></svg></div>
        <h3>${allFav.length ? '这个分类下没有收藏' : '还没有收藏题目'}</h3>
        <p>${allFav.length ? '换一个题库分类看看。' : '刷题时点右上角的星标，就能把好题收进来，之后在这里集中重做。'}</p>
        <button type="button" class="btn btn-primary" data-action="go-quiz">去刷题</button>
      </div>`}
  `;

  root.onclick = e => {
    const courseBtn = e.target.closest('[data-fav-course]');
    if (courseBtn) { favCourse = courseBtn.dataset.favCourse; renderFavView(); return; }
    const go = e.target.closest('[data-action="go-quiz"]');
    if (go) { switchTab('quiz'); return; }
    const practice = e.target.closest('[data-action="practice-fav"]');
    if (practice) {
      startQuiz({ ...state.setup, course: favCourse, types: [], range: 'fav', count: 'all', order: 'random' });
      return;
    }
    const redo = e.target.closest('[data-action="redo-one"]');
    if (redo) {
      const id = redo.dataset.id;
      startQuiz({ ...state.setup, range: 'all', count: 1, order: 'random' }, [id]);
      return;
    }
    const unfav = e.target.closest('[data-action="unfav"]');
    if (unfav) {
      const id = unfav.dataset.id;
      state.favIds = state.favIds.filter(x => x !== id);
      saveState();
      renderAll();
      toast('已取消收藏');
      return;
    }
    const clear = e.target.closest('[data-action="clear-fav"]');
    if (clear) {
      showModal({
        title: '清空收藏夹？',
        body: '会移除所有已收藏的题目，练习记录不受影响。',
        okText: '清空',
        danger: true,
        onOk: () => {
          state.favIds = [];
          saveState();
          renderAll();
          toast('收藏夹已清空');
        },
      });
    }
  };
}

/* ============================================================
   数据备份与恢复
   ============================================================ */

function buildBackupPayload() {
  return {
    app: '牛牛复习',
    kind: 'niuniu-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      customCourses: state.customCourses,
      customQuestions: state.customQuestions,
      notes: state.notes,
      progress: state.progress,
      wrongIds: state.wrongIds,
      favIds: state.favIds,
      activity: state.activity,
      setup: state.setup,
      theme: state.theme,
    },
  };
}

function exportBackup() {
  const payload = buildBackupPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  const a = document.createElement('a');
  a.href = url;
  a.download = `牛牛复习备份-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast(`已导出备份：自建 ${state.customQuestions.length} 题、笔记 ${state.notes.length} 条`);
}

function normalizeBackupData(parsed) {
  const data = parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: '备份文件格式不正确' };
  const keys = ['customCourses', 'customQuestions', 'notes', 'progress', 'wrongIds', 'favIds', 'activity', 'setup', 'theme'];
  if (!keys.some(k => k in data)) return { error: '没有在文件中识别到备份数据' };
  const present = {};
  keys.forEach(k => { present[k] = k in data; });

  const customCourses = present.customCourses && Array.isArray(data.customCourses) ? data.customCourses.map(normalizeCustomCourse).filter(Boolean) : [];
  const effectiveCourses = present.customCourses ? customCourses : state.customCourses;
  ALL_COURSES = buildCourseMap(effectiveCourses);
  const customQuestions = present.customQuestions && Array.isArray(data.customQuestions) ? data.customQuestions.map(normalizeCustomQuestion).filter(Boolean) : [];
  const notes = present.notes && Array.isArray(data.notes) ? data.notes.map(normalizeNote).filter(Boolean) : [];
  const effectiveCustom = present.customQuestions ? customQuestions : state.customQuestions;
  const validIds = new Set(BASE_QUESTIONS.map(q => q.id).concat(effectiveCustom.map(q => q.id)));

  const progress = {};
  if (data.progress && typeof data.progress === 'object' && !Array.isArray(data.progress)) {
    Object.keys(data.progress).forEach(id => {
      if (validIds.has(id) && data.progress[id] && typeof data.progress[id] === 'object') progress[id] = data.progress[id];
    });
  }
  const activity = {};
  if (data.activity && typeof data.activity === 'object' && !Array.isArray(data.activity)) {
    Object.keys(data.activity).forEach(k => {
      const v = data.activity[k];
      if (v && typeof v === 'object') activity[k] = { total: Number(v.total) || 0, correct: Number(v.correct) || 0 };
    });
  }
  const wrongIds = Array.isArray(data.wrongIds) ? Array.from(new Set(data.wrongIds.filter(id => validIds.has(id)))) : [];
  const favIds = Array.isArray(data.favIds) ? Array.from(new Set(data.favIds.filter(id => validIds.has(id)))) : [];

  let setup = null;
  if (data.setup && typeof data.setup === 'object' && !Array.isArray(data.setup)) {
    const raw = { ...data.setup };
    if (!Array.isArray(raw.types)) raw.types = raw.type && raw.type !== 'all' ? [raw.type] : [];
    delete raw.type;
    raw.types = raw.types.filter(t => ['single', 'multiple', 'judge', 'cloze'].includes(t));
    raw.shuffleOptions = raw.shuffleOptions === true || raw.shuffleOptions === 'true';
    const allowedCourses = new Set(['all', 'xin', 'gangyao', 'own'].concat(effectiveCourses.map(c => c.id)));
    if (!allowedCourses.has(raw.course)) raw.course = 'all';
    if (raw.course === 'own' && !effectiveCustom.some(q => q.course === 'own')) raw.course = 'all';
    if (!['all', 'unseen', 'wrong', 'fav', 'weak'].includes(raw.range)) raw.range = 'all';
    if (!['random', 'sequential'].includes(raw.order)) raw.order = 'random';
    const validCounts = ['all', 10, 20, 40];
    if (!validCounts.includes(raw.count) && !validCounts.includes(Number(raw.count))) raw.count = 20;
    else if (raw.count !== 'all') raw.count = Number(raw.count);
    setup = { ...DEFAULT_SETUP, ...raw };
  }
  const theme = data.theme === 'dark' || data.theme === 'light' ? data.theme : null;
  const hasLearning = ['progress', 'wrongIds', 'favIds', 'activity'].some(k => present[k]);
  ALL_COURSES = buildCourseMap(state.customCourses);
  return { customCourses, customQuestions, notes, progress, activity, wrongIds, favIds, setup, theme, hasLearning, present };
}

function mergeBackupData(result) {
  if (result.present.customCourses && result.customCourses.length) {
    const ids = new Set(state.customCourses.map(c => c.id));
    result.customCourses.forEach(c => { if (!ids.has(c.id)) { state.customCourses.push(c); ids.add(c.id); } });
  }
  if (result.present.customQuestions && result.customQuestions.length) {
    const ids = new Set(state.customQuestions.map(q => q.id));
    result.customQuestions.forEach(q => { if (!ids.has(q.id)) { state.customQuestions.push(q); ids.add(q.id); } });
  }
  if (result.present.notes && result.notes.length) {
    const ids = new Set(state.notes.map(n => n.id));
    const sigs = new Set(state.notes.map(n => n.title + '\u0001' + n.content));
    result.notes.forEach(n => {
      const sig = n.title + '\u0001' + n.content;
      if (ids.has(n.id) || sigs.has(sig)) return;
      state.notes.push(n);
      ids.add(n.id);
      sigs.add(sig);
    });
  }
  if (result.present.progress) {
    Object.keys(result.progress).forEach(id => {
      const inc = result.progress[id];
      const cur = state.progress[id];
      if (!cur) { state.progress[id] = inc; return; }
      ['seen', 'correct', 'wrong', 'wrongCount', 'streak'].forEach(k => {
        cur[k] = Math.max(Number(cur[k]) || 0, Number(inc[k]) || 0);
      });
      cur.mastery = Math.max(Number(cur.mastery) || 0, Number(inc.mastery) || 0);
      cur.lastSeen = Math.max(Number(cur.lastSeen) || 0, Number(inc.lastSeen) || 0);
      if (!cur.note && inc.note) cur.note = inc.note;
      if (!cur.lastStatus && inc.lastStatus) cur.lastStatus = inc.lastStatus;
    });
  }
  if (result.present.wrongIds) {
    const set = new Set(state.wrongIds);
    result.wrongIds.forEach(id => set.add(id));
    state.wrongIds = Array.from(set);
  }
  if (result.present.favIds) {
    const set = new Set(state.favIds);
    result.favIds.forEach(id => set.add(id));
    state.favIds = Array.from(set);
  }
  if (result.present.activity) {
    Object.keys(result.activity).forEach(k => {
      const inc = result.activity[k];
      const cur = state.activity[k];
      if (!cur) { state.activity[k] = { total: inc.total, correct: inc.correct }; return; }
      cur.total = Math.max(Number(cur.total) || 0, Number(inc.total) || 0);
      cur.correct = Math.max(Number(cur.correct) || 0, Number(inc.correct) || 0);
    });
  }
  state.session = null;
  state.draft = null;
  refreshQuestionIndex();
  saveState();
  renderAll();
}

function handleBackupFile(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) { toast('备份文件过大（超过 5MB）'); return; }
  const reader = new FileReader();
  reader.onload = () => {
    let parsed;
    try { parsed = JSON.parse(String(reader.result || '')); }
    catch (e) { toast('备份文件不是有效的 JSON'); return; }
    const result = normalizeBackupData(parsed);
    if (result.error) { toast(result.error); return; }
    const learningText = result.hasLearning ? '、学习记录' : '';
    const importQ = result.present.customQuestions ? result.customQuestions.length : state.customQuestions.length;
    const importN = result.present.notes ? result.notes.length : state.notes.length;
    const coverParts = [];
    if (result.present.customCourses || result.present.customQuestions) coverParts.push('自建题库');
    if (result.present.notes) coverParts.push('笔记');
    if (result.hasLearning) coverParts.push('学习记录');
    const beforeWrong = state.wrongIds.length;
    const beforeSeen = Object.keys(state.progress).length;
    showModal({
      title: '导入备份',
      body: `备份包含：自建题目 ${importQ} 道、笔记 ${importN} 条${learningText}。\n\n推荐「合并导入」：把备份内容追加到当前数据（当前错题 ${beforeWrong} 题、有记录的题 ${beforeSeen} 道），重复的自动跳过，不会清除任何已有做题数据。\n「覆盖导入」会用备份完全替换当前记录，无法撤销。`,
      okText: '合并导入',
      danger: false,
      onOk: () => {
        mergeBackupData(result);
        toast(`已合并导入：错题 ${state.wrongIds.length} 题、自建 ${state.customQuestions.length} 道、笔记 ${state.notes.length} 条`);
      },
      altText: '覆盖导入',
      altDanger: true,
      onAlt: () => {
        showModal({
          title: '确认覆盖导入？',
          body: `将用备份替换当前的${coverParts.join('、')}（当前自建 ${state.customQuestions.length} 题、笔记 ${state.notes.length} 条、错题 ${beforeWrong} 题），此操作不可撤销。若只想追加，请返回上一页选择「合并导入」。`,
          okText: '确认覆盖',
          danger: true,
          onOk: () => {
            if (result.present.customCourses) state.customCourses = result.customCourses;
            if (result.present.customQuestions) state.customQuestions = result.customQuestions;
            if (result.present.notes) state.notes = result.notes;
            if (result.present.progress) state.progress = result.progress;
            if (result.present.wrongIds) state.wrongIds = result.wrongIds;
            if (result.present.favIds) state.favIds = result.favIds;
            if (result.present.activity) state.activity = result.activity;
            if (result.setup) state.setup = result.setup;
            if (result.theme) {
              state.theme = result.theme;
              document.documentElement.dataset.theme = state.theme;
            }
            state.session = null;
            state.draft = null;
            refreshQuestionIndex();
            saveState();
            renderAll();
            toast(`已覆盖导入：自建 ${state.customQuestions.length} 题、笔记 ${state.notes.length} 条`);
          },
        });
      },
    });
  };
  reader.onerror = () => toast('读取备份文件失败');
  reader.readAsText(file, 'utf-8');
}

function subjectClearInfo(subject) {
  const ids = subject === 'all' ? QUESTIONS.map(q => q.id) : QUESTIONS.filter(q => q.course === subject).map(q => q.id);
  const idSet = new Set(ids);
  const seen = ids.filter(id => (state.progress[id] && state.progress[id].seen) > 0).length;
  const wrong = state.wrongIds.filter(id => idSet.has(id)).length;
  const fav = state.favIds.filter(id => idSet.has(id)).length;
  const notes = ids.filter(id => state.progress[id] && state.progress[id].note).length;
  return { ids, idSet, seen, wrong, fav, notes, total: seen + wrong + fav + notes };
}

function confirmClearSubject(subject) {
  const info = subjectClearInfo(subject);
  const label = subject === 'all' ? '全部' : courseMeta(subject).short;
  if (!info.total) { toast(`${label}还没有可清除的学习数据`); return; }
  const parts = [];
  if (info.seen) parts.push(`已练 ${info.seen} 题`);
  if (info.wrong) parts.push(`错题 ${info.wrong} 题`);
  if (info.fav) parts.push(`收藏 ${info.fav} 题`);
  if (info.notes) parts.push(`批注 ${info.notes} 条`);
  showModal({
    title: subject === 'all' ? '清除全部学习数据？' : `清除${label}的学习数据？`,
    body: `将清除${subject === 'all' ? '全部科目' : label}的练习记录、错题、收藏和批注（${parts.join('、')}）；自建题库与笔记会保留。${subject === 'all' ? '每日练习量也会一并清零。' : '每日练习量不区分科目，不会被清空。'}此操作不可撤销。`,
    okText: '清除',
    danger: true,
    onOk: () => {
      if (subject === 'all') {
        state.progress = {};
        state.wrongIds = [];
        state.favIds = [];
        state.activity = {};
        state.session = null;
        state.draft = null;
      } else {
        info.ids.forEach(id => { delete state.progress[id]; });
        state.wrongIds = state.wrongIds.filter(id => !info.idSet.has(id));
        state.favIds = state.favIds.filter(id => !info.idSet.has(id));
        if (state.session && state.session.ids.some(id => info.idSet.has(id))) {
          state.session = null;
          state.draft = null;
        }
      }
      saveState();
      renderAll();
      toast(subject === 'all' ? '已清除全部学习数据' : `已清除${label}的学习数据`);
    },
  });
}

/* ============================================================
   数据统计
   ============================================================ */

function renderStatsView() {
  const root = document.getElementById('view-stats');
  if (!root) return;
  const all = QUESTIONS.map(q => ({ q, p: getProgress(q.id) }));
  const total = all.length;
  const seen = all.filter(x => x.p.seen > 0).length;
  const attempts = all.reduce((s, x) => s + (x.p.seen || 0), 0);
  const correctAttempts = all.reduce((s, x) => s + (x.p.correct || 0), 0);
  const accuracy = attempts ? Math.round(correctAttempts / attempts * 100) : 0;
  const mastered = all.filter(x => x.p.seen > 0 && x.p.mastery >= MASTERED_LINE).length;
  const learning = seen - mastered;
  const unseen = total - seen;
  const coverPct = total ? (seen / total * 100) : 0;
  const coverText = seen > 0 && coverPct < 1 ? '<1%' : Math.round(coverPct) + '%';

  const courseStat = cid => {
    const arr = all.filter(x => x.q.course === cid);
    const t = arr.length;
    const s = arr.filter(x => x.p.seen > 0).length;
    const m = arr.filter(x => x.p.seen > 0 && x.p.mastery >= MASTERED_LINE).length;
    const l = s - m;
    const u = t - s;
    const att = arr.reduce((sum, x) => sum + (x.p.seen || 0), 0);
    const cor = arr.reduce((sum, x) => sum + (x.p.correct || 0), 0);
    return { cid, t, s, m, l, u, acc: att ? Math.round(cor / att * 100) : 0, mPct: t ? m / t * 100 : 0, lPct: t ? l / t * 100 : 0, uPct: t ? u / t * 100 : 0 };
  };
  const cs = courseList().filter(c => all.some(x => x.q.course === c.id)).map(c => courseStat(c.id));

  const typeOrder = ['single', 'multiple', 'judge', 'cloze'];
  const typeLabels = { single: '单选', multiple: '多选', judge: '判断', cloze: '填空' };
  const typeRows = typeOrder.map(t => {
    const arr = all.filter(x => x.q.type === t);
    const s = arr.filter(x => x.p.seen > 0).length;
    return { t, label: typeLabels[t], total: arr.length, seen: s, pct: arr.length ? s / arr.length * 100 : 0 };
  });

  const days = [];
  const weekNames = ['日', '一', '二', '三', '四', '五', '六'];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const key = todayKey(d);
    const a = state.activity[key] || { total: 0, correct: 0 };
    days.push({
      key,
      label: i === 0 ? '今天' : `周${weekNames[d.getDay()]}`,
      date: `${d.getMonth() + 1}/${d.getDate()}`,
      val: a.total || 0,
    });
  }
  const maxVal = Math.max(1, ...days.map(d => d.val));

  const weak = all
    .filter(x => x.p.seen > 0 && ((x.p.wrongCount || 0) > 0 || x.p.mastery < MASTERED_LINE))
    .sort((a, b) => (b.p.wrongCount || 0) - (a.p.wrongCount || 0) || a.p.mastery - b.p.mastery)
    .slice(0, 5);

  const clearSubjects = courseList().map(c => [c.id, c.short]);
  const allClearInfo = subjectClearInfo('all');
  const clearButtons = clearSubjects.map(([id, label]) => {
    const info = subjectClearInfo(id);
    return `<button type="button" class="btn btn-ghost btn-sm" data-action="clear-subject" data-subject="${id}" ${info.total ? '' : 'disabled title="暂无学习数据"'}>清除${label}</button>`;
  }).join('') + `<button type="button" class="btn btn-danger btn-sm" data-action="clear-subject" data-subject="all" ${allClearInfo.total ? '' : 'disabled title="暂无学习数据"'}>清除全部</button>`;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">数据统计</h1>
        <p class="page-sub">看得见的进度：已练多少、掌握多少、哪类题最需要再巩固。数据只保存在当前浏览器。</p>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat-card"><div class="stat-value">${total}</div><div class="stat-label">题库总量</div><div class="stat-note">${state.customQuestions.length ? `含自建/上传 ${state.customQuestions.length} 题` : '两门课全部题型'}</div></div>
      <div class="stat-card"><div class="stat-value">${seen}</div><div class="stat-label">已练题数</div><div class="stat-note">覆盖率 ${coverText}</div></div>
      <div class="stat-card"><div class="stat-value">${attempts}</div><div class="stat-label">累计作答</div><div class="stat-note">正确率 ${accuracy}%</div></div>
      <div class="stat-card"><div class="stat-value">${mastered}</div><div class="stat-label">已掌握</div><div class="stat-note">掌握度 ≥ ${MASTERED_LINE}%</div></div>
      <div class="stat-card"><div class="stat-value">${state.wrongIds.length}</div><div class="stat-label">错题本</div><div class="stat-note">收藏 ${state.favIds.length} 题</div></div>
    </div>

    <div class="stats-grid">
      <div style="display:flex;flex-direction:column;gap:14px">
        <section class="stats-panel">
          <h3>课程掌握情况</h3>
          ${cs.map(c => `
            <div class="course-stat">
              <div class="cs-head">
                <span style="color:var(--ink);font-weight:700">${escapeHtml(courseMeta(c.cid).short)}</span>
                <span>已练 ${c.s}/${c.t} 题 · 正确率 ${c.acc}%</span>
              </div>
              <div class="bar-stack" aria-hidden="true">
                <span class="bar-seg mastered" style="width:${c.mPct}%"></span>
                <span class="bar-seg learning" style="width:${c.lPct}%"></span>
                <span class="bar-seg unseen" style="width:${c.uPct}%"></span>
              </div>
              <div class="cs-legend">
                <span><i class="dot ok"></i>已掌握 ${c.m}</span>
                <span><i class="dot brand"></i>学习中 ${c.l}</span>
                <span><i class="dot muted"></i>未练 ${c.u}</span>
              </div>
            </div>
          `).join('')}
        </section>

        <section class="stats-panel">
          <h3>题型覆盖</h3>
          ${typeRows.map(r => `
            <div class="type-row">
              <span>${r.label}</span>
              <div class="type-track"><div class="type-fill" style="width:${r.pct}%"></div></div>
              <span class="type-num">${r.seen}/${r.total}</span>
            </div>
          `).join('')}
        </section>
      </div>

      <div style="display:flex;flex-direction:column;gap:14px">
        <section class="stats-panel">
          <h3>最近 7 天练习量</h3>
          <div class="week-chart">
            ${days.map(d => {
              const h = d.val ? Math.max(8, Math.round(d.val / maxVal * 100)) : 0;
              return `<div class="week-col" title="${d.date}：${d.val} 题">
                <span class="week-val">${d.val}</span>
                <div class="week-bar-wrap"><div class="week-bar${d.val ? '' : ' zero'}" style="height:${h}%"></div></div>
                <span class="week-label">${d.label}</span>
              </div>`;
            }).join('')}
          </div>
        </section>

        <section class="stats-panel">
          <h3>最该再巩固的题</h3>
          ${weak.length ? weak.map(({ q, p }, i) => `
            <div class="weak-item">
              <span class="weak-rank">${i + 1}</span>
              <div class="weak-body">
                <div class="weak-q">${escapeHtml(q.question)}</div>
                <div class="weak-meta">${q.courseShort} · ${q.typeName} · 答错 <b>${p.wrongCount || 0}</b> 次 · 掌握度 ${Math.round(p.mastery)}%</div>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" data-action="practice-one" data-id="${q.id}">重练</button>
            </div>
          `).join('') : `
            <div class="empty-state" style="padding:24px 16px;border-radius:12px">
              <h3 style="font-size:15px">还没有需要巩固的题</h3>
              <p style="margin-bottom:12px">先刷一组题，答错或掌握度不高的题会出现在这里。</p>
              <button type="button" class="btn btn-primary btn-sm" data-action="go-quiz">去刷题</button>
            </div>`}
        </section>
      </div>
    </div>

    <section class="stats-panel" style="margin-top:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <div>
        <h3 style="margin-bottom:4px">数据备份与恢复</h3>
        <p class="page-sub" style="margin:0">导出的 JSON 文件包含自建科目、自建/上传题库、笔记、练习记录、错题、收藏和设置；换手机或清除站点数据后可导入恢复。导入时可选择「合并导入」，不会清除本机已有的做题数据。当前自建 ${state.customQuestions.length} 题、笔记 ${state.notes.length} 条。</p>
      </div>
      <div class="backup-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="export-backup">导出备份</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="import-backup">导入备份</button>
        <input type="file" id="backupFileInput" accept=".json,application/json" hidden>
      </div>
    </section>

    <section class="stats-panel" style="margin-top:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <div>
        <h3 style="margin-bottom:4px">清除学习数据</h3>
        <p class="page-sub" style="margin:0">可以按科目分开清除练习记录、错题、收藏和批注；自建题库与笔记会保留。每日练习量不区分科目，仅「清除全部」时一并清零。</p>
      </div>
      <div class="backup-actions">
        ${clearButtons}
      </div>
    </section>

    <section class="stats-panel" style="margin-top:14px">
      <h3 style="margin-bottom:4px">安装到手机</h3>
      <p class="page-sub" style="margin:0">${(window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true)
        ? '当前已作为 App 独立运行，可以离线刷题。'
        : '通过 HTTPS 打开后：安卓 Chrome 在菜单里选「安装应用」或「添加到主屏幕」；iPhone 用 Safari 打开，点分享按钮 →「添加到主屏幕」。安装后桌面会出现「牛牛复习」图标，离线也能刷题；数据仍保存在本机，换机前记得先导出备份。'}</p>
    </section>
  `;

  root.onclick = e => {
    const practice = e.target.closest('[data-action="practice-one"]');
    if (practice) {
      const id = practice.dataset.id;
      startQuiz({ ...state.setup, range: 'all', count: 1, order: 'random' }, [id]);
      return;
    }
    const go = e.target.closest('[data-action="go-quiz"]');
    if (go) { switchTab('quiz'); return; }
    const exportBtn = e.target.closest('[data-action="export-backup"]');
    if (exportBtn) { exportBackup(); return; }
    const importBtn = e.target.closest('[data-action="import-backup"]');
    if (importBtn) {
      const input = document.getElementById('backupFileInput');
      if (input) input.click();
      return;
    }
    const clearBtn = e.target.closest('[data-action="clear-subject"]');
    if (clearBtn) { confirmClearSubject(clearBtn.dataset.subject); return; }
  };
  const fileInput = root.querySelector('#backupFileInput');
  if (fileInput) {
    fileInput.addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      handleBackupFile(file);
      e.target.value = '';
    });
  }
}

/* ============================================================
   自建题库与笔记
   ============================================================ */

function parseOptionLines(raw) {
  const lines = String(raw || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const opts = [];
  lines.forEach(line => {
    const m = line.match(/^[（(]?([A-Za-z])[）)]?\s*(?:[\.、．:：\)]|\s)\s*(.+)$/);
    if (m) opts.push({ key: m[1].toUpperCase(), text: m[2].trim() });
    else opts.push({ key: '', text: line });
  });
  const used = new Set();
  opts.forEach((o, i) => {
    if (!o.key || used.has(o.key)) o.key = String.fromCharCode(65 + i);
    used.add(o.key);
  });
  return opts.filter(o => o.text);
}

function parseChoiceLetters(raw) {
  return Array.from(new Set(String(raw || '').toUpperCase().match(/[A-Z]/g) || [])).sort();
}

function parseJudgeValue(raw) {
  const t = String(raw || '').trim().toLowerCase().replace(/[\s。\.!！]/g, '');
  if (!t) return null;
  if (/^(正确|对|√|✓|是|true|t|yes|y)$/.test(t)) return true;
  if (/^(错误|错|×|✗|否|false|f|no|n)$/.test(t)) return false;
  return null;
}

function isJudgeOptionPair(options) {
  if (options.length !== 2) return false;
  const a = parseJudgeValue(options[0].text);
  const b = parseJudgeValue(options[1].text);
  return a !== null && b !== null && a !== b;
}

function splitAnswerList(raw) {
  return String(raw || '').split(/[|｜\n;；]/).map(s => s.trim()).filter(Boolean);
}

const CLOZE_TAG_RE = /^(单选|多选|判断|填空|简答|论述|选择|自建|新增|重点|必考|易错|例题|题目|题干|答案|解析|考点|笔记|补充|练习|真题)$/;

function hasClozeMarkers(text) {
  if (/_{2,}/.test(text)) return true;
  const re = /【([^【】]+)】/g;
  let m;
  while ((m = re.exec(text))) {
    if (!CLOZE_TAG_RE.test(m[1].trim())) return true;
  }
  return false;
}

function parseClozeContent(rawText, rawAnswer) {
  let text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  const answerRaw = String(rawAnswer || '').trim();
  if (!text) return { error: '请填写挖空原文' };
  let prompt = '';
  const lines = text.split('\n');
  if (lines.length > 1 && /[？?]\s*$/.test(lines[0].trim()) && !/【[^【】]+】/.test(lines[0]) && !/_{2,}/.test(lines[0])) {
    prompt = lines[0].trim();
    text = lines.slice(1).join('\n').trim();
    if (!text) return { error: '请在题干下一行填写挖空原文' };
  }
  let blanks = [];
  if (/【[^【】]+】/.test(text)) {
    const replaced = text.replace(/【([^【】]+)】/g, (whole, inner) => {
      if (CLOZE_TAG_RE.test(inner.trim())) return whole;
      const answers = inner.split(/[|｜]/).map(s => s.trim()).filter(Boolean);
      blanks.push({ answers, hint: '' });
      return `{{${blanks.length}}}`;
    });
    if (blanks.length) text = replaced;
  }
  if (!blanks.length && /_{2,}/.test(text)) {
    if (!answerRaw) return { error: '原文中有横线，请在答案栏按顺序填写答案（多个空用 | 分隔）' };
    const answers = splitAnswerList(answerRaw);
    const parts = text.split(/_{2,}/);
    if (parts.length - 1 !== answers.length) {
      return { error: `原文中有 ${parts.length - 1} 处横线，但答案填了 ${answers.length} 项（多个空用 | 分隔）` };
    }
    let out = '';
    parts.forEach((p, i) => {
      out += p;
      if (i < answers.length) {
        blanks.push({ answers: answers[i].split(/[\/／]/).map(s => s.trim()).filter(Boolean), hint: '' });
        out += `{{${i + 1}}}`;
      }
    });
    text = out;
  } else if (!blanks.length && answerRaw) {
    const terms = Array.from(new Set(splitAnswerList(answerRaw))).sort((a, b) => b.length - a.length);
    const tokens = [];
    const missing = [];
    let marked = text;
    terms.forEach(term => {
      const pos = marked.indexOf(term);
      if (pos < 0) {
        if (!terms.some(t => t !== term && t.includes(term))) missing.push(term);
        return;
      }
      const token = `\u0001${tokens.length}\u0001`;
      marked = marked.slice(0, pos) + token + marked.slice(pos + term.length);
      tokens.push(term);
    });
    if (missing.length) return { error: `答案要点未在原文中找到：${missing.join('、')}。请用【】在原文中直接标出要挖空的关键词` };
    const order = [];
    marked = marked.replace(/\u0001(\d+)\u0001/g, (_, idx) => {
      order.push(Number(idx));
      return `\u0002${order.length - 1}\u0002`;
    });
    blanks = order.map(idx => ({ answers: [tokens[idx]], hint: '' }));
    text = marked.replace(/\u0002(\d+)\u0002/g, (_, n) => `{{${Number(n) + 1}}}`);
  } else if (!blanks.length) {
    return { error: '请在原文中用【】标出要挖空的关键词，或在答案栏填写原文中的要点' };
  }
  blanks = blanks.filter(b => b.answers.length);
  if (!blanks.length) return { error: '没有识别到有效的挖空关键词' };
  blanks.forEach((b, i) => {
    const token = `{{${i + 1}}}`;
    const pos = text.indexOf(token);
    const before = text.slice(0, pos).replace(/\{\{\d+\}\}/g, '').slice(-6);
    const after = text.slice(pos + token.length).replace(/\{\{\d+\}\}/g, '').slice(0, 6);
    b.hint = `${before}____${after}`.trim();
  });
  const fullAnswer = text.replace(/\{\{(\d+)\}\}/g, (_, n) => (blanks[Number(n) - 1] ? blanks[Number(n) - 1].answers[0] : ''));
  return { text, blanks, fullAnswer, prompt };
}

function analyzeCustomQuestion(input) {
  const typeMode = input.typeMode || 'auto';
  const rawText = String(input.question || '').trim();
  const rawOptions = String(input.options || '').trim();
  const rawAnswer = String(input.answer || '').trim();
  const options = parseOptionLines(rawOptions);
  const letters = parseChoiceLetters(rawAnswer);
  const judgeVal = parseJudgeValue(rawAnswer);
  const hasBlankMarker = hasClozeMarkers(rawText);
  const hasOptions = options.length >= 2;

  let autoType = null;
  let autoReason = '';
  if (!rawText && !rawOptions && !rawAnswer) {
    autoReason = '输入题干后会自动识别题型';
  } else if (hasOptions) {
    const judgePair = isJudgeOptionPair(options);
    if (judgePair && letters.length <= 1) {
      autoType = 'judge';
      autoReason = '检测到 2 个选项为「正确 / 错误」，按判断题识别';
    } else if (letters.length >= 2) {
      autoType = 'multiple';
      autoReason = `检测到 ${options.length} 个选项，答案为 ${letters.length} 项（${letters.join('、')}），按多选题识别`;
    } else if (letters.length === 1) {
      autoType = 'single';
      autoReason = `检测到 ${options.length} 个选项，答案为 1 项（${letters[0]}），按单选题识别`;
    } else if (judgePair) {
      autoType = 'judge';
      autoReason = '检测到 2 个选项为「正确 / 错误」，按判断题识别';
    } else {
      autoType = 'single';
      autoReason = `检测到 ${options.length} 个选项，填写答案后确认是单选还是多选（暂按单选）`;
    }
  } else if (rawOptions && options.length === 1) {
    autoType = null;
    autoReason = '只识别到 1 个选项，选择题至少需要 2 个选项';
  } else if (judgeVal !== null) {
    autoType = 'judge';
    autoReason = `没有填写选项，答案为「${judgeVal ? '正确' : '错误'}」，按判断题识别`;
  } else if (hasBlankMarker || rawAnswer) {
    autoType = 'cloze';
    autoReason = hasBlankMarker ? '检测到【】或横线挖空标记，且没有选项，按填空题（简答挖空）识别' : '没有选项且填写了答案要点，按填空题（简答挖空）识别';
  } else {
    autoType = null;
    autoReason = rawText ? '没有选项和答案，暂时无法判断题型：请填写选项/答案，或用【】标出挖空关键词' : '输入题干后会自动识别题型';
  }

  const finalType = typeMode === 'auto' ? autoType : typeMode;
  const manual = typeMode !== 'auto';
  const result = { autoType, autoReason, finalType, manual, error: '', payload: null };

  if (!rawText) { result.error = '请先填写题干或挖空原文'; return result; }
  if (!finalType) { result.error = autoReason; return result; }

  if (finalType === 'judge') {
    let val = null;
    if (hasOptions) {
      if (judgeVal !== null) val = judgeVal;
      else if (letters.length === 1) {
        const opt = options.find(o => o.key === letters[0]);
        val = opt ? parseJudgeValue(opt.text) : null;
      }
      if (val === null) {
        result.error = isJudgeOptionPair(options) ? '请填写判断题答案：正确 / 错误（或对应选项字母）' : '判断题选项需为「正确 / 错误」，或者清空选项直接填写答案';
        return result;
      }
    } else {
      val = judgeVal;
    }
    if (val === null) { result.error = '判断题答案请填「正确」或「错误」'; return result; }
    result.payload = {
      type: 'judge',
      question: rawText,
      options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }],
      answer: [val ? 'A' : 'B'],
    };
    return result;
  }

  if (finalType === 'single' || finalType === 'multiple') {
    if (options.length < 2) { result.error = '选择题至少需要 2 个选项（每行一个，如 A. 选项内容）'; return result; }
    if (options.length > 8) { result.error = '选项最多支持 8 个'; return result; }
    if (!letters.length) { result.error = '请填写正确答案字母（单选如 A，多选如 ABD）'; return result; }
    const invalid = letters.filter(k => !options.some(o => o.key === k));
    if (invalid.length) {
      result.error = `答案字母 ${invalid.join('、')} 不在选项中（当前选项：${options.map(o => o.key).join('、')}）`;
      return result;
    }
    if (finalType === 'single' && letters.length !== 1) {
      result.error = `单选题只能有 1 个正确答案，当前识别到 ${letters.length} 个（${letters.join('、')}），请改为多选题`;
      return result;
    }
    if (finalType === 'multiple' && letters.length < 2) {
      result.error = '多选题至少需要 2 个正确答案，只有 1 个答案时请改为单选题';
      return result;
    }
    result.payload = { type: finalType, question: rawText, options, answer: letters.slice().sort() };
    return result;
  }

  if (finalType === 'cloze') {
    if (hasOptions) { result.error = '填空题不需要填写选项，请清空选项栏（或改用选择题型）'; return result; }
    const parsed = parseClozeContent(rawText, rawAnswer);
    if (parsed.error) { result.error = parsed.error; return result; }
    const title = parsed.prompt || `自建简答挖空（${parsed.blanks.length} 空）`;
    result.payload = {
      type: 'cloze',
      question: title,
      title,
      prompt: parsed.prompt,
      text: parsed.text,
      blanks: parsed.blanks,
      fullAnswer: parsed.fullAnswer,
    };
    return result;
  }

  result.error = '无法识别题型，请检查输入';
  return result;
}

function updateCustomDetect(root) {
  const box = root.querySelector('#cqDetect');
  const form = root.querySelector('#customQuestionForm');
  if (!box || !form) return;
  const res = analyzeCustomQuestion({
    question: form.querySelector('#cqQuestion').value,
    options: form.querySelector('#cqOptions').value,
    answer: form.querySelector('#cqAnswer').value,
    typeMode: customTypeMode,
  });
  const typeText = res.finalType ? TYPE_LABELS[res.finalType] : '待识别';
  const prefix = res.manual ? '已手动指定' : '自动识别';
  const reason = res.error
    ? res.error
    : res.manual
      ? `手动选择；${res.autoType ? '自动识别为' + TYPE_LABELS[res.autoType] : '自动识别未确定'}（${res.autoReason}）`
      : res.autoReason;
  box.className = 'detect-box' + (res.error ? (res.finalType ? ' warn' : '') : ' ok');
  box.innerHTML = `<span class="detect-label">${prefix}</span><strong>${escapeHtml(typeText)}</strong><span class="detect-reason">${escapeHtml(reason)}</span>`;
}

function makeCustomQuestion(p, course, explanation, id, createdAt) {
  const meta = courseMeta(course);
  const q = {
    id,
    custom: true,
    course,
    type: p.type,
    section: '自建题库',
    question: p.question || p.title || '简答挖空',
    title: p.question || p.title || '简答挖空',
    courseName: meta.name,
    courseShort: meta.short,
    typeName: TYPE_NAMES[p.type],
    explanation: explanation || p.explanation || '',
    createdAt: createdAt || Date.now(),
  };
  if (p.type === 'cloze') {
    q.text = p.text;
    q.blanks = p.blanks;
    q.fullAnswer = p.fullAnswer;
    q.prompt = p.prompt || '';
    q.title = p.title || p.question || '简答挖空';
  } else {
    q.options = p.options;
    q.answer = p.answer;
  }
  return q;
}

const RADICAL_FIX = {
  '⺟': '母', '⺠': '民', '⻁': '虎', '⻄': '西', '⻅': '见', '⻆': '角', '⻉': '贝',
  '⻋': '车', '⻓': '长', '⻔': '门', '⻘': '青', '⻛': '风', '⻜': '飞', '⻝': '食',
  '⻢': '马', '⻤': '鬼', '⻥': '鱼', '⻩': '黄', '⻬': '齐', '⻮': '齿', '⻰': '龙',
};

function normalizeExtractedText(raw) {
  return String(raw || '')
    .replace(/[\u2E80-\u2FDF\uF900-\uFAFF]/g, ch => RADICAL_FIX[ch] || ch.normalize('NFKC'))
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectSectionType(line) {
  const t = line.replace(/[\s　]/g, '');
  if (t.length > 40) return null;
  const prefix = '(?:第?[一二三四五六七八九十]+[、.．]?)?';
  if (new RegExp('^' + prefix + '(单项?选择|单选|选择题)').test(t)) return 'single';
  if (new RegExp('^' + prefix + '(多项?选择|多选|多选题)').test(t)) return 'multiple';
  if (new RegExp('^' + prefix + '(判断|判断题|是非题)').test(t)) return 'judge';
  if (new RegExp('^' + prefix + '(填空|填空题|简答|简答题|论述|论述题|问答|问答题|材料题)').test(t)) return 'cloze';
  return null;
}

const DOC_SECTION_HEADINGS = {
  教材: null, 练习册: null, 词汇: null, 课文: null, 重点词汇: null, 重点句子: null, 语法: null,
  阅读理解: 'single', 完形填空: 'single', 单项选择: 'single', 选择题: 'single',
  翻译: 'cloze', 翻译题: 'cloze', 句子翻译: 'cloze', 写作: null, 听力: null,
};

function detectDocHeading(line) {
  const t = line.replace(/[\s　]/g, '');
  if (!t || t.length > 12) return null;
  const plain = t.replace(/^[（(]?[一二三四五六七八九十\d]{1,2}[)）、.．]?\s*/, '');
  return Object.prototype.hasOwnProperty.call(DOC_SECTION_HEADINGS, plain) ? { plain, type: DOC_SECTION_HEADINGS[plain] } : null;
}

function countMatches(str, re) {
  return (String(str || '').match(re) || []).length;
}

function isCjkDominant(line) {
  const s = String(line || '');
  const cjk = countMatches(s, /[\u4e00-\u9fff]/g);
  const latin = countMatches(s, /[A-Za-z]/g);
  return cjk >= 2 && cjk >= latin;
}

function isEnglishDominant(line) {
  const s = String(line || '');
  const latin = countMatches(s, /[A-Za-z]/g);
  const cjk = countMatches(s, /[\u4e00-\u9fff]/g);
  return latin >= 6 && cjk === 0;
}

// 同一行里「英文原句 + 中文翻译」，如英语翻译题
function splitEnglishChinese(line) {
  const s = String(line || '');
  const m = s.match(/[\u4e00-\u9fff]/);
  if (!m || m.index <= 0) return null;
  const en = s.slice(0, m.index).trim();
  const zh = s.slice(m.index).trim();
  if (countMatches(en, /[A-Za-z]/g) < 6) return null;
  if (countMatches(zh, /[\u4e00-\u9fff]/g) < 4) return null;
  if (/[（(]$/.test(en)) return null;
  return { en, zh };
}

function parseQuestionStart(line) {
  let m = line.match(/^[（(【\[]?\s*(?:第\s*)?(\d{1,4})\s*(?:题)?\s*(?:[.、．:：)）\]】]|[,，](?=\s))\s*(.+)$/);
  if (m && m[2].trim()) return { num: Number(m[1]), rest: m[2].trim() };
  m = line.match(/^[（(]\s*(\d{1,4})\s*[）)]\s*(.+)$/);
  if (m && m[2].trim()) return { num: Number(m[1]), rest: m[2].trim() };
  return null;
}

function splitInlineOptions(line) {
  const all = Array.from(line.matchAll(/([A-H])[.、．)）]\s*/g));
  if (!all.length || all[0].index > 2) return null;
  const chain = [all[0]];
  for (let i = 1; i < all.length; i++) {
    // 允许从任意字母开始（如 C. ... D. ...）
    const expected = String.fromCharCode(chain[chain.length - 1][1].toUpperCase().charCodeAt(0) + 1);
    if (all[i][1].toUpperCase() === expected) chain.push(all[i]);
    else if (chain.length >= 2) break;
  }
  if (chain.length < 2) return null;
  const out = [];
  for (let i = 0; i < chain.length; i++) {
    const start = chain[i].index + chain[i][0].length;
    const end = i + 1 < chain.length ? chain[i + 1].index : line.length;
    const text = line.slice(start, end).trim();
    if (text) out.push({ key: chain[i][1].toUpperCase(), text });
  }
  return out.length >= 2 ? out : null;
}

// 题干和选项挤在同一行：题干…… A.xxx B.xxx C.xxx D.xxx
function splitStemInlineOptions(text) {
  const re = /\s+([A-H])[.、．)）]\s*/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1] !== 'A') continue;
    const tail = text.slice(m.index).trim();
    const opts = splitInlineOptions(tail);
    if (opts && opts.length >= 2) {
      const stem = text.slice(0, m.index).trim();
      if (stem) return { stem, options: opts };
    }
  }
  return null;
}

function splitBulletOptions(line) {
  if (!/^[◎○●◉◯▪•]/.test(line)) return null;
  const parts = line.split(/[◎○●◉◯▪•]/).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  return parts.map(text => ({ key: '', text }));
}

function parseOptionLineForBank(line) {
  const bullets = splitBulletOptions(line);
  if (bullets) return bullets;
  const inline = splitInlineOptions(line);
  if (inline) return inline;
  const m = line.match(/^[（(]?([A-Ha-h])[）)]?\s*[.、．:：)）]\s*(.+)$/) || line.match(/^[（(]?([A-Ha-h])[）)]\s*(.+)$/);
  if (m && m[2].trim()) return [{ key: m[1].toUpperCase(), text: m[2].trim() }];
  return null;
}

function acceptOptionsForCur(cur, opts) {
  if (!opts || !opts.length) return false;
  if (opts[0].key === '') return cur.options.length + opts.length <= 8;
  const expected = String.fromCharCode(65 + cur.options.length);
  const first = opts[0].key;
  if (first === expected) return true;
  if (!cur.options.length && first === 'A') return true;
  return false;
}

function normalizeOptionList(rawOptions) {
  const opts = [];
  const used = new Set();
  (Array.isArray(rawOptions) ? rawOptions : []).forEach((o, i) => {
    let key = o && o.key ? String(o.key).toUpperCase() : '';
    let text = o && o.text != null ? String(o.text).trim() : '';
    if (!text) return;
    if (!/^[A-H]$/.test(key)) {
      const m = text.match(/^([A-Ha-h])[.、．:：)）\s]\s*(.+)$/);
      if (m) { key = m[1].toUpperCase(); text = m[2].trim(); }
    }
    if (!/^[A-H]$/.test(key) || used.has(key)) {
      let idx = 0;
      while (idx < 26) {
        const k = String.fromCharCode(65 + idx);
        if (!used.has(k)) { key = k; break; }
        idx++;
      }
    }
    used.add(key);
    opts.push({ key, text });
  });
  return opts;
}

function buildClozeFromQA(prompt, answerRaw) {
  let answer = String(answerRaw || '').replace(/^(?:参考)?答案\s*[:：]\s*/, '').trim();
  if (!answer) return null;
  if (/【[^【】]+】/.test(answer) || /_{2,}/.test(answer)) {
    const parsed = parseClozeContent(answer, '');
    if (!parsed.error) {
      return { type: 'cloze', question: prompt, title: prompt, prompt, text: parsed.text, blanks: parsed.blanks, fullAnswer: parsed.fullAnswer };
    }
  }
  let parts = [];
  let sep = '；';
  const lines = answer.split(/\n+/).map(s => s.trim()).filter(Boolean);
  if (lines.length > 1) {
    parts = lines;
  } else if (/[；;]/.test(answer)) {
    parts = answer.split(/[；;]/).map(s => s.trim()).filter(Boolean);
  } else if (/[①②③④⑤⑥⑦⑧⑨⑩]/.test(answer)) {
    parts = answer.split(/(?=[①②③④⑤⑥⑦⑧⑨⑩])/).map(s => s.trim()).filter(Boolean);
  } else if ((answer.match(/\d{1,2}[.、．]/g) || []).length >= 2) {
    parts = answer.split(/(?=\d{1,2}[.、．])/).map(s => s.trim()).filter(Boolean);
  } else if (/[。！？!?]/.test(answer)) {
    parts = answer.split(/[。！？!?]+/).map(s => s.trim()).filter(Boolean);
    sep = '。';
  } else if (/[，,]/.test(answer)) {
    parts = answer.split(/[，,]/).map(s => s.trim()).filter(Boolean);
    sep = '，';
  } else {
    parts = [answer];
    sep = '';
  }
  parts = parts.map(p => p.replace(/^[（(]?\d+[）).、．]\s*/, '').replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, '').trim()).filter(Boolean);
  if (!parts.length) parts = [answer];
  if (parts.length > 8) {
    const clauses = answer.split(/[，,；;]/).map(s => s.trim()).filter(Boolean);
    if (clauses.length >= 2 && clauses.length <= 8) { parts = clauses; sep = '，'; }
    else { parts = [answer]; sep = ''; }
  }
  const blanks = parts.map(p => ({ answers: [p], hint: '' }));
  const text = parts.length === 1 ? '{{1}}' : parts.map((_, i) => `{{${i + 1}}}`).join(sep);
  blanks.forEach((b, i) => {
    const token = `{{${i + 1}}}`;
    const pos = text.indexOf(token);
    const before = text.slice(0, pos).replace(/\{\{\d+\}\}/g, '').slice(-6);
    const after = text.slice(pos + token.length).replace(/\{\{\d+\}\}/g, '').slice(0, 6);
    b.hint = `${before}____${after}`.trim();
  });
  return { type: 'cloze', question: prompt, title: prompt, prompt, text, blanks, fullAnswer: answer };
}

// 翻译题：整句答案作为唯一空，全挖空
function buildTranslationCloze(enLines, zhAnswer) {
  const prompt = smartJoinLines(Array.isArray(enLines) ? enLines : String(enLines || '').split(/\n+/));
  const answer = String(zhAnswer || '').trim();
  if (!prompt || !answer) return null;
  return {
    type: 'cloze',
    question: prompt,
    title: prompt,
    prompt: '',
    text: '{{1}}',
    blanks: [{ answers: [answer], hint: '' }],
    fullAnswer: answer,
    explanation: '',
  };
}

function smartJoinLines(lines) {
  let out = '';
  for (const raw of lines) {
    const t = String(raw || '').trim();
    if (!t) continue;
    if (!out) { out = t; continue; }
    const a = out[out.length - 1];
    const b = t[0];
    if (/[A-Za-z0-9]/.test(a) && /[A-Za-z0-9]/.test(b)) out += ' ' + t;
    else out += t;
  }
  return out;
}

function finalizeParsedQuestion(cur, answerKey) {
  let stem = smartJoinLines(cur.stemLines).replace(/[ \t]+/g, ' ').trim();
  // 判断题干尾部的 “True / False” 标记（如 “1. xxx. True False”）
  stem = stem.replace(/\s*[（(]?\s*(?:True|T)\s*(?:[/／|,，]|or)?\s*(?:False|F)\s*[）)]?\s*$/i, '').trim();
  let answerRaw = smartJoinLines(cur.answerLines);
  let explanation = smartJoinLines(cur.explanationLines);
  if (!stem) return null;
  const inlineAns = stem.match(/[（(【\[]\s*(?:参考)?答案\s*[:：]?\s*([^）)】\]]+)\s*[）)】\]]/);
  if (inlineAns) {
    if (!answerRaw) answerRaw = inlineAns[1].trim();
    stem = stem.replace(inlineAns[0], '').trim();
  }
  if (!answerRaw && answerKey && answerKey[cur.num]) answerRaw = answerKey[cur.num];
  const options = normalizeOptionList(cur.options);
  if (options.length >= 2) {
    if (isJudgeOptionPair(options)) {
      let val = null;
      const letters = parseChoiceLetters(answerRaw);
      if (letters.length) {
        const opt = options.find(o => o.key === letters[0]);
        val = opt ? parseJudgeValue(opt.text) : null;
      }
      if (val === null) val = parseJudgeValue(answerRaw);
      if (val === null) return null;
      return { type: 'judge', question: stem, options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: [val ? 'A' : 'B'], explanation };
    }
    let letters = parseChoiceLetters(answerRaw);
    if (!letters.length && answerRaw) {
      const found = options.filter(o => o.text && answerRaw.includes(o.text)).map(o => o.key);
      if (found.length) letters = Array.from(new Set(found)).sort();
    }
    letters = letters.filter(k => options.some(o => o.key === k));
    if (!letters.length) return null;
    const type = letters.length > 1 ? 'multiple' : 'single';
    return { type, question: stem, options, answer: letters.sort(), explanation };
  }
  const judgeVal = parseJudgeValue(answerRaw);
  if (judgeVal !== null) {
    return { type: 'judge', question: stem, options: [{ key: 'A', text: '正确' }, { key: 'B', text: '错误' }], answer: [judgeVal ? 'A' : 'B'], explanation };
  }
  if (!answerRaw) return null;
  const cloze = buildClozeFromQA(stem, answerRaw);
  if (!cloze) return null;
  cloze.explanation = explanation;
  return cloze;
}

function parseAnswerKeyLine(line, map) {
  let matched = false;
  const range = line.match(/^\s*(\d{1,4})\s*[-—~至]\s*(\d{1,4})\s*[:：.、]?\s*([A-H]{2,})\s*$/i);
  if (range) {
    const from = Number(range[1]);
    const to = Number(range[2]);
    const chars = range[3].toUpperCase().split('');
    if (to - from + 1 === chars.length) {
      chars.forEach((ch, i) => { map[from + i] = ch; });
      return true;
    }
  }
  const re = /(?:第\s*)?(\d{1,4})\s*[.、．:：)）]?\s*([A-H]{1,8}|正确|错误|对|错|√|×|✓|✗)/g;
  let m;
  while ((m = re.exec(line))) {
    map[Number(m[1])] = m[2];
    matched = true;
  }
  return matched;
}

function normalizeImportedJsonItem(item) {
  if (!item || typeof item !== 'object') return null;
  const explanation = String(item.explanation || item.analysis || item['解析'] || '').trim();
  const question = String(item.question || item.stem || item.title || item.q || '').trim();
  if (item.type === 'cloze' && item.text && Array.isArray(item.blanks)) {
    const blanks = item.blanks.map(b => ({
      answers: Array.isArray(b && b.answers) ? b.answers.map(x => String(x || '').trim()).filter(Boolean) : [String((b && (b.answer || b)) || '').trim()].filter(Boolean),
      hint: String((b && b.hint) || '').trim(),
    })).filter(b => b.answers.length);
    if (!question || !blanks.length) return null;
    const text = String(item.text);
    const fullAnswer = String(item.fullAnswer || item.answer || '').trim() || text.replace(/\{\{(\d+)\}\}/g, (_, n) => (blanks[Number(n) - 1] ? blanks[Number(n) - 1].answers[0] : ''));
    return { type: 'cloze', question, title: question, prompt: String(item.prompt || ''), text, blanks, fullAnswer, explanation };
  }
  let options = [];
  const rawOptions = item.options || item.choices;
  if (Array.isArray(rawOptions)) {
    rawOptions.forEach((o, i) => {
      if (typeof o === 'string') {
        const m = o.match(/^\s*([A-Ha-h])[.、．)）:：\s]\s*(.+)$/);
        if (m) options.push({ key: m[1].toUpperCase(), text: m[2].trim() });
        else options.push({ key: String.fromCharCode(65 + i), text: o.trim() });
      } else if (o && typeof o === 'object') {
        options.push({ key: String(o.key || o.label || String.fromCharCode(65 + i)).toUpperCase(), text: String(o.text || o.content || o.value || '').trim() });
      }
    });
  }
  let answerRaw = item.answer != null ? item.answer : (item.correct != null ? item.correct : item.answers);
  if (Array.isArray(answerRaw)) answerRaw = answerRaw.join('');
  answerRaw = String(answerRaw == null ? '' : answerRaw).trim();
  const cur = { num: 0, stemLines: question ? [question] : [], options, answerLines: answerRaw ? [answerRaw] : [], explanationLines: explanation ? [explanation] : [], sectionType: item.type || null };
  return finalizeParsedQuestion(cur, {});
}

function tryParseQuestionJson(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return null; }
  let arr = null;
  if (Array.isArray(data)) arr = data;
  else if (data && Array.isArray(data.questions)) arr = data.questions;
  else if (data && data.data && Array.isArray(data.data.customQuestions)) arr = data.data.customQuestions;
  else if (data && Array.isArray(data.customQuestions)) arr = data.customQuestions;
  if (!arr) return null;
  return arr.map(normalizeImportedJsonItem).filter(Boolean);
}

function extractClozeFromNotes(text) {
  const out = [];
  const sentences = String(text || '').split(/[\n。！？!?]+/).map(s => s.trim()).filter(Boolean);
  for (const s of sentences) {
    if (s.length < 8 || s.length > 140) continue;
    const m = s.match(/^(.{2,40}?)(是指|指的是|包括|是|标志着|属于|体现了|形成了)(.{2,90})$/);
    if (!m) continue;
    const left = (m[1] + m[2]).trim();
    const right = m[3].trim();
    if (!right) continue;
    const title = `${left}……`;
    out.push({
      type: 'cloze',
      question: title,
      title,
      prompt: '',
      text: `${left}{{1}}`,
      blanks: [{ answers: [right], hint: `${left.slice(-6)}____` }],
      fullAnswer: s,
    });
    if (out.length >= 100) break;
  }
  return out;
}

function parseQuestionBankText(rawText) {
  const text = normalizeExtractedText(rawText);
  const warnings = [];
  if (!text) return { questions: [], warnings: ['文件内容为空'] };
  const jsonQuestions = tryParseQuestionJson(text);
  if (jsonQuestions) {
    if (!jsonQuestions.length) warnings.push('JSON 里没有识别到完整题目');
    return { questions: jsonQuestions, warnings };
  }
  const lines = text.split('\n');
  const parsed = [];
  let sectionType = null;
  let cur = null;
  let lastNum = 0;
  const answerKey = {};
  let inAnswerKey = false;
  let sectionJustChanged = false;
  let skipped = 0;
  let englishSkipped = 0;
  let blankBefore = false;

  const nextNonEmpty = startIdx => {
    for (let k = startIdx; k < lines.length; k++) {
      const t = lines[k].trim();
      if (t) return t;
    }
    return '';
  };

  const looksLikeQuestionStart = (idx, rest) => {
    if (/[？?]|（\s*）|\(\s*\)|____|【[^】]+】/.test(rest)) return true;
    if (/\bTrue\b/i.test(rest) && /\bFalse\b/i.test(rest)) return true;
    const next = nextNonEmpty(idx + 1);
    if (/^[（(]?[A-H][）)]?\s*[.、．:：)）]/.test(next)) return true;
    if (/^[◎○●◉◯▪•]/.test(next)) return true;
    if (/^(?:True|T)\s*[\/／|]?\s*(?:False|F)\s*$/i.test(next)) return true;
    return /^(?:【\s*(?:参考)?答案\s*】|(?:参考)?答案|正确答案|答\s*[:：])/i.test(next);
  };

  // 翻译题：编号英文原句（可跨行）+ 下一行中文翻译，或同一行「英文. 中文」
  const detectTranslation = (idx, qm) => {
    const rest = qm.rest;
    const same = splitEnglishChinese(rest);
    if (same) return { en: [same.en], zh: same.zh, endIndex: idx };
    if (!isEnglishDominant(rest)) return null;
    const enLines = [rest];
    for (let j = idx + 1; j < lines.length && j <= idx + 4; j++) {
      const t = lines[j].trim();
      if (!t) return null;
      if (/^(?:【\s*(?:参考)?答案\s*】|(?:参考)?答案|正确答案|答\s*[:：]|解析\s*[:：]|【\s*解析\s*】)/i.test(t)) return null;
      if (isCjkDominant(t) && countMatches(t, /[\u4e00-\u9fff]/g) >= 4) return { en: enLines, zh: t, endIndex: j };
      if (parseQuestionStart(t) || detectSectionType(t) || detectDocHeading(t) || parseOptionLineForBank(t)) return null;
      if (isEnglishDominant(t)) { enLines.push(t); continue; }
      return null;
    }
    return null;
  };

  const flush = () => {
    if (!cur) return;
    const q = finalizeParsedQuestion(cur, answerKey);
    if (q) parsed.push(q);
    else {
      skipped += 1;
      const stemAll = cur.stemLines.join(' ');
      if (!cur.answerLines.length && cur.stemLines.length && countMatches(stemAll, /[\u4e00-\u9fff]/g) < 4 && countMatches(stemAll, /[A-Za-z]/g) >= 12) englishSkipped += 1;
    }
    cur = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/g, '');
    const trimmed = line.trim();
    if (!trimmed) { blankBefore = true; continue; }
    const hadBlank = blankBefore;
    blankBefore = false;

    const sec = detectSectionType(trimmed);
    if (sec) {
      flush();
      sectionType = sec;
      sectionJustChanged = true;
      inAnswerKey = false;
      continue;
    }
    const docHead = detectDocHeading(trimmed);
    if (docHead) {
      flush();
      sectionType = docHead.type;
      lastNum = 0;
      sectionJustChanged = true;
      inAnswerKey = false;
      continue;
    }
    if (/^(?:参考答案|答案及解析|参考答案及解析|答案与解析)[:：]?$/.test(trimmed)) {
      flush();
      inAnswerKey = true;
      continue;
    }
    if (inAnswerKey) {
      if (parseAnswerKeyLine(trimmed, answerKey)) continue;
    }
    const ansM = trimmed.match(/^(?:【\s*(?:参考)?答案\s*】\s*[:：]?|(?:参考)?答案\s*[:：]?|正确答案\s*[:：]?|答\s*[:：]|Answer\s*[:：]|Correct\s*Answer\s*[:：])\s*(.*)$/i);
    if (ansM && cur) {
      if (ansM[1].trim()) cur.answerLines.push(ansM[1].trim());
      cur.mode = 'answer';
      continue;
    }
    const expM = trimmed.match(/^(?:【\s*(?:解析|分析|说明)\s*】|(?:解析|分析|说明)|Explanation|Analysis)\s*[:：]\s*(.*)$/i);
    if (expM && cur) {
      if (expM[1].trim()) cur.explanationLines.push(expM[1].trim());
      cur.mode = 'explanation';
      continue;
    }
    const preQm = parseQuestionStart(trimmed);
    if (preQm) {
      const tr = detectTranslation(i, preQm);
      if (tr) {
        flush();
        const tq = buildTranslationCloze(tr.en, tr.zh);
        if (tq) parsed.push(tq);
        i = tr.endIndex;
        lastNum = 0;
        sectionJustChanged = false;
        inAnswerKey = false;
        continue;
      }
    }
    if (cur && cur.stemLines.length) {
      const opts = parseOptionLineForBank(trimmed);
      if (opts && acceptOptionsForCur(cur, opts)) {
        if (opts[0].key === '') opts.forEach((o, idx) => { o.key = String.fromCharCode(65 + cur.options.length + idx); });
        cur.options.push(...opts);
        cur.mode = 'options';
        continue;
      }
    }
    const choiceLike = sectionType === 'single' || sectionType === 'multiple' || sectionType === 'judge';
    let qm = preQm;
    if (!qm && choiceLike) {
      const loose = trimmed.match(/^(\d{1,4})[ \t　]+([^\d].*)$/);
      if (loose && loose[2].trim()) qm = { num: Number(loose[1]), rest: loose[2].trim() };
    }
    if (qm) {
      let accept = !cur || sectionJustChanged;
      if (!accept) {
        const looksQ = looksLikeQuestionStart(i, qm.rest);
        const parenPoint = /^[（(]\s*\d+\s*[）)]/.test(trimmed);
        if (choiceLike) {
          accept = qm.num > lastNum || hadBlank || (looksQ && qm.num >= lastNum);
        } else if (cur.mode === 'answer') {
          if (parenPoint && !looksQ) accept = false;
          else if (looksQ && qm.num >= lastNum) accept = true;
          else if (hadBlank && looksQ) accept = true;
          else if (hadBlank && qm.num >= lastNum && qm.rest.length >= 10) accept = true;
          else if (qm.num === lastNum + 1 && !cur.answerLines.some(l => /^\d{1,2}[.、．]/.test(l)) && qm.rest.length >= 12) accept = true;
          else if (hadBlank && qm.num < lastNum && qm.rest.length >= 12) accept = true;
        } else {
          accept = qm.num > lastNum || hadBlank || looksQ || isEnglishDominant(qm.rest);
        }
      }
      if (accept) {
        flush();
        let stemText = qm.rest;
        let inlineOpts = null;
        const stemSplit = splitStemInlineOptions(stemText);
        if (stemSplit) { stemText = stemSplit.stem; inlineOpts = stemSplit.options; }
        cur = {
          num: qm.num,
          stemLines: [stemText],
          options: inlineOpts || [],
          answerLines: [],
          explanationLines: [],
          mode: inlineOpts ? 'options' : 'stem',
          sectionType,
        };
        lastNum = qm.num;
        sectionJustChanged = false;
        inAnswerKey = false;
        continue;
      }
    }
    if (cur) {
      if (cur.mode === 'answer') cur.answerLines.push(trimmed);
      else if (cur.mode === 'explanation') cur.explanationLines.push(trimmed);
      else if (cur.options.length && cur.mode === 'options') cur.options[cur.options.length - 1].text = smartJoinLines([cur.options[cur.options.length - 1].text, trimmed]);
      else cur.stemLines.push(trimmed);
    }
  }
  flush();
  if (englishSkipped) warnings.push(`有 ${englishSkipped} 条英文句子没有给出答案或中文翻译（如选词填空原句），已跳过`);
  const otherSkipped = skipped - englishSkipped;
  if (otherSkipped > 0) warnings.push(`有 ${otherSkipped} 道题缺少答案或格式不完整，已跳过`);
  if (!parsed.length) {
    const notesQ = extractClozeFromNotes(text);
    if (notesQ.length) {
      warnings.push(`未识别到题号格式，已按笔记/知识点自动挖空生成 ${notesQ.length} 张卡片`);
      return { questions: notesQ, warnings };
    }
  }
  return { questions: parsed, warnings };
}

function docxLetters(n) {
  let out = '';
  let num = Math.max(1, Number(n) || 1);
  while (num > 0) {
    const rem = (num - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    num = Math.floor((num - 1) / 26);
  }
  return out;
}

function docxRoman(n) {
  const map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let num = Math.max(1, Number(n) || 1);
  let out = '';
  map.forEach(([v, s]) => { while (num >= v) { out += s; num -= v; } });
  return out;
}

function formatDocxListNumber(n, fmt) {
  if (fmt === 'upperLetter') return docxLetters(n);
  if (fmt === 'lowerLetter') return docxLetters(n).toLowerCase();
  if (fmt === 'upperRoman') return docxRoman(n);
  if (fmt === 'lowerRoman') return docxRoman(n).toLowerCase();
  if (fmt === 'decimalZero') return n < 10 ? '0' + n : String(n);
  return String(n);
}

// 解析 DOCX 的 word/numbering.xml，还原 Word 自动编号（题号与选项字母）
function parseDocxNumbering(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return null;
  const valOf = (parent, tag) => {
    const el = parent.getElementsByTagName(tag)[0];
    return el ? el.getAttribute('w:val') : null;
  };
  const readLevels = parent => {
    const levels = {};
    const lvlEls = Array.from(parent.getElementsByTagName('w:lvl'));
    lvlEls.forEach(lv => {
      const ilvl = lv.getAttribute('w:ilvl') || '0';
      levels[ilvl] = {
        start: Number(valOf(lv, 'w:start') || 1),
        numFmt: valOf(lv, 'w:numFmt') || 'decimal',
        lvlText: valOf(lv, 'w:lvlText') || `%${Number(ilvl) + 1}.`,
      };
    });
    return levels;
  };
  const abstracts = {};
  Array.from(doc.getElementsByTagName('w:abstractNum')).forEach(abs => {
    abstracts[abs.getAttribute('w:abstractNumId')] = readLevels(abs);
  });
  const nums = {};
  Array.from(doc.getElementsByTagName('w:num')).forEach(num => {
    const numId = num.getAttribute('w:numId');
    const absId = valOf(num, 'w:abstractNumId');
    if (numId == null || !abstracts[absId]) return;
    const levels = { ...abstracts[absId] };
    Array.from(num.getElementsByTagName('w:lvlOverride')).forEach(ov => {
      const ilvl = ov.getAttribute('w:ilvl') || '0';
      const so = ov.getElementsByTagName('w:startOverride')[0];
      if (so && levels[ilvl]) levels[ilvl] = { ...levels[ilvl], start: Number(so.getAttribute('w:val')) || 1 };
      const lvlEl = ov.getElementsByTagName('w:lvl')[0];
      if (lvlEl) levels[ilvl] = readLevels(ov)[ilvl] || levels[ilvl];
    });
    nums[numId] = levels;
  });
  return { get(numId, ilvl) { const lv = nums[numId]; return lv ? lv[String(ilvl)] : null; } };
}

async function extractDocxText(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const dv = new DataView(arrayBuffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('DOCX 文件结构损坏');
  const total = dv.getUint16(eocd + 10, true);
  let offset = dv.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8');
  const parts = {};
  const want = {
    'word/document.xml': true,
    'word/numbering.xml': true,
  };
  for (let n = 0; n < total; n++) {
    if (dv.getUint32(offset, true) !== 0x02014b50) break;
    const method = dv.getUint16(offset + 10, true);
    const compSize = dv.getUint32(offset + 20, true);
    const nameLen = dv.getUint16(offset + 28, true);
    const extraLen = dv.getUint16(offset + 30, true);
    const commentLen = dv.getUint16(offset + 32, true);
    const localOffset = dv.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    if (want[name]) {
      const lNameLen = dv.getUint16(localOffset + 26, true);
      const lExtraLen = dv.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + lNameLen + lExtraLen;
      const data = bytes.subarray(start, start + compSize);
      if (method === 0) parts[name] = data;
      else if (method === 8) {
        if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持 DOCX 解压，请升级浏览器或改用 TXT/粘贴文本');
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([data]).stream().pipeThrough(ds);
        parts[name] = new Uint8Array(await new Response(stream).arrayBuffer());
      }
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  if (!parts['word/document.xml']) throw new Error('没有在 DOCX 中找到正文内容');
  const xml = decoder.decode(parts['word/document.xml']);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (!doc.getElementsByTagName('parsererror').length) {
    let numbering = null;
    try {
      if (parts['word/numbering.xml']) numbering = parseDocxNumbering(decoder.decode(parts['word/numbering.xml']));
    } catch (e) { numbering = null; }
    const body = doc.getElementsByTagName('w:body')[0];
    if (!body) return '';
    const counters = {};
    const collectParaText = node => {
      let s = '';
      const kids = node.childNodes || [];
      for (let k = 0; k < kids.length; k++) {
        const c = kids[k];
        const ln = c.localName || c.nodeName;
        if (ln === 'pPr') continue;
        if (ln === 't') s += c.textContent || '';
        else if (ln === 'tab') s += '\t';
        else if (ln === 'br' || ln === 'cr') s += '\n';
        else if (ln === 'p') continue;
        else s += collectParaText(c);
      }
      return s;
    };
    const paragraphLabel = p => {
      if (!numbering) return '';
      const numIdEl = p.getElementsByTagName('w:numId')[0];
      if (!numIdEl) return '';
      const numId = numIdEl.getAttribute('w:val');
      const ilvlEl = p.getElementsByTagName('w:ilvl')[0];
      const ilvl = Number(ilvlEl ? ilvlEl.getAttribute('w:val') : 0) || 0;
      const fmt = numbering.get(numId, ilvl);
      if (!fmt || fmt.numFmt === 'bullet' || fmt.numFmt === 'none') return '';
      if (!counters[numId]) counters[numId] = [];
      if (counters[numId][ilvl] == null) counters[numId][ilvl] = fmt.start;
      const n = counters[numId][ilvl];
      counters[numId][ilvl] = n + 1;
      for (let lv = ilvl + 1; lv < 9; lv++) counters[numId][lv] = null;
      const label = String(fmt.lvlText || '%1').replace(/%(\d)/g, () => formatDocxListNumber(n, fmt.numFmt));
      return label + ' ';
    };
    const out = [];
    const bodyKids = Array.from(body.childNodes || []).filter(n => n.nodeType === 1);
    bodyKids.forEach(node => {
      const ln = node.localName || node.nodeName;
      if (ln === 'p') {
        out.push(paragraphLabel(node) + collectParaText(node));
      } else if (ln === 'tbl') {
        Array.from(node.childNodes || []).filter(r => r.nodeType === 1 && (r.localName || r.nodeName) === 'tr').forEach(tr => {
          const cells = Array.from(tr.childNodes || [])
            .filter(tc => tc.nodeType === 1 && (tc.localName || tc.nodeName) === 'tc')
            .map(tc => Array.from(tc.childNodes || [])
              .filter(x => x.nodeType === 1 && (x.localName || x.nodeName) === 'p')
              .map(p => collectParaText(p))
              .join(' ')
              .trim());
          out.push(cells.join('\t'));
        });
      }
    });
    return out.join('\n');
  }
  return xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '');
}

let pdfJsLoading = null;
async function loadPdfJs() {
  if (window.pdfjsLib) return window.pdfjsLib;
  if (pdfJsLoading) return pdfJsLoading;
  const sources = [
    ['https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js', 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js'],
    ['https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js', 'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js'],
    ['https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'],
  ];
  pdfJsLoading = (async () => {
    for (const [lib, worker] of sources) {
      try {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = lib;
          s.onload = resolve;
          s.onerror = reject;
          document.head.appendChild(s);
        });
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = worker;
          return window.pdfjsLib;
        }
      } catch (e) { /* 尝试下一个 CDN */ }
    }
    throw new Error('PDF 解析库加载失败：请检查网络，或把 PDF 另存为 DOCX/TXT，或直接粘贴文字');
  })();
  try { return await pdfJsLoading; } finally { pdfJsLoading = null; }
}

async function extractPdfText(arrayBuffer) {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let line = '';
    let lastY = null;
    const lines = [];
    content.items.forEach(it => {
      if (!it.str) return;
      const y = it.transform ? it.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4 && line.trim()) {
        lines.push(line.trim());
        line = '';
      }
      line += it.str;
      if (it.hasEOL) {
        if (line.trim()) lines.push(line.trim());
        line = '';
      }
      lastY = y;
    });
    if (line.trim()) lines.push(line.trim());
    pages.push(lines.join('\n'));
  }
  return pages.join('\n');
}

async function extractTextFromFile(file) {
  const name = file.name || '';
  if (/\.json$/i.test(name) || file.type === 'application/json') return file.text();
  if (/\.(txt|md|markdown|csv)$/i.test(name) || /^text\//.test(file.type)) return file.text();
  if (/\.docx$/i.test(name)) return extractDocxText(await file.arrayBuffer());
  if (/\.pdf$/i.test(name) || file.type === 'application/pdf') return extractPdfText(await file.arrayBuffer());
  if (/\.doc$/i.test(name)) throw new Error('旧版 .doc 暂不支持，请另存为 .docx 或复制文字粘贴');
  throw new Error('暂不支持该格式，请上传 PDF / DOCX / TXT / MD / JSON，或直接粘贴文字');
}

function customQuestionFormValues(q) {
  if (!q) return { question: '', options: '', answer: '', explanation: '' };
  if (q.type === 'cloze') {
    const body = q.text.replace(/\{\{(\d+)\}\}/g, (_, n) => {
      const b = q.blanks[Number(n) - 1];
      return b ? `【${b.answers.join('|')}】` : '';
    });
    const question = (q.prompt ? q.prompt + '\n' : '') + body;
    return { question, options: '', answer: '', explanation: q.explanation || '' };
  }
  return {
    question: q.question,
    options: q.options.map(o => `${o.key}. ${o.text}`).join('\n'),
    answer: q.type === 'judge' ? (q.answer[0] === 'A' ? '正确' : '错误') : q.answer.join(''),
    explanation: q.explanation || '',
  };
}

function customQuestionCard(q) {
  const optionsHtml = q.type !== 'cloze' && q.options
    ? `<div class="qi-options">${q.options.map(o => `<span class="${q.answer.includes(o.key) ? 'opt-correct' : ''}"><b>${o.key}.</b> ${escapeHtml(o.text)}</span>`).join('')}</div>`
    : '';
  const clozePreview = q.type === 'cloze'
    ? `<div class="qi-cloze-preview">${escapeHtml(q.text.replace(/\{\{\d+\}\}/g, '（ ）'))}</div>`
    : '';
  return `
    <article class="question-item">
      <div class="qi-head">
        <span class="badge badge-course ${courseTone(q.course)}">${escapeHtml(q.courseShort)}</span>
        <span class="badge badge-type type-${q.type}">${escapeHtml(q.typeName)}</span>
        <span class="badge badge-soft">${q.imported ? '上传' : '自建'}</span>
        ${q.type === 'cloze' ? `<span class="badge badge-soft">${q.blanks.length} 空</span>` : ''}
        <span class="qi-spacer"></span>
        <span class="badge badge-soft">${formatTime(q.createdAt)}</span>
      </div>
      <div class="qi-question">${escapeHtml(q.question)}</div>
      ${optionsHtml}
      ${clozePreview}
      <div class="qi-answer">正确答案：${correctAnswerHtml(q)}</div>
      ${q.explanation ? `<div class="qi-explain">解析：${escapeHtml(q.explanation)}</div>` : ''}
      <div class="qi-actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="practice-custom" data-id="${q.id}">试做本题</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="edit-question" data-id="${q.id}">编辑</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="delete-question" data-id="${q.id}">删除</button>
      </div>
    </article>`;
}

function uploadPreviewCounts(questions) {
  const c = { single: 0, multiple: 0, judge: 0, cloze: 0 };
  questions.forEach(q => { if (c[q.type] != null) c[q.type] += 1; });
  return c;
}

function questionFingerprint(p) {
  if (p.type === 'cloze') {
    return 'cloze|' + p.question + '|' + p.text + '|' + (p.blanks || []).map(b => b.answers.join('/')).join('|');
  }
  return p.type + '|' + p.question + '|' + (p.options || []).map(o => o.key + ':' + o.text).join('|') + '|' + (p.answer || []).join('');
}

function dedupeParsedQuestions(questions) {
  const seen = new Set();
  const out = [];
  questions.forEach(q => {
    const k = questionFingerprint(q);
    if (!seen.has(k)) { seen.add(k); out.push(q); }
  });
  return out;
}

function countDuplicateQuestions(questions) {
  const seen = new Set();
  let dup = 0;
  questions.forEach(q => {
    const k = questionFingerprint(q);
    if (seen.has(k)) dup += 1;
    else seen.add(k);
  });
  return dup;
}

function refreshUploadPreviewQuestions() {
  if (!uploadPreview || !Array.isArray(uploadPreview.rawQuestions)) return;
  const raw = uploadPreview.rawQuestions;
  const dup = countDuplicateQuestions(raw);
  const warnings = (uploadPreview.rawWarnings || []).slice();
  let questions = raw;
  if (uploadPreview.dedupe && dup > 0) {
    questions = dedupeParsedQuestions(raw);
    warnings.push(`已自动去掉 ${dup} 条完全重复的题（相同题干、选项和答案）`);
  } else if (dup > 0) {
    warnings.push(`检测到 ${dup} 条完全重复的题，已全部保留；可勾选「自动去掉完全重复的题」`);
  }
  uploadPreview.duplicateCount = dup;
  uploadPreview.questions = questions;
  uploadPreview.warnings = warnings;
}

function uploadPreviewHtml() {
  if (uploadBusy) return '<div class="upload-preview"><div class="upload-preview-head"><strong>正在解析文件，请稍候…</strong><span>PDF 首次解析需要联网加载解析库</span></div></div>';
  if (!uploadPreview) return '';
  const qs = uploadPreview.questions || [];
  const counts = uploadPreviewCounts(qs);
  const sample = qs.slice(0, 6);
  const typeLine = `单选 ${counts.single} · 多选 ${counts.multiple} · 判断 ${counts.judge} · 填空 ${counts.cloze}`;
  const warnings = uploadPreview.warnings || [];
  return `
    <div class="upload-preview">
      <div class="upload-preview-head">
        <strong>解析结果：共 ${qs.length} 题</strong>
        <span>${qs.length ? typeLine : '没有识别到题目'}</span>
      </div>
      ${warnings.length ? `<div class="upload-warnings">${warnings.map(w => `<div>· ${escapeHtml(w)}</div>`).join('')}</div>` : ''}
      ${qs.length ? `
        <div class="upload-samples">
          ${sample.map((p, i) => {
            const answer = p.type === 'cloze'
              ? p.blanks.map((b, bi) => `第${bi + 1}空：${b.answers[0]}`).join('；')
              : p.answer.join('、');
            const text = p.type === 'cloze'
              ? p.text.replace(/\{\{\d+\}\}/g, '（ ）')
              : p.question + (p.options ? '  ' + p.options.map(o => `${o.key}.${o.text}`).join(' ') : '');
            return `<div class="upload-sample"><span class="badge badge-type type-${p.type}">${TYPE_NAMES[p.type]}</span><div><div class="upload-sample-q">${escapeHtml(text.slice(0, 90))}${text.length > 90 ? '…' : ''}</div><div class="upload-sample-a">答案：${escapeHtml(String(answer).slice(0, 70))}${String(answer).length > 70 ? '…' : ''}</div></div></div>`;
          }).join('')}
          ${qs.length > sample.length ? `<div class="upload-more">仅预览前 ${sample.length} 题，保存后共 ${qs.length} 题。</div>` : ''}
        </div>
        <div class="form-actions" style="margin-top:12px">
          <button type="button" class="btn btn-primary" data-action="save-upload">保存为科目并开始刷题</button>
          <button type="button" class="btn btn-ghost" data-action="cancel-upload">取消</button>
        </div>
      ` : `
        <div class="upload-empty-tip">没有识别到完整题目。请确认文件里有带题号的题目（如「1. 题干」「A. 选项」「答案：A」），或包含「X是……」这类知识点句子；扫描版 PDF 需要先转成文字。</div>
      `}
    </div>`;
}

function renderCustomSubjectsSection() {
  if (!state.customCourses.length) return '';
  return `
    <section class="panel" style="margin-top:14px">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">我的科目 <span class="panel-count">${state.customCourses.length}</span></h2>
          <p class="panel-sub">上传生成的科目会像习思想、纲要一样出现在刷题、错题本、背诵和统计里。</p>
        </div>
      </div>
      <div class="subject-list">
        ${state.customCourses.map(c => {
          const count = state.customQuestions.filter(q => q.course === c.id).length;
          return `
            <div class="subject-item">
              <div class="subject-main">
                <span class="badge badge-course own">${escapeHtml(c.short)}</span>
                <strong>${escapeHtml(c.name)}</strong>
                <span class="subject-count">${count} 题</span>
              </div>
              <div class="subject-actions">
                <button type="button" class="btn btn-primary btn-sm" data-action="practice-subject" data-id="${c.id}" ${count ? '' : 'disabled'}>刷题</button>
                <button type="button" class="btn btn-ghost btn-sm" data-action="delete-subject" data-id="${c.id}">删除科目</button>
              </div>
            </div>`;
        }).join('')}
      </div>
    </section>`;
}

function renderCustomQuestionsSection() {
  const editing = editingQuestionId ? state.customQuestions.find(q => q.id === editingQuestionId) : null;
  const val = customQuestionFormValues(editing);
  const allCustom = state.customQuestions.slice().sort((a, b) => b.createdAt - a.createdAt);
  const list = customListExpanded ? allCustom : allCustom.slice(0, 20);
  const courseChoices = [['own', '我的题库']].concat(courseList().map(c => [c.id, c.short]));
  if (!courseChoices.some(([v]) => v === customCourse)) customCourse = 'own';
  return `
    <section class="panel" id="uploadBankPanel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">上传文件生成科目</h2>
          <p class="panel-sub">上传 PDF / DOCX / TXT / MD / JSON，或直接粘贴文字；系统会自动提取题目并识别题型，生成一个独立科目（像习思想、纲要一样），保存后直接开始刷题。</p>
        </div>
      </div>
      <form id="uploadBankForm" class="form-grid" autocomplete="off">
        <div class="form-row">
          <div class="form-label">选择文件<small>PDF / DOCX / TXT / MD / JSON</small></div>
          <div>
            <input id="uploadFile" class="form-control" type="file" accept=".pdf,.docx,.txt,.md,.markdown,.json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,application/json">
            <div class="form-hint">选择题会按「题号 + 选项 + 答案」识别；简答题/知识点会自动生成挖空。扫描版 PDF 无法直接取字，请先转成文字或直接粘贴。</div>
          </div>
        </div>
        <div class="form-row">
          <div class="form-label">科目名称<small>会自动创建这个分类</small></div>
          <div>
            <input id="uploadCourseName" class="form-control" type="text" maxlength="30" placeholder="例如：马克思主义基本原理" value="${escapeHtml(uploadPreview ? uploadPreview.defaultName : '')}">
          </div>
        </div>
        <div class="form-row">
          <div class="form-label">科目简称<small>可选</small></div>
          <div>
            <input id="uploadCourseShort" class="form-control" type="text" maxlength="6" placeholder="例如：马原（不填会自动取前 4 个字）" value="${escapeHtml(uploadPreview ? uploadPreview.defaultShort : '')}">
          </div>
        </div>
        <div class="form-row">
          <div class="form-label">或粘贴文字<small>没文件时用</small></div>
          <div>
            <textarea id="uploadPasteText" class="form-control" rows="3" placeholder="把题库或笔记文字直接粘到这里，例如：&#10;1. 中国式现代化的本质要求是（ ）&#10;A. ...&#10;答案：A"></textarea>
          </div>
        </div>
        <div class="form-row">
          <div class="form-label">重复题处理</div>
          <div>
            <label class="check-line"><input type="checkbox" id="uploadDedupe" ${uploadPreview && uploadPreview.dedupe ? 'checked' : ''}> 自动去掉完全重复的题（相同题干、选项和答案）</label>
            <div class="form-hint">不勾选会保留文件里的全部题目；检测到重复时会在预览里提示数量。</div>
          </div>
        </div>
        <div class="form-actions">
          <button type="submit" class="btn btn-primary" ${uploadBusy ? 'disabled' : ''}>${uploadBusy ? '正在解析…' : '解析并预览'}</button>
          ${uploadPreview ? '<button type="button" class="btn btn-ghost" data-action="cancel-upload">清除预览</button>' : ''}
        </div>
      </form>
      ${uploadPreviewHtml()}
    </section>

    ${renderCustomSubjectsSection()}

    <section class="panel" id="customQuestionPanel" style="margin-top:14px">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${editing ? '编辑题目' : '手动添加题目'}</h2>
          <p class="panel-sub">支持单选、多选、判断、填空（简答挖空）；系统会自动识别题型，保存后就能在刷题里抽到。</p>
        </div>
        ${editing ? '<button class="link-btn" type="button" data-action="cancel-question-edit">取消编辑</button>' : ''}
      </div>
      <form id="customQuestionForm" class="form-grid" autocomplete="off">
        <div class="form-row">
          <div class="form-label">所属题库</div>
          <div class="chip-row">
            ${courseChoices.map(([v, l]) => `<button type="button" class="chip${customCourse === v ? ' active' : ''}" data-cq-course="${v}">${l}</button>`).join('')}
          </div>
        </div>
        <div class="form-row">
          <div class="form-label">题型<small>默认自动识别</small></div>
          <div class="chip-row">
            ${[['auto', '自动识别'], ['single', '单选'], ['multiple', '多选'], ['judge', '判断'], ['cloze', '填空']].map(([v, l]) => `<button type="button" class="chip${customTypeMode === v ? ' active' : ''}" data-cq-type="${v}">${l}</button>`).join('')}
          </div>
        </div>
        <div class="form-row">
          <label class="form-label" for="cqQuestion">题干 / 原文<small>填空用【】标空</small></label>
          <div>
            <textarea id="cqQuestion" class="form-control" rows="3" placeholder="选择题写题干；填空（简答挖空）写原文，用【关键词】标出要挖空的地方">${escapeHtml(val.question)}</textarea>
            <div class="form-hint">填空示例：中国式现代化是【人口规模巨大】的现代化，是【全体人民共同富裕】的现代化。也可以第一行写题干问题，第二行起写挖空原文；【单选】等题型标签会自动忽略。</div>
          </div>
        </div>
        <div class="form-row">
          <label class="form-label" for="cqOptions">选项<small>选择题填写</small></label>
          <div>
            <textarea id="cqOptions" class="form-control" rows="4" placeholder="每行一个选项，例如：&#10;A. 选项一&#10;B. 选项二&#10;C. 选项三&#10;D. 选项四">${escapeHtml(val.options)}</textarea>
            <div class="form-hint">判断题可不填，系统会自动生成「正确 / 错误」；填空（简答挖空）留空。</div>
          </div>
        </div>
        <div class="form-row">
          <label class="form-label" for="cqAnswer">答案<small>单选 / 多选 / 判断 / 填空</small></label>
          <div>
            <input id="cqAnswer" class="form-control" type="text" placeholder="单选填 A；多选填 ABD；判断填 正确/错误；填空填答案要点（多个用 | 分隔）" value="${escapeHtml(val.answer)}">
            <div class="form-hint">填空也可以在原文用【】标空；用 ____ 占位时，在答案栏按顺序写答案，多个空用 | 分隔。</div>
          </div>
        </div>
        <div class="form-row">
          <label class="form-label" for="cqExplanation">解析<small>可选</small></label>
          <div>
            <textarea id="cqExplanation" class="form-control" rows="2" placeholder="易错点、记忆口诀或答案依据…">${escapeHtml(val.explanation)}</textarea>
          </div>
        </div>
        <div class="form-row">
          <div class="form-label">识别结果</div>
          <div id="cqDetect" class="detect-box"><span class="detect-label">自动识别</span><strong>待识别</strong><span class="detect-reason">输入题干后会自动识别题型</span></div>
        </div>
        <div class="form-actions">
          <button type="submit" class="btn btn-primary">${editing ? '保存修改' : '保存题目'}</button>
          <button type="button" class="btn btn-ghost" data-action="reset-question-form">清空</button>
          ${editing ? '<button type="button" class="btn btn-ghost" data-action="cancel-question-edit">取消</button>' : ''}
        </div>
      </form>
    </section>

    <section class="panel" style="margin-top:14px">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">我添加/上传的题目 <span class="panel-count">${allCustom.length}</span></h2>
          <p class="panel-sub">自建和上传的题目会一起进入随机抽题、错题本、收藏夹和统计。</p>
        </div>
      </div>
      ${list.length ? `<div class="question-list">${list.map(customQuestionCard).join('')}</div>` : `
        <div class="empty-state" style="padding:30px 18px">
          <h3 style="font-size:15px">还没有自建题目</h3>
          <p style="margin-bottom:0">在上面的表单里填一道题试试，或者直接上传文件生成一个完整科目。</p>
        </div>`}
      ${allCustom.length > 20 ? `<div class="list-more"><button type="button" class="btn btn-ghost btn-sm" data-action="toggle-custom-list">${customListExpanded ? '收起，只显示最近 20 题' : `显示全部 ${allCustom.length} 题`}</button></div>` : ''}
    </section>`;
}

function noteCard(n) {
  const badge = n.course === 'xin'
    ? '<span class="badge badge-course xin">习思想</span>'
    : n.course === 'gangyao'
      ? '<span class="badge badge-course gangyao">纲要</span>'
      : '<span class="badge badge-soft">通用</span>';
  return `
    <article class="note-card">
      <div class="note-meta">${badge}<span class="note-time">${formatTime(n.updatedAt)}</span></div>
      <h3>${escapeHtml(n.title)}</h3>
      <div class="note-content">${escapeHtml(n.content)}</div>
      <div class="note-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-action="edit-note" data-id="${n.id}">编辑</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="delete-note" data-id="${n.id}">删除</button>
      </div>
    </article>`;
}

function renderNotesSection() {
  const editing = editingNoteId ? state.notes.find(n => n.id === editingNoteId) : null;
  const notes = state.notes.slice().sort((a, b) => b.updatedAt - a.updatedAt);
  return `
    <section class="panel" id="notePanel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${editing ? '编辑笔记' : '写一条笔记'}</h2>
          <p class="panel-sub">记下易混点、口诀或老师强调的内容；笔记只保存在当前浏览器，可以随时修改。</p>
        </div>
        ${editing ? '<button class="link-btn" type="button" data-action="cancel-note-edit">取消编辑</button>' : ''}
      </div>
      <form id="noteForm" class="form-grid" autocomplete="off">
        <div class="form-row">
          <label class="form-label" for="noteTitle">标题<small>可选</small></label>
          <input id="noteTitle" class="form-control" type="text" placeholder="例如：易混知识点 / 考前速记" value="${escapeHtml(editing ? editing.title : '')}">
        </div>
        <div class="form-row">
          <div class="form-label">分类</div>
          <div class="chip-row">
            ${[['general', '通用'], ['xin', '习思想'], ['gangyao', '纲要']].map(([v, l]) => `<button type="button" class="chip${noteCourse === v ? ' active' : ''}" data-note-course="${v}">${l}</button>`).join('')}
          </div>
        </div>
        <div class="form-row">
          <label class="form-label" for="noteContent">内容</label>
          <textarea id="noteContent" class="form-control" rows="4" placeholder="写下要记的内容…">${escapeHtml(editing ? editing.content : '')}</textarea>
        </div>
        <div class="form-actions">
          <button type="submit" class="btn btn-primary">${editing ? '保存修改' : '保存笔记'}</button>
          <button type="button" class="btn btn-ghost" data-action="reset-note-form">清空</button>
          ${editing ? '<button type="button" class="btn btn-ghost" data-action="cancel-note-edit">取消</button>' : ''}
        </div>
      </form>
    </section>

    <section class="panel" style="margin-top:14px">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">我的笔记 <span class="panel-count">${notes.length}</span></h2>
          <p class="panel-sub">按最近修改排序，共 ${notes.length} 条。</p>
        </div>
      </div>
      ${notes.length ? `<div class="note-list">${notes.map(noteCard).join('')}</div>` : `
        <div class="empty-state" style="padding:30px 18px">
          <h3 style="font-size:15px">还没有笔记</h3>
          <p style="margin-bottom:0">在上面写一条试试：可以按习思想 / 纲要 / 通用分类，之后随时回来补充或修改。</p>
        </div>`}
    </section>`;
}

function renderCustomView() {
  const root = document.getElementById('view-custom');
  if (!root) return;
  const qCount = state.customQuestions.length;
  const nCount = state.notes.length;
  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">自建题库与笔记</h1>
        <p class="page-sub">上传文件自动提取题目并生成独立科目，也可以手动加题、写笔记；题型自动识别为单选 / 多选 / 判断 / 填空，保存后可参与随机刷题、错题本和统计。</p>
      </div>
      <div class="custom-switch">
        <button type="button" class="chip${customTab === 'questions' ? ' active' : ''}" data-custom-tab="questions">自建题库<span class="chip-count">${qCount}</span></button>
        <button type="button" class="chip${customTab === 'notes' ? ' active' : ''}" data-custom-tab="notes">我的笔记<span class="chip-count">${nCount}</span></button>
      </div>
    </div>
    ${customTab === 'notes' ? renderNotesSection() : renderCustomQuestionsSection()}
  `;
  bindCustomEvents(root);
}

function saveCustomQuestion(root) {
  const form = root.querySelector('#customQuestionForm');
  if (!form) return;
  const res = analyzeCustomQuestion({
    question: form.querySelector('#cqQuestion').value,
    options: form.querySelector('#cqOptions').value,
    answer: form.querySelector('#cqAnswer').value,
    typeMode: customTypeMode,
  });
  if (res.error || !res.payload) {
    toast(res.error || '请检查题目内容');
    updateCustomDetect(root);
    return;
  }
  const p = res.payload;
  const explanation = form.querySelector('#cqExplanation').value.trim();
  const meta = courseMeta(customCourse);
  const existing = editingQuestionId ? state.customQuestions.find(q => q.id === editingQuestionId) : null;
  const now = Date.now();
  const q = {
    id: existing ? existing.id : 'custom-' + now.toString(36) + Math.random().toString(36).slice(2, 6),
    custom: true,
    course: customCourse,
    type: p.type,
    section: '自建题库',
    question: p.question,
    title: p.question,
    courseName: meta.name,
    courseShort: meta.short,
    typeName: TYPE_NAMES[p.type],
    explanation,
    createdAt: existing ? existing.createdAt : now,
  };
  if (p.type === 'cloze') {
    q.text = p.text;
    q.blanks = p.blanks;
    q.fullAnswer = p.fullAnswer;
    q.prompt = p.prompt || '';
  } else {
    q.options = p.options;
    q.answer = p.answer;
  }
  if (existing) {
    const i = state.customQuestions.indexOf(existing);
    state.customQuestions[i] = q;
    if (state.session) {
      delete state.session.answers[q.id];
      if (state.session.optionOrders) delete state.session.optionOrders[q.id];
    }
    toast(`已更新为${TYPE_LABELS[p.type]}`);
  } else {
    state.customQuestions.push(q);
    toast(`已保存：${TYPE_LABELS[p.type]}${customCourse === 'own' ? ' · 我的题库' : ' · ' + meta.short}`);
  }
  editingQuestionId = null;
  customCourse = 'own';
  customTypeMode = 'auto';
  saveState();
  refreshQuestionIndex();
  renderAll();
}

function deleteCustomQuestion(id) {
  state.customQuestions = state.customQuestions.filter(q => q.id !== id);
  delete state.progress[id];
  state.wrongIds = state.wrongIds.filter(x => x !== id);
  state.favIds = state.favIds.filter(x => x !== id);
  if (state.session) {
    state.session.ids = state.session.ids.filter(x => x !== id);
    delete state.session.answers[id];
    if (state.session.optionOrders) delete state.session.optionOrders[id];
    if (!state.session.ids.length) state.session = null;
    else state.session.index = Math.max(0, Math.min(state.session.index, state.session.ids.length - 1));
  }
  if (editingQuestionId === id) editingQuestionId = null;
  saveState();
  refreshQuestionIndex();
  renderAll();
  toast('已删除自建题目');
}

function saveNoteForm(root) {
  const form = root.querySelector('#noteForm');
  if (!form) return;
  const title = form.querySelector('#noteTitle').value.trim();
  const content = form.querySelector('#noteContent').value.trim();
  if (!content) { toast('请先写点笔记内容'); return; }
  const existing = editingNoteId ? state.notes.find(n => n.id === editingNoteId) : null;
  const now = Date.now();
  const note = {
    id: existing ? existing.id : 'note-' + now.toString(36) + Math.random().toString(36).slice(2, 6),
    title: title || content.split('\n')[0].slice(0, 24),
    content,
    course: noteCourse,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };
  if (existing) {
    state.notes[state.notes.indexOf(existing)] = note;
    toast('笔记已更新');
  } else {
    state.notes.push(note);
    toast('笔记已保存');
  }
  editingNoteId = null;
  noteCourse = 'general';
  saveState();
  renderAll();
}

function uniqueCourseName(base) {
  const used = new Set(state.customCourses.map(c => c.name));
  let name = base;
  let n = 2;
  while (used.has(name)) {
    name = `${base}（${n}）`;
    n++;
  }
  return name;
}

function saveUploadedSubject(root) {
  if (!uploadPreview || !uploadPreview.questions.length) { toast('请先解析出题目'); return; }
  const nameInput = root.querySelector('#uploadCourseName');
  const shortInput = root.querySelector('#uploadCourseShort');
  const rawName = ((nameInput && nameInput.value.trim()) || uploadPreview.defaultName || '我的新科目').slice(0, 30);
  const name = uniqueCourseName(rawName);
  let short = (shortInput && shortInput.value.trim()) || uploadPreview.defaultShort || '';
  if (!short) short = name.replace(/[（(].*?[）)]/g, '').slice(0, 4) || '自建';
  short = short.slice(0, 6);
  const id = 'cc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const now = Date.now();
  state.customCourses.push({ id, name, short, createdAt: now });
  syncCourseMap();
  uploadPreview.questions.forEach((p, i) => {
    const q = makeCustomQuestion(p, id, p.explanation || '', `up-${id}-${i + 1}`, now + i);
    q.imported = true;
    state.customQuestions.push(q);
  });
  const count = uploadPreview.questions.length;
  uploadPreview = null;
  editingQuestionId = null;
  customListExpanded = false;
  refreshQuestionIndex();
  const cfg = { ...DEFAULT_SETUP, course: id, types: [], range: 'all', count: 20, order: 'random', shuffleOptions: !!state.setup.shuffleOptions };
  state.setup = { ...cfg };
  saveState();
  renderAll();
  toast(`已生成科目「${short}」：共 ${count} 题`);
  startQuiz(cfg);
}

function deleteCustomCourse(id) {
  const course = state.customCourses.find(c => c.id === id);
  if (!course) return;
  const ids = new Set(state.customQuestions.filter(q => q.course === id).map(q => q.id));
  state.customCourses = state.customCourses.filter(c => c.id !== id);
  state.customQuestions = state.customQuestions.filter(q => q.course !== id);
  ids.forEach(qid => { delete state.progress[qid]; });
  state.wrongIds = state.wrongIds.filter(x => !ids.has(x));
  state.favIds = state.favIds.filter(x => !ids.has(x));
  if (state.session && state.session.ids.some(x => ids.has(x))) { state.session = null; state.draft = null; }
  if (state.setup.course === id) state.setup.course = 'all';
  if (customCourse === id) customCourse = 'own';
  if (reciteCourse === id) reciteCourse = 'all';
  if (wrongCourse === id) wrongCourse = 'all';
  if (favCourse === id) favCourse = 'all';
  saveState();
  refreshQuestionIndex();
  renderAll();
  toast(`已删除科目「${course.short}」`);
}

function practiceSubject(id) {
  const cfg = { ...DEFAULT_SETUP, course: id, types: [], range: 'all', count: 20, order: 'random', shuffleOptions: !!state.setup.shuffleOptions };
  state.setup = { ...cfg };
  saveState();
  startQuiz(cfg);
}

function bindCustomEvents(root) {
  root.onclick = e => {
    const tabBtn = e.target.closest('[data-custom-tab]');
    if (tabBtn) {
      customTab = tabBtn.dataset.customTab;
      editingQuestionId = null;
      editingNoteId = null;
      renderCustomView();
      return;
    }
    const cqCourse = e.target.closest('[data-cq-course]');
    if (cqCourse) {
      customCourse = cqCourse.dataset.cqCourse;
      root.querySelectorAll('[data-cq-course]').forEach(b => b.classList.toggle('active', b.dataset.cqCourse === customCourse));
      return;
    }
    const cqType = e.target.closest('[data-cq-type]');
    if (cqType) {
      customTypeMode = cqType.dataset.cqType;
      root.querySelectorAll('[data-cq-type]').forEach(b => b.classList.toggle('active', b.dataset.cqType === customTypeMode));
      updateCustomDetect(root);
      return;
    }
    const noteCourseBtn = e.target.closest('[data-note-course]');
    if (noteCourseBtn) {
      noteCourse = noteCourseBtn.dataset.noteCourse;
      root.querySelectorAll('[data-note-course]').forEach(b => b.classList.toggle('active', b.dataset.noteCourse === noteCourse));
      return;
    }
    const actionBtn = e.target.closest('[data-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.action;
    const id = actionBtn.dataset.id;
    if (action === 'toggle-custom-list') {
      customListExpanded = !customListExpanded;
      renderCustomView();
      return;
    }
    if (action === 'save-upload') {
      saveUploadedSubject(root);
      return;
    }
    if (action === 'cancel-upload') {
      uploadPreview = null;
      renderCustomView();
      return;
    }
    if (action === 'practice-subject') {
      practiceSubject(id);
      return;
    }
    if (action === 'delete-subject') {
      const course = state.customCourses.find(x => x.id === id);
      if (!course) return;
      const count = state.customQuestions.filter(q => q.course === id).length;
      showModal({
        title: `删除科目「${course.name}」？`,
        body: `会删除该科目下的 ${count} 道题，以及它们的练习记录、错题和收藏，此操作不可撤销。`,
        okText: '删除科目',
        danger: true,
        onOk: () => deleteCustomCourse(id),
      });
      return;
    }
    if (action === 'reset-question-form' || action === 'cancel-question-edit') {
      editingQuestionId = null;
      customCourse = 'own';
      customTypeMode = 'auto';
      renderCustomView();
      return;
    }
    if (action === 'edit-question') {
      const q = state.customQuestions.find(x => x.id === id);
      if (!q) return;
      editingQuestionId = q.id;
      customCourse = q.course;
      customTypeMode = 'auto';
      customTab = 'questions';
      renderCustomView();
      const panel = document.getElementById('customQuestionPanel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (action === 'delete-question') {
      const q = state.customQuestions.find(x => x.id === id);
      if (!q) return;
      showModal({
        title: '删除这道自建题目？',
        body: `「${q.question.slice(0, 40)}${q.question.length > 40 ? '…' : ''}」会从题库和练习记录中移除，此操作不可撤销。`,
        okText: '删除',
        danger: true,
        onOk: () => deleteCustomQuestion(id),
      });
      return;
    }
    if (action === 'practice-custom') {
      if (state.customQuestions.some(x => x.id === id)) {
        startQuiz({ ...state.setup, range: 'all', count: 1, order: 'random' }, [id]);
      }
      return;
    }
    if (action === 'reset-note-form' || action === 'cancel-note-edit') {
      editingNoteId = null;
      noteCourse = 'general';
      renderCustomView();
      return;
    }
    if (action === 'edit-note') {
      const n = state.notes.find(x => x.id === id);
      if (!n) return;
      editingNoteId = n.id;
      noteCourse = n.course;
      customTab = 'notes';
      renderCustomView();
      const panel = document.getElementById('notePanel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (action === 'delete-note') {
      const n = state.notes.find(x => x.id === id);
      if (!n) return;
      showModal({
        title: '删除这条笔记？',
        body: `「${n.title}」删除后无法恢复。`,
        okText: '删除',
        danger: true,
        onOk: () => {
          state.notes = state.notes.filter(x => x.id !== id);
          if (editingNoteId === id) editingNoteId = null;
          saveState();
          renderAll();
          toast('笔记已删除');
        },
      });
    }
  };

  const qForm = root.querySelector('#customQuestionForm');
  if (qForm) {
    qForm.addEventListener('submit', e => { e.preventDefault(); saveCustomQuestion(root); });
    ['#cqQuestion', '#cqOptions', '#cqAnswer'].forEach(sel => {
      const el = qForm.querySelector(sel);
      if (el) el.addEventListener('input', () => updateCustomDetect(root));
    });
    updateCustomDetect(root);
  }
  const nForm = root.querySelector('#noteForm');
  if (nForm) {
    nForm.addEventListener('submit', e => { e.preventDefault(); saveNoteForm(root); });
  }
  const uploadForm = root.querySelector('#uploadBankForm');
  if (uploadForm) {
    const fileInput = uploadForm.querySelector('#uploadFile');
    if (fileInput) {
      fileInput.addEventListener('change', () => {
        const f = fileInput.files && fileInput.files[0];
        if (!f) return;
        const nameEl = uploadForm.querySelector('#uploadCourseName');
        if (nameEl && !nameEl.value.trim()) nameEl.value = f.name.replace(/\.[^.]+$/, '').slice(0, 30);
      });
    }
    uploadForm.addEventListener('submit', async e => {
      e.preventDefault();
      if (uploadBusy) return;
      const file = fileInput && fileInput.files && fileInput.files[0];
      const pasteEl = uploadForm.querySelector('#uploadPasteText');
      const paste = pasteEl ? pasteEl.value.trim() : '';
      if (!file && !paste) { toast('请先选择文件，或粘贴文字'); return; }
      const nameEl = uploadForm.querySelector('#uploadCourseName');
      const shortEl = uploadForm.querySelector('#uploadCourseShort');
      const dedupeEl = uploadForm.querySelector('#uploadDedupe');
      const dedupe = !!(dedupeEl && dedupeEl.checked);
      const defaultName = ((nameEl && nameEl.value.trim()) || (file ? file.name.replace(/\.[^.]+$/, '') : '我的新科目')).slice(0, 30);
      const defaultShort = shortEl ? shortEl.value.trim() : '';
      uploadBusy = true;
      uploadPreview = { defaultName, defaultShort, dedupe, questions: [], warnings: [], fileName: file ? file.name : '粘贴文本' };
      renderCustomView();
      try {
        let text = '';
        if (file) text = await extractTextFromFile(file);
        else text = paste;
        if (!text || !text.trim()) throw new Error('没有读取到文字：扫描版 PDF 需要先转成文字，或直接粘贴文本');
        const parsed = parseQuestionBankText(text);
        uploadPreview = {
          defaultName, defaultShort, dedupe,
          rawQuestions: parsed.questions,
          rawWarnings: parsed.warnings,
          questions: parsed.questions,
          warnings: parsed.warnings,
          fileName: file ? file.name : '粘贴文本',
        };
        refreshUploadPreviewQuestions();
      } catch (err) {
        uploadPreview = null;
        toast((err && err.message) || '解析失败，请检查文件内容');
      } finally {
        uploadBusy = false;
        renderCustomView();
      }
    });
    const dedupeInput = uploadForm.querySelector('#uploadDedupe');
    if (dedupeInput) {
      dedupeInput.addEventListener('change', () => {
        if (!uploadPreview || !uploadPreview.rawQuestions) return;
        const nameEl = uploadForm.querySelector('#uploadCourseName');
        const shortEl = uploadForm.querySelector('#uploadCourseShort');
        if (nameEl) uploadPreview.defaultName = nameEl.value.trim() || uploadPreview.defaultName;
        if (shortEl) uploadPreview.defaultShort = shortEl.value.trim();
        uploadPreview.dedupe = dedupeInput.checked;
        refreshUploadPreviewQuestions();
        renderCustomView();
      });
    }
  }
}

/* ============================================================
   启动
   ============================================================ */

function setupPwa() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    // 新版本 Service Worker 接管后自动刷新一次页面，让新版样式和脚本立即生效
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true;
      location.reload();
    });
    const doRegister = () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
        const checkUpdate = () => { reg.update().catch(() => {}); };
        // 从桌面图标切回前台 / 从后台恢复时主动检查更新（安卓 PWA 恢复常常不触发页面导航）
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkUpdate();
        });
        window.addEventListener('pageshow', e => { if (e.persisted) checkUpdate(); });
        window.addEventListener('focus', checkUpdate);
      }).catch(() => {});
    };
    if (document.readyState === 'complete') doRegister();
    else window.addEventListener('load', doRegister);
  }
  const installBtn = document.getElementById('installBtn');
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (!installBtn || standalone) return;
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.hidden = false;
  });
  installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    try { await deferredPrompt.userChoice; } catch (e) { /* 忽略用户取消 */ }
    deferredPrompt = null;
    installBtn.hidden = true;
  });
  window.addEventListener('appinstalled', () => {
    installBtn.hidden = true;
    deferredPrompt = null;
    toast('已安装到桌面，可以离线刷题了');
  });
}

function init() {
  document.documentElement.dataset.theme = state.theme;
  setupPwa();
  const themeBtn = document.getElementById('themeBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = state.theme;
      saveState();
    });
  }
  const tabs = document.getElementById('tabs');
  if (tabs) {
    tabs.addEventListener('click', e => {
      const btn = e.target.closest('.tab');
      if (!btn) return;
      switchTab(btn.dataset.tab);
    });
  }
  const brand = document.getElementById('brandLink');
  if (brand) {
    brand.addEventListener('click', e => {
      e.preventDefault();
      switchTab('quiz');
    });
  }
  document.addEventListener('keydown', handleGlobalKeydown);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const modal = document.getElementById('modal');
      if (modal && !modal.hidden) closeModal();
    }
  });
  renderAll();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
