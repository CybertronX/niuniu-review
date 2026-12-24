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
const TYPE_NAMES = { single: '单选', multiple: '多选', judge: '判断', cloze: '填空' };
const TYPE_LABELS = { single: '单选题', multiple: '多选题', judge: '判断题', cloze: '填空题（简答挖空）' };
const STORAGE_KEY = 'final_quiz_state_v2';
const DEFAULT_SETUP = { course: 'all', types: [], range: 'all', count: 20, order: 'random', shuffleOptions: false };
const MASTERED_LINE = 80;

function courseMeta(course) {
  if (course === 'own') return { name: '我的题库', short: '自建' };
  const c = DATA.meta.courses[course] || DATA.meta.courses.xin;
  return { name: c.name, short: c.short };
}

function normalizeCustomQuestion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : '';
  const type = ['single', 'multiple', 'judge', 'cloze'].includes(raw.type) ? raw.type : '';
  const course = ['own', 'xin', 'gangyao'].includes(raw.course) ? raw.course : 'own';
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
  const custom = state && Array.isArray(state.customQuestions) ? state.customQuestions : [];
  QUESTIONS = BASE_QUESTIONS.concat(custom);
  BY_ID = new Map(QUESTIONS.map(q => [q.id, q]));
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
  const customQuestions = Array.isArray(raw.customQuestions) ? raw.customQuestions.map(normalizeCustomQuestion).filter(Boolean) : [];
  const notes = Array.isArray(raw.notes) ? raw.notes.map(normalizeNote).filter(Boolean) : [];
  const validIds = new Set(BASE_QUESTIONS.map(q => q.id).concat(customQuestions.map(q => q.id)));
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
    customQuestions,
    notes,
  };
  const validTypes = ['single', 'multiple', 'judge', 'cloze'];
  s.setup.types = s.setup.types.filter(t => validTypes.includes(t));
  s.setup.shuffleOptions = s.setup.shuffleOptions === true || s.setup.shuffleOptions === 'true';
  if (!['quiz', 'recite', 'wrong', 'fav', 'stats', 'custom'].includes(s.tab)) s.tab = 'quiz';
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
function showModal({ title, body, okText = '确定', cancelText = '取消', danger = true, onOk }) {
  const modal = document.getElementById('modal');
  if (!modal) return;
  document.getElementById('modalTitle').textContent = title || '确认操作';
  document.getElementById('modalBody').textContent = body || '';
  const ok = document.getElementById('modalOk');
  const cancel = document.getElementById('modalCancel');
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

function renderAll() {
  document.documentElement.dataset.theme = state.theme;
  document.querySelectorAll('.tab').forEach(t => {
    const on = t.dataset.tab === state.tab;
    t.classList.toggle('active', on);
    t.setAttribute('aria-current', on ? 'page' : 'false');
  });
  ['quiz', 'recite', 'wrong', 'fav', 'custom', 'stats'].forEach(tab => {
    const el = document.getElementById('view-' + tab);
    if (el) el.hidden = tab !== state.tab;
  });
  renderHeaderBadges();
  updateTodayPill();
  renderQuizView();
  renderReciteView();
  renderWrongView();
  renderFavView();
  renderCustomView();
  renderStatsView();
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
  const list = allCloze.filter(q => reciteCourse === 'all' || q.course === reciteCourse);
  const ownCloze = allCloze.filter(q => q.course === 'own').length;
  const chip = (value, label, count) =>
    `<button type="button" class="chip${reciteCourse === value ? ' active' : ''}" data-recite-course="${value}">${label}<span class="chip-count">${count}</span></button>`;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">简答 · 论述挖空背诵</h1>
        <p class="page-sub">把关键词遮住，先在心里默背，再点开对照。共 ${allCloze.length} 张挖空卡${ownCloze ? `（含自建 ${ownCloze} 张）` : ''}，覆盖两份资料里的全部简答与论述题。</p>
      </div>
    </div>
    <div class="recite-toolbar">
      <div class="chip-row">
        ${chip('all', '全部', allCloze.length)}
        ${chip('xin', '习思想', allCloze.filter(q => q.course === 'xin').length)}
        ${chip('gangyao', '纲要', allCloze.filter(q => q.course === 'gangyao').length)}
        ${ownCloze ? chip('own', '自建', ownCloze) : ''}
      </div>
      <button type="button" class="btn btn-ghost btn-sm" data-action="recite-reset">全部重新遮挡</button>
    </div>
    ${list.length ? `<div class="recite-grid">${list.map(q => {
      const cardRevealed = q.blanks.every((_, idx) => reciteRevealed[q.id + ':' + idx]);
      return `
        <article class="recite-card" data-card="${q.id}">
          <div class="recite-card-head">
            <span class="badge badge-course ${q.course}">${q.courseShort}</span>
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
        <span class="badge badge-course ${q.course}">${q.courseShort}</span>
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
        ${chip('xin', '习思想', allWrong.filter(q => q.course === 'xin').length)}
        ${chip('gangyao', '纲要', allWrong.filter(q => q.course === 'gangyao').length)}
        ${state.customQuestions.length ? chip('own', '自建', allWrong.filter(q => q.course === 'own').length) : ''}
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
        ${chip('xin', '习思想', allFav.filter(q => q.course === 'xin').length)}
        ${chip('gangyao', '纲要', allFav.filter(q => q.course === 'gangyao').length)}
        ${state.customQuestions.length ? chip('own', '自建', allFav.filter(q => q.course === 'own').length) : ''}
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
  const keys = ['customQuestions', 'notes', 'progress', 'wrongIds', 'favIds', 'activity', 'setup', 'theme'];
  if (!keys.some(k => k in data)) return { error: '没有在文件中识别到备份数据' };
  const present = {};
  keys.forEach(k => { present[k] = k in data; });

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
    if (!['all', 'xin', 'gangyao', 'own'].includes(raw.course)) raw.course = 'all';
    if (raw.course === 'own' && !effectiveCustom.length) raw.course = 'all';
    if (!['all', 'unseen', 'wrong', 'fav', 'weak'].includes(raw.range)) raw.range = 'all';
    if (!['random', 'sequential'].includes(raw.order)) raw.order = 'random';
    const validCounts = ['all', 10, 20, 40];
    if (!validCounts.includes(raw.count) && !validCounts.includes(Number(raw.count))) raw.count = 20;
    else if (raw.count !== 'all') raw.count = Number(raw.count);
    setup = { ...DEFAULT_SETUP, ...raw };
  }
  const theme = data.theme === 'dark' || data.theme === 'light' ? data.theme : null;
  const hasLearning = ['progress', 'wrongIds', 'favIds', 'activity'].some(k => present[k]);
  return { customQuestions, notes, progress, activity, wrongIds, favIds, setup, theme, hasLearning, present };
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
    if (result.present.customQuestions) coverParts.push('自建题库');
    if (result.present.notes) coverParts.push('笔记');
    if (result.hasLearning) coverParts.push('学习记录');
    showModal({
      title: '导入备份？',
      body: `备份包含：自建题目 ${importQ} 道、笔记 ${importN} 条${learningText}。导入后会覆盖当前的${coverParts.join('、')}（当前自建 ${state.customQuestions.length} 题、笔记 ${state.notes.length} 条），此操作不可撤销。`,
      okText: '覆盖导入',
      danger: true,
      onOk: () => {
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
        toast(`已导入备份：自建 ${state.customQuestions.length} 题、笔记 ${state.notes.length} 条`);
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
  const label = subject === 'all' ? '全部' : COURSES[subject].short;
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
  const cs = ['xin', 'gangyao'].concat(state.customQuestions.length ? ['own'] : []).map(courseStat);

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

  const clearSubjects = [['xin', '习思想'], ['gangyao', '纲要']];
  if (state.customQuestions.length) clearSubjects.push(['own', '自建']);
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
      <div class="stat-card"><div class="stat-value">${total}</div><div class="stat-label">题库总量</div><div class="stat-note">${state.customQuestions.length ? `含自建 ${state.customQuestions.length} 题` : '两门课全部题型'}</div></div>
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
                <span style="color:var(--ink);font-weight:700">${escapeHtml(COURSES[c.cid].short)}</span>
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
        <p class="page-sub" style="margin:0">导出的 JSON 文件包含自建题库、笔记、练习记录、错题、收藏和设置；换手机或清除站点数据后可导入恢复。当前自建 ${state.customQuestions.length} 题、笔记 ${state.notes.length} 条。</p>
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
        <span class="badge badge-course ${q.course}">${escapeHtml(q.courseShort)}</span>
        <span class="badge badge-type type-${q.type}">${escapeHtml(q.typeName)}</span>
        <span class="badge badge-soft">自建</span>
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

function renderCustomQuestionsSection() {
  const editing = editingQuestionId ? state.customQuestions.find(q => q.id === editingQuestionId) : null;
  const val = customQuestionFormValues(editing);
  const list = state.customQuestions.slice().sort((a, b) => b.createdAt - a.createdAt);
  return `
    <section class="panel" id="customQuestionPanel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">${editing ? '编辑题目' : '添加题目'}</h2>
          <p class="panel-sub">支持单选、多选、判断、填空（简答挖空）；系统会自动识别题型，保存后就能在刷题里抽到。</p>
        </div>
        ${editing ? '<button class="link-btn" type="button" data-action="cancel-question-edit">取消编辑</button>' : ''}
      </div>
      <form id="customQuestionForm" class="form-grid" autocomplete="off">
        <div class="form-row">
          <div class="form-label">所属题库</div>
          <div class="chip-row">
            ${[['own', '我的题库'], ['xin', '习思想'], ['gangyao', '纲要']].map(([v, l]) => `<button type="button" class="chip${customCourse === v ? ' active' : ''}" data-cq-course="${v}">${l}</button>`).join('')}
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
          <h2 class="panel-title">我添加的题目 <span class="panel-count">${list.length}</span></h2>
          <p class="panel-sub">自建题目会一起进入随机抽题、错题本、收藏夹和统计。</p>
        </div>
      </div>
      ${list.length ? `<div class="question-list">${list.map(customQuestionCard).join('')}</div>` : `
        <div class="empty-state" style="padding:30px 18px">
          <h3 style="font-size:15px">还没有自建题目</h3>
          <p style="margin-bottom:0">在上面的表单里填一道题试试：选择题填选项和答案字母，判断题直接填「正确 / 错误」，填空题用【】标出关键词。</p>
        </div>`}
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
        <p class="page-sub">自己加题、写笔记：题目会自动识别成准确的题型（单选 / 多选 / 判断 / 填空），保存后可直接参与随机刷题、错题本和统计。</p>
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
}

/* ============================================================
   启动
   ============================================================ */

function setupPwa() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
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
