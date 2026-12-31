/* ============================================================================
   习概通 · XiGai Atlas — 完整交互引擎
   零外部依赖 · 本地持久化 · 挖空背诵 · 50题刷题 · 闪卡队列 · 模拟大题计时自评
   ============================================================================ */

(function () {
  'use strict';

  var STORAGE_KEY = 'xigai_atlas_state_v1';
  var EXAM_DATE = new Date('2027-01-09T14:00:00+08:00');
  var OUTLINE = window.XIGAI_OUTLINE || [];
  var QUIZ = window.XIGAI_QUIZ || [];
  var FLASHCARDS = window.XIGAI_FLASHCARDS || [];
  var PLENUM = window.XIGAI_PLENUM || {};
  var CONFUSING = window.XIGAI_CONFUSING || [];
  var MOCKS = window.XIGAI_MOCK_EXAMS || [];
  var PLAN = window.XIGAI_PLAN || [];

  var THEMES = ['paper', 'sepia', 'ink'];
  var THEME_LABEL = { paper: '纸', sepia: '护', ink: '夜' };

  var state = loadState();
  var ui = {
    tab: 'home',
    // home filters
    homeTier: 'ALL',
    homeSearch: '',
    // outline
    outlineId: 'q14',
    outlineViewMode: 'detail', // detail | overview
    outlineCloze: false,
    outlineShowFull: false,
    // quiz
    quizScope: 'all',
    quizMode: 'practice', // practice | exam
    quizShuffle: false,
    quizList: [],
    quizIdx: 0,
    quizAnswers: {}, // { [qId]: ['A'] }
    quizChecked: {}, // { [qId]: true }
    quizExamSubmitted: false,
    quizStartTs: null,
    // flashcards
    fcCat: 'all',
    fcQueue: [],
    fcFlipped: false,
    // plenum
    plenumCloze: false,
    confuseSearch: '',
    // mock
    mockId: MOCKS[0] ? MOCKS[0].id : 'mock1',
    mockShowRubric: false,
    mockRemainSec: (MOCKS[0] ? MOCKS[0].minutes : 35) * 60,
    mockTimerId: null,
    mockRunning: false
  };

  function defaultState() {
    return {
      theme: 'paper',
      fontsize: 'normal',
      mastery: {},
      planDone: {},
      wrongIds: [],
      quizStats: { answered: 0, correct: 0 },
      fcStatus: {},
      mockDrafts: {},
      mockChecks: {}
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      var parsed = JSON.parse(raw);
      return Object.assign(defaultState(), parsed || {});
    } catch (e) {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) { /* ignore quota */ }
    updateTopBadges();
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderCloze(text, isHidden) {
    var safe = esc(text);
    return safe.replace(/\{\{([^}]+)\}\}/g, function (_, term) {
      var cls = isHidden ? 'cloze-term hidden' : 'cloze-term';
      return '<span class="' + cls + '" tabindex="0" role="button" title="点击显示或隐藏关键词">' + term + '</span>';
    });
  }

  function toast(msg) {
    var root = document.getElementById('toast-root');
    if (!root) return;
    root.innerHTML = '<div class="toast-msg">' + esc(msg) + '</div>';
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { root.innerHTML = ''; }, 2200);
  }

  function applyThemeAndFont() {
    document.documentElement.classList.add('no-theme-trans');
    document.documentElement.setAttribute('data-theme', state.theme || 'paper');
    document.documentElement.setAttribute('data-fontsize', state.fontsize || 'normal');
    var tl = document.getElementById('theme-label');
    if (tl) tl.textContent = THEME_LABEL[state.theme] || '纸';
    var fl = document.getElementById('fontsize-label');
    if (fl) fl.textContent = state.fontsize === 'large' ? 'A+' : 'A';
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        document.documentElement.classList.remove('no-theme-trans');
      });
    });
  }

  function getCoreItems() {
    return OUTLINE.filter(function (x) { return x.type === 'core'; });
  }

  function updateTopBadges() {
    var core = getCoreItems();
    var masteredCount = core.filter(function (x) { return state.mastery[x.id] === 2; }).length;
    var bm = document.getElementById('badge-mastered');
    if (bm) bm.textContent = masteredCount + '/' + core.length;

    var bw = document.getElementById('badge-wrong');
    if (bw) {
      var wc = (state.wrongIds || []).length;
      bw.textContent = wc + '错';
      bw.style.display = wc > 0 ? 'inline-flex' : 'none';
    }
  }

  function switchTab(tab) {
    if (!tab) return;
    ui.tab = tab;
    document.querySelectorAll('.view').forEach(function (v) {
      v.classList.toggle('active', v.id === 'view-' + tab);
    });
    document.querySelectorAll('[data-tab]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === tab);
    });
    renderCurrentTab();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderCurrentTab() {
    if (ui.tab === 'home') renderHome();
    else if (ui.tab === 'outline') renderOutline();
    else if (ui.tab === 'quiz') renderQuiz();
    else if (ui.tab === 'flashcards') renderFlashcards();
    else if (ui.tab === 'plenum') renderPlenum();
    else if (ui.tab === 'mock') renderMock();
  }

  function openQuestion(qId) {
    ui.outlineId = qId;
    ui.outlineViewMode = 'detail';
    ui.outlineShowFull = false;
    switchTab('outline');
  }

  function tierBadge(item) {
    if (item.tier === 'S') return '<span class="chip chip-s">S级 ★★★★★</span>';
    if (item.tier === 'A') return '<span class="chip chip-a">A级 ★★★★</span>';
    if (item.tier === 'EXT') return '<span class="chip chip-ext">拓展补充</span>';
    return '<span class="chip chip-b">B级 ' + '★'.repeat(item.stars) + '</span>';
  }

  function masteryLabel(level) {
    if (level === 2) return '<span class="status-dot s2">已默写</span>';
    if (level === 1) return '<span class="status-dot s1">已熟悉</span>';
    return '<span class="status-dot">未背诵</span>';
  }

  // ==========================================================================
  // 1. 总览冲刺仪表盘
  // ==========================================================================
  function renderHome() {
    var el = document.getElementById('view-home');
    var core = getCoreItems();
    var m2 = core.filter(function (x) { return state.mastery[x.id] === 2; }).length;
    var m1 = core.filter(function (x) { return state.mastery[x.id] === 1; }).length;
    var fcGood = FLASHCARDS.filter(function (c) { return state.fcStatus[c.id] === 'good'; }).length;
    var wrongCount = (state.wrongIds || []).length;
    var acc = state.quizStats.answered > 0
      ? Math.round((state.quizStats.correct / state.quizStats.answered) * 100) + '%'
      : '--';

    var now = new Date();
    var diffDays = Math.max(0, Math.ceil((EXAM_DATE.getTime() - now.getTime()) / (1000 * 3600 * 24)));

    var filtered = OUTLINE.filter(function (item) {
      if (ui.homeTier !== 'ALL' && item.tier !== ui.homeTier) return false;
      if (ui.homeSearch.trim()) {
        var kw = ui.homeSearch.trim().toLowerCase();
        var hay = (item.num + ' ' + item.title + ' ' + item.chapter + ' ' + item.tags.join(' ')).toLowerCase();
        if (hay.indexOf(kw) === -1) return false;
      }
      return true;
    });

    function buildHomeGridHtml(list) {
      if (!list.length) return '<div style="color:var(--ink-3);padding:16px;">未找到匹配题目，请清空筛选关键词。</div>';
      return list.map(function (item) {
        var lv = state.mastery[item.id] || 0;
        return (
          '<div class="q-card" data-open-q="' + item.id + '">' +
            '<div class="q-card-top">' +
              '<span style="font-weight:800;color:var(--accent-ink);">' + esc(item.num) + '</span>' +
              tierBadge(item) +
            '</div>' +
            '<div class="q-card-title">' + esc(item.title) + '</div>' +
            '<div class="q-card-meta">' +
              '<span>' + esc(item.chapter) + '</span>' +
              masteryLabel(lv) +
            '</div>' +
          '</div>'
        );
      }).join('');
    }
    var cardsHtml = buildHomeGridHtml(filtered);

    var planHtml = PLAN.map(function (p, idx) {
      var done = !!state.planDone[idx];
      return (
        '<div class="plan-item ' + (done ? 'done' : '') + '" data-toggle-plan="' + idx + '">' +
          '<span class="plan-check">' + (done ? '✓' : '') + '</span>' +
          '<div>' +
            '<div><span class="plan-day">' + esc(p.day) + ' (' + esc(p.date) + ')</span></div>' +
            '<div class="plan-text">' + esc(p.focus) + '</div>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    el.innerHTML =
      '<div class="hero-banner">' +
        '<div>' +
          '<div class="hero-eyebrow">2027-01-09 闭卷期末冲刺 · 结合二十届四中/五中全会</div>' +
          '<h1 class="hero-title">《习概》14 题精背与 50 题巩固系统</h1>' +
          '<p class="hero-desc">整合老师考纲 14 道思考题、网盘计算机专业老师 12 题重点、二十届四中全会“十五五”规划建议与二十届五中全会全面从严治党《决定》，支持一键挖空背诵、50 题错题闭环与大题计时自评。</p>' +
          '<div class="hero-actions">' +
            '<button type="button" class="hero-btn-white" id="hero-go-q14">头号必背：Q14 习近平党建思想 →</button>' +
            '<button type="button" class="hero-btn-ghost" id="hero-go-quiz">立刻刷 50 道巩固选择题</button>' +
            '<button type="button" class="hero-btn-ghost" id="hero-go-mock">做高危模拟大题</button>' +
          '</div>' +
        '</div>' +
        '<div class="hero-stats">' +
          '<div class="hero-stat-box"><div class="hero-stat-val">' + diffDays + ' 天</div><div class="hero-stat-lbl">距 1 月 9 日期末考</div></div>' +
          '<div class="hero-stat-box"><div class="hero-stat-val">' + m2 + ' / 14</div><div class="hero-stat-lbl">已默写（熟悉 ' + m1 + ' 题）</div></div>' +
          '<div class="hero-stat-box"><div class="hero-stat-val">' + acc + '</div><div class="hero-stat-lbl">刷题正确率（错题 ' + wrongCount + '）</div></div>' +
          '<div class="hero-stat-box"><div class="hero-stat-val">' + fcGood + ' / ' + FLASHCARDS.length + '</div><div class="hero-stat-lbl">易混闪卡已掌握</div></div>' +
        '</div>' +
      '</div>' +

      '<div class="exam-notice-strip">' +
        '<span>📅 考试时间：2027-01-09（14:00-15:30 / 16:30-18:00 两场闭卷）</span>' +
        '<span>📝 题型：论述题 3×20分（60分） + 材料题 1×40分（40分）</span>' +
        '<span>✒️ 科大讯飞线上阅卷：0.5mm黑笔分点作答、不超答题框、带2B铅笔涂一卡通号</span>' +
      '</div>' +

      '<div class="card">' +
        '<div class="section-head">' +
          '<h2 class="section-title">考纲 14 道思考题 + 6 道拓展重点矩阵</h2>' +
          '<span class="section-sub">点击任意题目进入【互动挖空 + 规范范文】精背页</span>' +
        '</div>' +
        '<div class="search-row">' +
          '<div class="pill-bar">' +
            ['ALL', 'S', 'A', 'B', 'EXT'].map(function (t) {
              var lbl = { ALL: '全部 (20)', S: 'S级头号必背 (5)', A: 'A级重点 (3)', B: 'B级常考 (6)', EXT: '拓展防材料题 (6)' }[t];
              return '<button type="button" class="filter-pill ' + (ui.homeTier === t ? 'active' : '') + '" data-home-tier="' + t + '">' + lbl + '</button>';
            }).join('') +
          '</div>' +
          '<input type="search" id="home-search-input" class="search-input" placeholder="搜索题干 / 章节 / 关键词..." value="' + esc(ui.homeSearch) + '" />' +
        '</div>' +
        '<div class="q-grid" id="home-q-grid">' + cardsHtml + '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="section-head">' +
          '<h2 class="section-title">9 天闭卷冲刺打卡计划（12/31 – 01/08）</h2>' +
          '<span class="section-sub">点击条目即可打卡记录进度</span>' +
        '</div>' +
        '<div class="plan-list">' + planHtml + '</div>' +
      '</div>';

    document.getElementById('hero-go-q14').onclick = function () { openQuestion('q14'); };
    document.getElementById('hero-go-quiz').onclick = function () { switchTab('quiz'); };
    document.getElementById('hero-go-mock').onclick = function () { switchTab('mock'); };

    el.querySelectorAll('[data-home-tier]').forEach(function (btn) {
      btn.onclick = function () { ui.homeTier = btn.getAttribute('data-home-tier'); renderHome(); };
    });
    function bindHomeCards() {
      el.querySelectorAll('[data-open-q]').forEach(function (card) {
        card.onclick = function () { openQuestion(card.getAttribute('data-open-q')); };
      });
    }
    bindHomeCards();

    var sInput = document.getElementById('home-search-input');
    if (sInput) {
      sInput.oninput = function (e) {
        ui.homeSearch = e.target.value;
        var grid = document.getElementById('home-q-grid');
        if (!grid) return;
        var list = OUTLINE.filter(function (item) {
          if (ui.homeTier !== 'ALL' && item.tier !== ui.homeTier) return false;
          if (ui.homeSearch.trim()) {
            var kw = ui.homeSearch.trim().toLowerCase();
            var hay = (item.num + ' ' + item.title + ' ' + item.chapter + ' ' + item.tags.join(' ')).toLowerCase();
            if (hay.indexOf(kw) === -1) return false;
          }
          return true;
        });
        grid.innerHTML = buildHomeGridHtml(list);
        bindHomeCards();
      };
    }
    el.querySelectorAll('[data-toggle-plan]').forEach(function (row) {
      row.onclick = function () {
        var idx = row.getAttribute('data-toggle-plan');
        state.planDone[idx] = !state.planDone[idx];
        saveState();
        renderHome();
      };
    });
  }

  // ==========================================================================
  // 2. 提纲精背与互动挖空
  // ==========================================================================
  function renderOutline() {
    var el = document.getElementById('view-outline');
    var idx = OUTLINE.findIndex(function (x) { return x.id === ui.outlineId; });
    if (idx < 0) idx = 0;
    var item = OUTLINE[idx];
    ui.outlineId = item.id;

    if (ui.outlineViewMode === 'overview') {
      var rows = OUTLINE.map(function (it) {
        return (
          '<tr style="cursor:pointer;" data-jump-q="' + it.id + '">' +
            '<td><strong>' + esc(it.num) + '</strong><br/>' + tierBadge(it) + '</td>' +
            '<td><strong>' + esc(it.title) + '</strong><div style="font-size:12px;color:var(--ink-3);margin-top:3px;">' + esc(it.chapter) + '</div></td>' +
            '<td>' + it.skeleton.map(function (s) { return '• ' + esc(s); }).join('<br/>') + '</td>' +
            '<td>' + masteryLabel(state.mastery[it.id] || 0) + '</td>' +
          '</tr>'
        );
      }).join('');

      el.innerHTML =
        '<div class="card">' +
          '<div class="section-head">' +
            '<h2 class="section-title">考前 10 分钟 · 全 20 题一页总骨架速览</h2>' +
            '<button type="button" class="btn btn-primary" id="btn-back-detail">返回逐题挖空精背</button>' +
          '</div>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>题号</th><th>思考题与教材定位</th><th>考场默写逻辑骨架</th><th>进度</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '</div>';

      document.getElementById('btn-back-detail').onclick = function () { ui.outlineViewMode = 'detail'; renderOutline(); };
      el.querySelectorAll('[data-jump-q]').forEach(function (tr) {
        tr.onclick = function () { openQuestion(tr.getAttribute('data-jump-q')); };
      });
      return;
    }

    var coreList = OUTLINE.filter(function (x) { return x.type === 'core'; });
    var extList = OUTLINE.filter(function (x) { return x.type === 'ext'; });

    function sideHtml(list) {
      return list.map(function (it) {
        var lv = state.mastery[it.id] || 0;
        var dotCls = lv === 2 ? 'side-dot s2' : (lv === 1 ? 'side-dot s1' : 'side-dot');
        return (
          '<button type="button" class="side-item ' + (it.id === item.id ? 'active' : '') + '" data-side-q="' + it.id + '">' +
            '<span class="side-num">' + esc(it.num) + '</span>' +
            '<span style="flex:1;">' + esc(it.title.replace(/^如何理解|^如何/, '')) + '</span>' +
            '<span class="' + dotCls + '"></span>' +
          '</button>'
        );
      }).join('');
    }

    var mobilePills = OUTLINE.map(function (it) {
      var lv = state.mastery[it.id] || 0;
      var dotCls = lv === 2 ? 'mq-dot s2' : (lv === 1 ? 'mq-dot s1' : 'mq-dot');
      return (
        '<button type="button" class="mq-pill ' + (it.id === item.id ? 'active' : '') + '" data-mq="' + it.id + '">' +
          '<span>' + esc(it.num) + '</span>' +
          '<span class="' + dotCls + '"></span>' +
        '</button>'
      );
    }).join('');

    var skHtml = item.skeleton.map(function (s, i) {
      return '<span class="sk-node"><span class="sk-step">' + esc(s) + '</span>' + (i < item.skeleton.length - 1 ? '<span class="sk-arrow">→</span>' : '') + '</span>';
    }).join('');

    var pointsHtml = item.points.map(function (pt, i) {
      return (
        '<div class="point-card">' +
          '<div class="point-label">' + (i + 1) + '. ' + esc(pt.label) + '</div>' +
          '<div class="point-text">' + renderCloze(pt.text, ui.outlineCloze) + '</div>' +
        '</div>'
      );
    }).join('');

    var curLv = state.mastery[item.id] || 0;

    el.innerHTML =
      '<div class="mobile-q-strip" id="mobile-q-strip" aria-label="快速切换题目">' + mobilePills + '</div>' +
      '<div class="outline-layout">' +
        '<aside class="outline-sidebar">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;padding:2px 6px 8px;">' +
            '<strong style="font-size:13.5px;">题目目录</strong>' +
            '<button type="button" class="btn btn-sm" id="btn-open-overview">一页骨架表</button>' +
          '</div>' +
          '<div class="side-group-title">考纲核心思考题（14 题）</div>' +
          sideHtml(coreList) +
          '<div class="side-group-title" style="margin-top:8px;">拓展补充考点（6 题）</div>' +
          sideHtml(extList) +
        '</aside>' +
        '<div class="card">' +
          '<div class="outline-toolbar">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<span style="font-weight:800;font-size:15px;color:var(--accent-ink);">' + esc(item.num) + '</span>' +
              tierBadge(item) +
              '<span class="section-sub">' + esc(item.chapter) + '</span>' +
            '</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-sm" id="btn-overview-inline">一页总骨架</button>' +
              '<button type="button" class="btn ' + (ui.outlineCloze ? 'btn-primary' : 'btn-soft') + ' btn-sm" id="btn-toggle-cloze">' +
                (ui.outlineCloze ? '👁 恢复显示全部得分词' : '🙈 一键挖空背诵（Space）') +
              '</button>' +
            '</div>' +
          '</div>' +

          '<h2 class="q-detail-title">' + esc(item.title) + '</h2>' +
          '<div class="q-detail-meta">' +
            item.tags.map(function (t) { return '<span class="chip chip-ext">#' + esc(t) + '</span>'; }).join('') +
            '<span id="cloze-counter" style="margin-left:auto;font-weight:700;color:var(--accent-ink);"></span>' +
          '</div>' +

          '<div class="skeleton-flow" aria-label="答题逻辑骨架">' + skHtml + '</div>' +
          '<div class="point-list">' + pointsHtml + '</div>' +

          '<div class="plenum-box"><strong>📌 </strong>' + renderCloze(item.plenum, ui.outlineCloze) + '</div>' +
          '<div class="pitfall-box">⚠️ 避坑提醒：' + esc(item.pitfall) + '</div>' +

          '<div class="full-answer-box">' +
            '<button type="button" class="full-answer-toggle" id="btn-toggle-full">' +
              '<span>📖 查看 400 字高分完整参考答案（考场扩写范例）</span>' +
              '<span>' + (ui.outlineShowFull ? '收起 ▲' : '展开 ▼') + '</span>' +
            '</button>' +
            (ui.outlineShowFull ? '<div class="full-answer-body">' + esc(item.fullAnswer) + '</div>' : '') +
          '</div>' +

          '<div class="mastery-bar">' +
            '<div class="mastery-btns">' +
              '<button type="button" class="m-btn ' + (curLv === 0 ? 'active-0' : '') + '" data-set-m="0">未背诵</button>' +
              '<button type="button" class="m-btn ' + (curLv === 1 ? 'active-1' : '') + '" data-set-m="1">已熟悉</button>' +
              '<button type="button" class="m-btn ' + (curLv === 2 ? 'active-2' : '') + '" data-set-m="2">✓ 已会默写</button>' +
            '</div>' +
            '<div style="display:flex;gap:8px;">' +
              '<button type="button" class="btn btn-sm" id="btn-prev-q" ' + (idx === 0 ? 'disabled' : '') + '>← 上一题</button>' +
              '<button type="button" class="btn btn-primary btn-sm" id="btn-next-q" ' + (idx === OUTLINE.length - 1 ? 'disabled' : '') + '>下一题 →</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    bindClozeInteractions(el);
    updateClozeCounter(el);

    el.querySelectorAll('[data-side-q]').forEach(function (btn) {
      btn.onclick = function () { openQuestion(btn.getAttribute('data-side-q')); };
    });
    el.querySelectorAll('[data-mq]').forEach(function (btn) {
      btn.onclick = function () { openQuestion(btn.getAttribute('data-mq')); };
    });
    var activeMq = el.querySelector('.mq-pill.active');
    if (activeMq && activeMq.scrollIntoView) {
      activeMq.scrollIntoView({ inline: 'center', block: 'nearest' });
    }
    var bov = document.getElementById('btn-open-overview');
    if (bov) bov.onclick = function () { ui.outlineViewMode = 'overview'; renderOutline(); };
    var bovi = document.getElementById('btn-overview-inline');
    if (bovi) bovi.onclick = function () { ui.outlineViewMode = 'overview'; renderOutline(); };

    document.getElementById('btn-toggle-cloze').onclick = function () {
      ui.outlineCloze = !ui.outlineCloze;
      renderOutline();
      toast(ui.outlineCloze ? '已开启挖空模式，点击黑色色块逐个核对' : '已显示全部关键词');
    };
    document.getElementById('btn-toggle-full').onclick = function () {
      ui.outlineShowFull = !ui.outlineShowFull;
      renderOutline();
    };
    el.querySelectorAll('[data-set-m]').forEach(function (btn) {
      btn.onclick = function () {
        var val = parseInt(btn.getAttribute('data-set-m'), 10);
        state.mastery[item.id] = val;
        saveState();
        renderOutline();
        toast(val === 2 ? '太棒了！已标记为【会默写】' : (val === 1 ? '已标记为【熟悉】' : '已重置为未背诵'));
      };
    });
    document.getElementById('btn-prev-q').onclick = function () {
      if (idx > 0) openQuestion(OUTLINE[idx - 1].id);
    };
    document.getElementById('btn-next-q').onclick = function () {
      if (idx < OUTLINE.length - 1) openQuestion(OUTLINE[idx + 1].id);
    };
  }

  function bindClozeInteractions(container) {
    container.querySelectorAll('.cloze-term').forEach(function (span) {
      function toggle() {
        if (span.classList.contains('hidden')) {
          span.classList.remove('hidden');
          span.classList.add('revealed');
        } else {
          span.classList.remove('revealed');
          span.classList.add('hidden');
        }
        updateClozeCounter(container);
      }
      span.onclick = toggle;
      span.onkeydown = function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      };
    });
  }

  function updateClozeCounter(container) {
    var counter = container.querySelector('#cloze-counter');
    if (!counter) return;
    var all = container.querySelectorAll('.cloze-term');
    var hidden = container.querySelectorAll('.cloze-term.hidden');
    if (hidden.length > 0 || ui.outlineCloze) {
      counter.textContent = '挖空自测中：已揭晓 ' + (all.length - hidden.length) + ' / ' + all.length + ' 词';
    } else {
      counter.textContent = '本页共 ' + all.length + ' 个核心采分词';
    }
  }

  // ==========================================================================
  // 3. 50 道巩固选择题刷题引擎
  // ==========================================================================
  function initQuizSession() {
    var pool = QUIZ.filter(function (q) {
      if (ui.quizScope === 'all') return true;
      if (ui.quizScope === 'single') return q.type === 'single';
      if (ui.quizScope === 'multi') return q.type === 'multi';
      if (ui.quizScope === 'wrong') return state.wrongIds.indexOf(q.id) !== -1;
      return q.module === ui.quizScope;
    }).slice();

    if (ui.quizShuffle) {
      for (var i = pool.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
      }
    }
    ui.quizList = pool;
    ui.quizIdx = 0;
    ui.quizAnswers = {};
    ui.quizChecked = {};
    ui.quizExamSubmitted = false;
    ui.quizStartTs = Date.now();
  }

  function arraysEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    var sa = a.slice().sort().join(',');
    var sb = b.slice().sort().join(',');
    return sa === sb;
  }

  function renderQuiz() {
    var el = document.getElementById('view-quiz');
    if (ui.quizList.length === 0 && ui.quizScope !== 'wrong') {
      initQuizSession();
    }

    var scopes = [
      { id: 'all', lbl: '全部 50 题' },
      { id: 'm1', lbl: '模块一 Q1–Q4' },
      { id: 'm2', lbl: '模块二 Q5–Q8' },
      { id: 'm3', lbl: '模块三 Q9–Q13' },
      { id: 'm4', lbl: '模块四 Q14+全会' },
      { id: 'single', lbl: '单选 35 题' },
      { id: 'multi', lbl: '多选 15 题' },
      { id: 'wrong', lbl: '错题本 (' + state.wrongIds.length + ')' }
    ];

    var headerHtml =
      '<div class="card">' +
        '<div class="quiz-config">' +
          '<div class="pill-bar">' +
            scopes.map(function (s) {
              return '<button type="button" class="filter-pill ' + (ui.quizScope === s.id ? 'active' : '') + '" data-qscope="' + s.id + '">' + esc(s.lbl) + '</button>';
            }).join('') +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' +
            '<button type="button" class="btn btn-sm ' + (ui.quizMode === 'practice' ? 'btn-primary' : '') + '" id="qmode-practice">即时解析</button>' +
            '<button type="button" class="btn btn-sm ' + (ui.quizMode === 'exam' ? 'btn-primary' : '') + '" id="qmode-exam">考场整卷</button>' +
            '<button type="button" class="btn btn-sm ' + (ui.quizShuffle ? 'btn-soft' : '') + '" id="qmode-shuffle">' + (ui.quizShuffle ? '🔀 已乱序' : '顺序出题') + '</button>' +
            '<button type="button" class="btn btn-sm" id="qmode-restart">重新开始</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    if (ui.quizList.length === 0) {
      el.innerHTML = headerHtml +
        '<div class="card" style="text-align:center;padding:42px 20px;">' +
          '<div style="font-size:32px;margin-bottom:8px;">🎉</div>' +
          '<h3 style="margin:0 0 8px;">错题本已清空！</h3>' +
          '<p style="color:var(--ink-3);margin:0 0 16px;">目前没有待攻克的错题，可以切换回“全部 50 题”或开启乱序巩固。</p>' +
          '<button type="button" class="btn btn-primary" id="btn-back-all-quiz">刷全部 50 题</button>' +
        '</div>';
      bindQuizHeaderEvents(el);
      var ba = document.getElementById('btn-back-all-quiz');
      if (ba) ba.onclick = function () { ui.quizScope = 'all'; initQuizSession(); renderQuiz(); };
      return;
    }

    // 考场整卷交卷后的成绩单
    if (ui.quizMode === 'exam' && ui.quizExamSubmitted) {
      var correctTotal = 0;
      var wrongAttempted = 0;
      var unansweredTotal = 0;
      var scoreTotal = 0;
      var maxScore = ui.quizList.length * 2;
      var modStats = { m1: [0, 0], m2: [0, 0], m3: [0, 0], m4: [0, 0] };
      ui.quizList.forEach(function (q) {
        var ua = ui.quizAnswers[q.id] || [];
        var ok = ua.length > 0 && arraysEqual(ua, q.answer);
        if (modStats[q.module]) {
          modStats[q.module][1]++;
          if (ok) modStats[q.module][0]++;
        }
        if (ua.length === 0) unansweredTotal++;
        else if (ok) { correctTotal++; scoreTotal += 2; }
        else wrongAttempted++;
      });
      var attemptedTotal = correctTotal + wrongAttempted;
      var pct = attemptedTotal > 0 ? Math.round((correctTotal / attemptedTotal) * 100) : 0;
      var modNames = { m1: '模块一（Q1–Q4）', m2: '模块二（Q5–Q8）', m3: '模块三（Q9–Q13）', m4: '模块四（Q14+全会）' };
      var diagRows = Object.keys(modStats).filter(function (k) { return modStats[k][1] > 0; }).map(function (k) {
        var c = modStats[k][0], t = modStats[k][1];
        return '<tr><td>' + modNames[k] + '</td><td>' + c + ' / ' + t + '</td><td><strong>' + Math.round((c / t) * 100) + '%</strong></td></tr>';
      }).join('');

      var reviewCards = ui.quizList.map(function (q, i) {
        var ua = ui.quizAnswers[q.id] || [];
        var unans = ua.length === 0;
        var ok = !unans && arraysEqual(ua, q.answer);
        var cls = unans ? '' : (ok ? 'is-ok' : 'is-err');
        var badge = unans ? '⚪ 未作答（未入错题本）' : (ok ? '✅ 正确' : '❌ 错误（已入错题本）');
        return (
          '<div class="explain-box ' + cls + '" style="margin-top:10px;">' +
            '<div><strong>第 ' + (i + 1) + ' 题（' + esc(q.ref) + '）</strong> ' + badge + '</div>' +
            '<div style="margin:6px 0;font-weight:700;">' + esc(q.stem) + '</div>' +
            '<div style="font-size:13px;">你的答案：<strong>' + (ua.length ? ua.join('') : '未作答') + '</strong> ｜ 正确答案：<strong>' + q.answer.join('') + '</strong></div>' +
            '<div style="font-size:13px;margin-top:4px;color:var(--ink-2);">解析：' + esc(q.explanation) + '</div>' +
          '</div>'
        );
      }).join('');

      el.innerHTML = headerHtml +
        '<div class="card">' +
          '<div class="section-head">' +
            '<div>' +
              '<h2 class="section-title">📊 整卷测评成绩报告：' + scoreTotal + ' / ' + maxScore + ' 分</h2>' +
              '<div class="section-sub">已作答 ' + attemptedTotal + ' 题（对 ' + correctTotal + '、错 ' + wrongAttempted + '，已答正确率 ' + pct + '%）；未作答 ' + unansweredTotal + ' 题（不计入错题本）</div>' +
            '</div>' +
            '<div style="display:flex;gap:8px;">' +
              (state.wrongIds.length > 0 ? '<button type="button" class="btn btn-soft btn-sm" id="btn-drill-wrong">重刷错题 (' + state.wrongIds.length + ')</button>' : '') +
              '<button type="button" class="btn btn-primary btn-sm" id="btn-retry-exam">再测一次</button>' +
            '</div>' +
          '</div>' +
          '<div class="table-wrap" style="margin-bottom:14px;"><table class="data-table"><thead><tr><th>知识模块</th><th>答对 / 总题数</th><th>模块得分率</th></tr></thead><tbody>' + diagRows + '</tbody></table></div>' +
          '<h3 style="margin:14px 0 6px;font-size:15px;">逐题复盘与解析</h3>' +
          reviewCards +
        '</div>';

      bindQuizHeaderEvents(el);
      document.getElementById('btn-retry-exam').onclick = function () { initQuizSession(); renderQuiz(); };
      var dw = document.getElementById('btn-drill-wrong');
      if (dw) dw.onclick = function () {
        ui.quizScope = 'wrong'; ui.quizMode = 'practice'; initQuizSession(); renderQuiz();
      };
      return;
    }

    var q = ui.quizList[ui.quizIdx];
    var sel = ui.quizAnswers[q.id] || [];
    var isChecked = ui.quizMode === 'practice' && !!ui.quizChecked[q.id];
    var isRight = isChecked && arraysEqual(sel, q.answer);
    var pctDone = Math.round(((ui.quizIdx + 1) / ui.quizList.length) * 100);

    var optsHtml = q.options.map(function (optText) {
      var key = optText.charAt(0);
      var body = optText.slice(2).trim();
      var cls = 'option-btn';
      if (isChecked) {
        if (q.answer.indexOf(key) !== -1) cls += ' correct';
        else if (sel.indexOf(key) !== -1) cls += ' wrong';
      } else if (sel.indexOf(key) !== -1) {
        cls += ' selected';
      }
      return (
        '<button type="button" class="' + cls + '" data-opt="' + key + '" ' + (isChecked ? 'disabled' : '') + '>' +
          '<span class="opt-key">' + key + '</span>' +
          '<span>' + esc(body) + '</span>' +
        '</button>'
      );
    }).join('');

    var dotsHtml = ui.quizList.map(function (item, i) {
      var cls = 'q-dot';
      if (i === ui.quizIdx) cls += ' cur';
      if (ui.quizMode === 'practice' && ui.quizChecked[item.id]) {
        cls += arraysEqual(ui.quizAnswers[item.id] || [], item.answer) ? ' ok' : ' err';
      } else if ((ui.quizAnswers[item.id] || []).length > 0) {
        cls += ' ans';
      }
      return '<button type="button" class="' + cls + '" data-jump-qi="' + i + '">' + (i + 1) + '</button>';
    }).join('');

    var answeredCount = ui.quizList.filter(function (x) { return (ui.quizAnswers[x.id] || []).length > 0; }).length;

    el.innerHTML = headerHtml +
      '<div class="card">' +
        '<div class="quiz-progress-wrap">' +
          '<span style="font-size:13px;font-weight:800;color:var(--accent-ink);">第 ' + (ui.quizIdx + 1) + ' / ' + ui.quizList.length + ' 题</span>' +
          '<div class="progress-track"><div class="progress-fill" style="width:' + pctDone + '%;"></div></div>' +
          '<span class="chip ' + (q.type === 'multi' ? 'chip-a' : 'chip-b') + '">' + (q.type === 'multi' ? '多项选择' : '单项选择题') + '</span>' +
          '<span class="chip chip-ext">' + esc(q.ref) + '</span>' +
        '</div>' +

        '<div class="quiz-stem">' + esc(q.stem) + '</div>' +
        '<div class="option-list">' + optsHtml + '</div>' +

        (isChecked ? (
          '<div class="explain-box ' + (isRight ? 'is-ok' : 'is-err') + '">' +
            '<div style="font-weight:800;margin-bottom:5px;">' + (isRight ? '✅ 回答正确！' : '❌ 回答错误 ｜ 正确答案：' + q.answer.join('')) + '</div>' +
            '<div>' + esc(q.explanation) + '</div>' +
            (ui.quizScope === 'wrong' && isRight ? '<div style="margin-top:8px;"><button type="button" class="btn btn-ok btn-sm" id="btn-remove-wrong">✓ 已彻底掌握，移出错题本</button></div>' : '') +
          '</div>'
        ) : '') +

        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:18px;">' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" class="btn btn-sm" id="btn-q-prev" ' + (ui.quizIdx === 0 ? 'disabled' : '') + '>← 上一题</button>' +
            (ui.quizMode === 'practice' && q.type === 'multi' && !isChecked
              ? '<button type="button" class="btn btn-primary btn-sm" id="btn-q-submit-multi" ' + (sel.length === 0 ? 'disabled' : '') + '>确认提交多选</button>'
              : '') +
            (ui.quizIdx < ui.quizList.length - 1
              ? '<button type="button" class="btn btn-primary btn-sm" id="btn-q-next">下一题 →</button>'
              : (ui.quizMode === 'exam' ? '<button type="button" class="btn btn-primary btn-sm" id="btn-q-finish-exam">交卷查看诊断报告 (' + answeredCount + '/' + ui.quizList.length + ')</button>' : '')) +
          '</div>' +
          (ui.quizMode === 'exam' && ui.quizIdx < ui.quizList.length - 1
            ? '<button type="button" class="btn btn-soft btn-sm" id="btn-q-finish-exam">提前交卷 (' + answeredCount + '/' + ui.quizList.length + ')</button>'
            : '') +
        '</div>' +

        '<div class="q-nav-dots">' + dotsHtml + '</div>' +
      '</div>';

    bindQuizHeaderEvents(el);

    el.querySelectorAll('[data-opt]').forEach(function (btn) {
      btn.onclick = function () {
        var key = btn.getAttribute('data-opt');
        if (q.type === 'single') {
          ui.quizAnswers[q.id] = [key];
          if (ui.quizMode === 'practice') {
            gradeSingleOrMulti(q);
          }
        } else {
          var cur = (ui.quizAnswers[q.id] || []).slice();
          var pos = cur.indexOf(key);
          if (pos === -1) cur.push(key); else cur.splice(pos, 1);
          ui.quizAnswers[q.id] = cur;
        }
        renderQuiz();
      };
    });

    var sm = document.getElementById('btn-q-submit-multi');
    if (sm) sm.onclick = function () { gradeSingleOrMulti(q); renderQuiz(); };

    var rw = document.getElementById('btn-remove-wrong');
    if (rw) rw.onclick = function () {
      state.wrongIds = state.wrongIds.filter(function (id) { return id !== q.id; });
      saveState();
      toast('已从错题本移除第 ' + q.id + ' 题');
      initQuizSession();
      renderQuiz();
    };

    var bp = document.getElementById('btn-q-prev');
    if (bp) bp.onclick = function () { if (ui.quizIdx > 0) { ui.quizIdx--; renderQuiz(); } };
    var bn = document.getElementById('btn-q-next');
    if (bn) bn.onclick = function () { if (ui.quizIdx < ui.quizList.length - 1) { ui.quizIdx++; renderQuiz(); } };

    var bf = document.getElementById('btn-q-finish-exam');
    if (bf) bf.onclick = function () {
      ui.quizList.forEach(function (item) {
        var ua = ui.quizAnswers[item.id] || [];
        if (ua.length === 0) return; // 未作答不污染错题本与统计
        var ok = arraysEqual(ua, item.answer);
        state.quizStats.answered++;
        if (ok) {
          state.quizStats.correct++;
        } else if (state.wrongIds.indexOf(item.id) === -1) {
          state.wrongIds.push(item.id);
        }
      });
      saveState();
      ui.quizExamSubmitted = true;
      renderQuiz();
    };

    el.querySelectorAll('[data-jump-qi]').forEach(function (dot) {
      dot.onclick = function () {
        ui.quizIdx = parseInt(dot.getAttribute('data-jump-qi'), 10);
        renderQuiz();
      };
    });
  }

  function gradeSingleOrMulti(q) {
    if (ui.quizChecked[q.id]) return;
    ui.quizChecked[q.id] = true;
    var ok = arraysEqual(ui.quizAnswers[q.id] || [], q.answer);
    state.quizStats.answered++;
    if (ok) {
      state.quizStats.correct++;
    } else if (state.wrongIds.indexOf(q.id) === -1) {
      state.wrongIds.push(q.id);
    }
    saveState();
  }

  function bindQuizHeaderEvents(el) {
    el.querySelectorAll('[data-qscope]').forEach(function (btn) {
      btn.onclick = function () {
        ui.quizScope = btn.getAttribute('data-qscope');
        initQuizSession();
        renderQuiz();
      };
    });
    document.getElementById('qmode-practice').onclick = function () {
      ui.quizMode = 'practice'; initQuizSession(); renderQuiz();
    };
    document.getElementById('qmode-exam').onclick = function () {
      ui.quizMode = 'exam'; initQuizSession(); renderQuiz();
    };
    document.getElementById('qmode-shuffle').onclick = function () {
      ui.quizShuffle = !ui.quizShuffle; initQuizSession(); renderQuiz();
    };
    document.getElementById('qmode-restart').onclick = function () {
      initQuizSession(); renderQuiz(); toast('已重置本轮刷题');
    };
  }

  // ==========================================================================
  // 4. 闪卡速记队列
  // ==========================================================================
  function initFlashcardQueue() {
    var list = FLASHCARDS.filter(function (c) {
      if (ui.fcCat === 'all') return true;
      if (ui.fcCat === 'todo') return state.fcStatus[c.id] !== 'good';
      return c.cat === ui.fcCat;
    }).slice();
    ui.fcQueue = list;
    ui.fcFlipped = false;
  }

  function renderFlashcards() {
    var el = document.getElementById('view-flashcards');
    if (ui.fcQueue.length === 0 && ui.fcCat !== 'todo') {
      initFlashcardQueue();
    }

    var cats = [
      { id: 'all', lbl: '全部闪卡 (' + FLASHCARDS.length + ')' },
      { id: 'todo', lbl: '未掌握优先' },
      { id: 'terms', lbl: '高频易混定性词 (20)' },
      { id: 'plenum', lbl: '二十届四中/五中全会 (7)' },
      { id: 'ext', lbl: '拓展重点 (3)' }
    ];

    var topHtml =
      '<div class="card" style="margin-bottom:16px;">' +
        '<div class="section-head" style="margin-bottom:0;">' +
          '<div class="pill-bar">' +
            cats.map(function (c) {
              return '<button type="button" class="filter-pill ' + (ui.fcCat === c.id ? 'active' : '') + '" data-fccat="' + c.id + '">' + esc(c.lbl) + '</button>';
            }).join('') +
          '</div>' +
          '<button type="button" class="btn btn-sm" id="fc-shuffle">🔀 打乱本轮</button>' +
        '</div>' +
      '</div>';

    if (ui.fcQueue.length === 0) {
      el.innerHTML = topHtml +
        '<div class="card flashcard-stage" style="text-align:center;padding:44px 24px;">' +
          '<div style="font-size:36px;margin-bottom:10px;">🏆</div>' +
          '<h3 style="margin:0 0 8px;">本轮闪卡全部攻克！</h3>' +
          '<p style="color:var(--ink-3);margin:0 0 18px;">高频定性词和全会关键词记忆状态极佳，可以再来一轮或去做模拟大题。</p>' +
          '<button type="button" class="btn btn-primary" id="fc-restart">重新复习全部闪卡</button>' +
        '</div>';
      bindFcTopEvents(el);
      document.getElementById('fc-restart').onclick = function () { ui.fcCat = 'all'; initFlashcardQueue(); renderFlashcards(); };
      return;
    }

    var card = ui.fcQueue[0];
    var masteredTotal = FLASHCARDS.filter(function (c) { return state.fcStatus[c.id] === 'good'; }).length;

    el.innerHTML = topHtml +
      '<div class="flashcard-stage">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-size:13px;color:var(--ink-3);">' +
          '<span>本轮剩余 <strong style="color:var(--accent-ink);">' + ui.fcQueue.length + '</strong> 张</span>' +
          '<span>总掌握度：<strong>' + masteredTotal + ' / ' + FLASHCARDS.length + '</strong></span>' +
        '</div>' +

        '<div class="flashcard" id="fc-card" tabindex="0" role="button" aria-label="点击翻转闪卡">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;">' +
            '<span class="chip chip-s">' + esc(card.tag) + '</span>' +
            '<span style="font-size:12px;color:var(--ink-3);">' + (ui.fcFlipped ? '已翻开答案' : '先在脑中回忆，再点击 / 按 Space 翻面') + '</span>' +
          '</div>' +
          '<div class="flashcard-front">' + esc(card.front) + '</div>' +
          (ui.fcFlipped
            ? '<div class="flashcard-back">' + esc(card.back) + '</div>'
            : '<div style="text-align:center;padding:24px 0 8px;color:var(--ink-3);font-size:13.5px;font-weight:700;">👇 点击卡片任意位置揭晓标准答案</div>') +
        '</div>' +

        (ui.fcFlipped ? (
          '<div class="fc-actions">' +
            '<button type="button" class="fc-rate-btn again" data-fc-rate="again"><span>✕ 重来</span><span class="fc-rate-sub">稍后重现</span></button>' +
            '<button type="button" class="fc-rate-btn hard" data-fc-rate="hard"><span>△ 模糊</span><span class="fc-rate-sub">末尾再练</span></button>' +
            '<button type="button" class="fc-rate-btn good" data-fc-rate="good"><span>✓ 掌握</span><span class="fc-rate-sub">移出本轮</span></button>' +
          '</div>'
        ) : '') +
      '</div>';

    bindFcTopEvents(el);
    document.getElementById('fc-card').onclick = function () {
      ui.fcFlipped = !ui.fcFlipped;
      renderFlashcards();
    };
    el.querySelectorAll('[data-fc-rate]').forEach(function (btn) {
      btn.onclick = function () {
        var r = btn.getAttribute('data-fc-rate');
        state.fcStatus[card.id] = r;
        saveState();
        ui.fcQueue.shift();
        if (r === 'again') {
          var insertAt = Math.min(2, ui.fcQueue.length);
          ui.fcQueue.splice(insertAt, 0, card);
        } else if (r === 'hard') {
          ui.fcQueue.push(card);
        }
        ui.fcFlipped = false;
        renderFlashcards();
      };
    });
  }

  function bindFcTopEvents(el) {
    el.querySelectorAll('[data-fccat]').forEach(function (btn) {
      btn.onclick = function () {
        ui.fcCat = btn.getAttribute('data-fccat');
        initFlashcardQueue();
        renderFlashcards();
      };
    });
    document.getElementById('fc-shuffle').onclick = function () {
      for (var i = ui.fcQueue.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var t = ui.fcQueue[i]; ui.fcQueue[i] = ui.fcQueue[j]; ui.fcQueue[j] = t;
      }
      ui.fcFlipped = false;
      renderFlashcards();
      toast('已打乱当前闪卡顺序');
    };
  }

  // ==========================================================================
  // 5. 全会纲领 + 易混词总表 + 考场模板
  // ==========================================================================
  function renderPlenum() {
    var el = document.getElementById('view-plenum');
    var p4 = PLENUM.fourth;
    var p5 = PLENUM.fifth;
    var cFlag = ui.plenumCloze;

    var filteredConf = CONFUSING.filter(function (row) {
      if (!ui.confuseSearch.trim()) return true;
      var kw = ui.confuseSearch.trim().toLowerCase();
      return (row.group + ' ' + row.items).toLowerCase().indexOf(kw) !== -1;
    });

    el.innerHTML =
      '<div class="card">' +
        '<div class="section-head" style="margin-bottom:0;">' +
          '<div>' +
            '<h2 class="section-title">党的二十届四中、五中全会核心纲领 & 高频易混词</h2>' +
            '<div class="section-sub">老师特别提醒：请结合教材以及党的二十届四中全会精神、五中全会精神进行复习</div>' +
          '</div>' +
          '<button type="button" class="btn ' + (cFlag ? 'btn-primary' : 'btn-soft') + ' btn-sm" id="btn-plenum-cloze">' +
            (cFlag ? '👁 显示全部关键词' : '🙈 全页一键挖空自测') +
          '</button>' +
        '</div>' +
      '</div>' +

      '<div class="plenum-grid" style="margin-top:16px;">' +
        '<div class="card">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">' +
            '<span class="chip chip-s">' + esc(p4.code) + '</span>' +
            '<span style="font-size:12px;color:var(--ink-3);">十五五规划建议</span>' +
          '</div>' +
          '<h3 style="margin:0 0 6px;font-size:16.5px;">' + esc(p4.title) + '</h3>' +
          '<div style="font-size:13px;color:var(--ink-3);margin-bottom:10px;">文件：' + esc(p4.doc) + '</div>' +
          '<div class="point-card" style="margin-bottom:10px;"><div class="point-label">核心定位</div><div class="point-text" style="font-size:14px;">' + renderCloze(p4.position, cFlag) + '</div></div>' +
          '<div style="font-weight:800;font-size:13.5px;margin:10px 0 4px;">必须遵循的“六个坚持”原则：</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:6px;">' + p4.principles.map(function (x) { return '<span style="font-size:13.5px;">• ' + renderCloze(x, cFlag) + '</span>'; }).join('') + '</div>' +
          '<div style="font-weight:800;font-size:13.5px;margin:12px 0 4px;">“十五五”七大主要目标：</div>' +
          '<ul class="plenum-list">' + p4.goals.map(function (g) { return '<li>' + renderCloze(g, cFlag) + '</li>'; }).join('') + '</ul>' +
          '<details style="margin-top:10px;"><summary style="cursor:pointer;font-weight:700;font-size:13.5px;color:var(--accent-ink);">展开查看 12 项战略任务精要</summary>' +
            '<ul class="plenum-list">' + p4.tasks.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
          '</details>' +
        '</div>' +

        '<div class="card">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">' +
            '<span class="chip chip-s">' + esc(p5.code) + '</span>' +
            '<span style="font-size:12px;color:var(--ink-3);">Q14 头号对接</span>' +
          '</div>' +
          '<h3 style="margin:0 0 6px;font-size:16.5px;">' + esc(p5.title) + '</h3>' +
          '<div style="font-size:13px;color:var(--ink-3);margin-bottom:10px;">文件：' + esc(p5.doc) + '</div>' +
          '<div class="point-card" style="margin-bottom:10px;"><div class="point-label">权威定性（公报原话）</div><div class="point-text" style="font-size:14px;">' + renderCloze(p5.position, cFlag) + '</div></div>' +
          '<div style="font-weight:800;font-size:13.5px;margin:10px 0 4px;">全面从严治党遵循的“7 条原则”：</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:6px;">' + p5.principles.map(function (x) { return '<span style="font-size:13.5px;">• ' + renderCloze(x, cFlag) + '</span>'; }).join('') + '</div>' +
          '<div style="font-weight:800;font-size:13.5px;margin:12px 0 4px;">8 项系统战略部署：</div>' +
          '<ul class="plenum-list">' + p5.deployments.map(function (d) { return '<li>' + renderCloze(d, cFlag) + '</li>'; }).join('') + '</ul>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-top:16px;">' +
        '<div class="section-head">' +
          '<h2 class="section-title">高频易混“定性词”速辨总表（防闭卷张冠李戴）</h2>' +
          '<input type="search" id="confuse-search" class="search-input" style="max-width:260px;" placeholder="筛选关键词..." value="' + esc(ui.confuseSearch) + '" />' +
        '</div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th style="width:240px;">易混概念组</th><th>精准对应表述（开启挖空后可点击遮罩自测）</th></tr></thead><tbody id="confuse-tbody">' +
          filteredConf.map(function (r) {
            return '<tr><td><strong>' + esc(r.group) + '</strong></td><td style="line-height:1.9;">' + renderCloze(r.items, cFlag) + '</td></tr>';
          }).join('') +
        '</tbody></table></div>' +
      '</div>' +

      '<div class="card">' +
        '<h2 class="section-title" style="margin-bottom:10px;">闭卷双题型万能高分模板</h2>' +
        '<div class="plenum-grid">' +
          '<div class="point-card"><div class="point-label">一、论述题（3 题 × 20 分 = 60 分｜约 15 分钟/题）</div><div class="point-text" style="font-size:14px;">1. <strong>开篇定性</strong>（2 句）：亮明教材总判断 + 习总书记原话。<br/>2. <strong>分层主干</strong>（3–4 点）：严格标“第一，【层次词】+ 教材原话”，再简明阐释。<br/>3. <strong>全会收尾</strong>（2 句）：挂钩二十届四中（十五五）或五中（习近平党建思想）最新表述升华。</div></div>' +
          '<div class="point-card"><div class="point-label">二、材料题（1 题 × 40 分｜约 35 分钟）</div><div class="point-text" style="font-size:14px;">1. <strong>拆问定位</strong>：按（1）（2）分问作答，锁定涉及的 1–3 道思考题章节。<br/>2. <strong>理论+材料双对接</strong>：先写教材核心要点，紧接“正如材料中……这充分体现了……”逐项呼应材料数据/举措。<br/>3. <strong>实践与全会落脚</strong>：结合四中/五中全会最新部署或大学生使命收尾。</div></div>' +
        '</div>' +
      '</div>';

    bindClozeInteractions(el);
    document.getElementById('btn-plenum-cloze').onclick = function () {
      ui.plenumCloze = !ui.plenumCloze;
      renderPlenum();
    };
    var cs = document.getElementById('confuse-search');
    if (cs) {
      cs.oninput = function (e) {
        ui.confuseSearch = e.target.value;
        var tbody = document.getElementById('confuse-tbody');
        if (!tbody) return;
        var rows = CONFUSING.filter(function (row) {
          if (!ui.confuseSearch.trim()) return true;
          var kw = ui.confuseSearch.trim().toLowerCase();
          return (row.group + ' ' + row.items).toLowerCase().indexOf(kw) !== -1;
        });
        tbody.innerHTML = rows.length
          ? rows.map(function (r) {
              return '<tr><td><strong>' + esc(r.group) + '</strong></td><td style="line-height:1.9;">' + renderCloze(r.items, ui.plenumCloze) + '</td></tr>';
            }).join('')
          : '<tr><td colspan="2" style="color:var(--ink-3);text-align:center;padding:16px;">未匹配到易混概念</td></tr>';
        bindClozeInteractions(tbody);
      };
    }
  }

  // ==========================================================================
  // 6. 模拟大题限时作答与采分点自评
  // ==========================================================================
  function stopMockTimer() {
    if (ui.mockTimerId) { clearInterval(ui.mockTimerId); ui.mockTimerId = null; }
    ui.mockRunning = false;
  }

  function formatSec(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function renderMock() {
    var el = document.getElementById('view-mock');
    var mock = MOCKS.find(function (m) { return m.id === ui.mockId; }) || MOCKS[0];
    var draft = state.mockDrafts[mock.id] || '';
    var checks = state.mockChecks[mock.id] || {};
    var maxScore = mock.checklist.reduce(function (a, b) { return a + b.score; }, 0);
    var myScore = mock.checklist.reduce(function (a, b, idx) { return a + (checks[idx] ? b.score : 0); }, 0);

    el.innerHTML =
      '<div class="card">' +
        '<div class="section-head" style="margin-bottom:10px;">' +
          '<h2 class="section-title">高仿真主观大题模拟与采分点自评</h2>' +
          '<span class="section-sub">先限时列提纲/作答，再展开评分细则逐项核分</span>' +
        '</div>' +
        '<div class="pill-bar">' +
          MOCKS.map(function (m, i) {
            var lbl = ['模拟卷 A（五中党建 40分）', '模拟卷 B（十五五科技经济 40分）', '模拟卷 C（论述三连 60分）'][i] || m.title;
            return '<button type="button" class="filter-pill ' + (m.id === mock.id ? 'active' : '') + '" data-pick-mock="' + m.id + '">' + esc(lbl) + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="mock-timer-bar">' +
          '<div>' +
            '<div style="font-weight:800;font-size:15.5px;">' + esc(mock.title) + '</div>' +
            '<div style="font-size:12.5px;color:var(--ink-3);margin-top:2px;">' + esc(mock.type) + ' ｜ 关联思考题：' + mock.linked.join(' + ') + '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<span class="timer-display" id="mock-timer-val">' + formatSec(ui.mockRemainSec) + '</span>' +
            '<button type="button" class="btn btn-primary btn-sm" id="mock-t-toggle">' + (ui.mockRunning ? '⏸ 暂停' : '▶ 开始计时') + '</button>' +
            '<button type="button" class="btn btn-sm" id="mock-t-reset">重置</button>' +
          '</div>' +
        '</div>' +

        '<div class="mock-material">' + esc(mock.material) + '</div>' +
        '<div style="margin-bottom:14px;">' +
          mock.questions.map(function (qs) {
            return '<div style="font-weight:800;font-size:15px;margin-bottom:8px;color:var(--ink-1);">' + esc(qs) + '</div>';
          }).join('') +
        '</div>' +

        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:13px;color:var(--ink-3);">' +
          '<span>作答草稿区（自动本地保存，建议先写“总判断 + 第一/第二/第三骨架词”）</span>' +
          '<span id="mock-char-count">已写 ' + draft.length + ' 字</span>' +
        '</div>' +
        '<textarea class="mock-textarea" id="mock-draft" placeholder="在此输入你的分点提纲或完整作答...">' + esc(draft) + '</textarea>' +

        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:16px;">' +
          '<button type="button" class="btn ' + (ui.mockShowRubric ? 'btn-soft' : 'btn-primary') + '" id="mock-toggle-rubric">' +
            (ui.mockShowRubric ? '收起采分点评分细则 ▲' : '📝 展开采分点清单进行自评打分 ▼') +
          '</button>' +
          '<span style="font-size:15px;font-weight:800;color:var(--accent-ink);">自评得分：' + myScore + ' / ' + maxScore + ' 分</span>' +
        '</div>' +

        (ui.mockShowRubric ? (
          '<div style="margin-top:14px;">' +
            mock.checklist.map(function (ck, idx) {
              var on = !!checks[idx];
              return (
                '<div class="checklist-item ' + (on ? 'checked' : '') + '" data-ck="' + idx + '">' +
                  '<span class="plan-check">' + (on ? '✓' : '') + '</span>' +
                  '<span class="score-pill">' + ck.score + ' 分</span>' +
                  '<span style="font-size:13.8px;line-height:1.6;">' + esc(ck.text) + '</span>' +
                '</div>'
              );
            }).join('') +
          '</div>'
        ) : '') +
      '</div>';

    el.querySelectorAll('[data-pick-mock]').forEach(function (btn) {
      btn.onclick = function () {
        stopMockTimer();
        ui.mockId = btn.getAttribute('data-pick-mock');
        var nextM = MOCKS.find(function (m) { return m.id === ui.mockId; }) || MOCKS[0];
        ui.mockRemainSec = nextM.minutes * 60;
        ui.mockShowRubric = false;
        renderMock();
      };
    });

    document.getElementById('mock-t-toggle').onclick = function () {
      if (ui.mockRunning) {
        stopMockTimer();
        renderMock();
      } else {
        ui.mockRunning = true;
        ui.mockTimerId = setInterval(function () {
          if (ui.mockRemainSec > 0) {
            ui.mockRemainSec--;
            var tv = document.getElementById('mock-timer-val');
            if (tv) tv.textContent = formatSec(ui.mockRemainSec);
          } else {
            stopMockTimer();
            toast('⏰ 模拟考试时间到！请展开评分细则自评');
            renderMock();
          }
        }, 1000);
        renderMock();
      }
    };

    document.getElementById('mock-t-reset').onclick = function () {
      stopMockTimer();
      ui.mockRemainSec = mock.minutes * 60;
      renderMock();
    };

    var ta = document.getElementById('mock-draft');
    ta.oninput = function (e) {
      state.mockDrafts[mock.id] = e.target.value;
      saveState();
      var cc = document.getElementById('mock-char-count');
      if (cc) cc.textContent = '已写 ' + e.target.value.length + ' 字';
    };

    document.getElementById('mock-toggle-rubric').onclick = function () {
      ui.mockShowRubric = !ui.mockShowRubric;
      renderMock();
    };

    el.querySelectorAll('[data-ck]').forEach(function (row) {
      row.onclick = function () {
        var idx = row.getAttribute('data-ck');
        if (!state.mockChecks[mock.id]) state.mockChecks[mock.id] = {};
        state.mockChecks[mock.id][idx] = !state.mockChecks[mock.id][idx];
        saveState();
        renderMock();
      };
    });
  }

  // ==========================================================================
  // 7. 备份与设置弹窗
  // ==========================================================================
  function openBackupModal() {
    var root = document.getElementById('modal-root');
    root.innerHTML =
      '<div class="modal-backdrop" id="modal-bg">' +
        '<div class="modal-card">' +
          '<div class="section-head" style="margin-bottom:12px;">' +
            '<h3 class="section-title">学习进度备份与设置</h3>' +
            '<button type="button" class="icon-btn" id="modal-close">×</button>' +
          '</div>' +
          '<p style="font-size:13.5px;color:var(--ink-2);margin:0 0 16px;">你的 14 题背诵状态、9 天打卡、50 题错题本、闪卡掌握度与模拟大题草稿均自动保存在本机浏览器中。如需在电脑与手机间迁移，可导出/导入 JSON 备份。</p>' +
          '<div style="display:flex;flex-direction:column;gap:10px;">' +
            '<button type="button" class="btn btn-primary" id="btn-export-json">📤 导出学习进度备份 (.json)</button>' +
            '<label class="btn" style="cursor:pointer;">📥 导入进度备份 (.json)<input type="file" id="input-import-json" accept="application/json" style="display:none;" /></label>' +
            '<button type="button" class="btn" style="color:var(--err);border-color:var(--err-bd);" id="btn-reset-all">🗑 清空全部学习进度（重置）</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    function close() { root.innerHTML = ''; }
    document.getElementById('modal-close').onclick = close;
    document.getElementById('modal-bg').onclick = function (e) { if (e.target.id === 'modal-bg') close(); };

    document.getElementById('btn-export-json').onclick = function () {
      var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'xigai-atlas-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click();
      toast('已导出学习进度备份');
    };

    document.getElementById('input-import-json').onchange = function (e) {
      var file = e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var obj = JSON.parse(reader.result);
          state = Object.assign(defaultState(), obj);
          saveState();
          applyThemeAndFont();
          close();
          renderCurrentTab();
          toast('学习进度已成功恢复');
        } catch (err) {
          toast('导入失败：JSON 文件格式无效');
        }
      };
      reader.readAsText(file);
    };

    document.getElementById('btn-reset-all').onclick = function () {
      if (!confirm('确定要清空所有背诵状态、错题本和模拟草稿吗？此操作不可撤销。')) return;
      state = defaultState();
      saveState();
      applyThemeAndFont();
      initQuizSession();
      initFlashcardQueue();
      close();
      renderCurrentTab();
      toast('已重置全部学习数据');
    };
  }

  // ==========================================================================
  // 8. 全局事件与键盘快捷键
  // ==========================================================================
  function initApp() {
    applyThemeAndFont();
    updateTopBadges();
    initQuizSession();
    initFlashcardQueue();

    document.getElementById('brand-home').onclick = function () { switchTab('home'); };
    document.querySelectorAll('[data-tab]').forEach(function (btn) {
      btn.onclick = function () { switchTab(btn.getAttribute('data-tab')); };
    });

    document.getElementById('btn-theme').onclick = function () {
      var i = THEMES.indexOf(state.theme);
      state.theme = THEMES[(i + 1) % THEMES.length];
      applyThemeAndFont();
      saveState();
      toast('已切换主题：' + { paper: '宣纸白', sepia: '护眼米黄', ink: '深夜墨黑' }[state.theme]);
    };

    document.getElementById('btn-fontsize').onclick = function () {
      state.fontsize = state.fontsize === 'large' ? 'normal' : 'large';
      applyThemeAndFont();
      saveState();
      toast(state.fontsize === 'large' ? '已切换为偏大字号' : '已恢复标准字号');
    };

    document.getElementById('btn-backup').onclick = openBackupModal;

    // 键盘快捷键（输入法/输入框聚焦时自动忽略）
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (ui.tab === 'outline' && ui.outlineViewMode === 'detail') {
        if (e.code === 'Space') {
          e.preventDefault();
          ui.outlineCloze = !ui.outlineCloze;
          renderOutline();
        } else if (e.key === 'ArrowLeft') {
          var i1 = OUTLINE.findIndex(function (x) { return x.id === ui.outlineId; });
          if (i1 > 0) openQuestion(OUTLINE[i1 - 1].id);
        } else if (e.key === 'ArrowRight') {
          var i2 = OUTLINE.findIndex(function (x) { return x.id === ui.outlineId; });
          if (i2 < OUTLINE.length - 1) openQuestion(OUTLINE[i2 + 1].id);
        }
      } else if (ui.tab === 'flashcards' && ui.fcQueue.length > 0) {
        if (e.code === 'Space') {
          e.preventDefault();
          ui.fcFlipped = !ui.fcFlipped;
          renderFlashcards();
        } else if (ui.fcFlipped && (e.key === '1' || e.key === '2' || e.key === '3')) {
          var map = { '1': 'again', '2': 'hard', '3': 'good' };
          var btn = document.querySelector('[data-fc-rate="' + map[e.key] + '"]');
          if (btn) btn.click();
        }
      } else if (ui.tab === 'quiz' && ui.quizList.length > 0 && !ui.quizExamSubmitted) {
        if (e.key === 'ArrowLeft' && ui.quizIdx > 0) { ui.quizIdx--; renderQuiz(); }
        else if (e.key === 'ArrowRight' && ui.quizIdx < ui.quizList.length - 1) { ui.quizIdx++; renderQuiz(); }
        else if (/^[1-4a-dA-D]$/.test(e.key)) {
          var kMap = { '1': 'A', '2': 'B', '3': 'C', '4': 'D' };
          var optKey = kMap[e.key] || e.key.toUpperCase();
          var ob = document.querySelector('[data-opt="' + optKey + '"]:not(:disabled)');
          if (ob) ob.click();
        } else if (e.key === 'Enter') {
          var smBtn = document.getElementById('btn-q-submit-multi');
          var nxBtn = document.getElementById('btn-q-next');
          if (smBtn && !smBtn.disabled) smBtn.click();
          else if (nxBtn) nxBtn.click();
        }
      }
    });

    // 注册 PWA Service Worker（仅在 http/https 下生效，file:// 不报错）
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }

    renderHome();
  }

  document.addEventListener('DOMContentLoaded', initApp);
})();
