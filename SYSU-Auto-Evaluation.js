// ==UserScript==
// @name               中大自动评教
// @name:en            SYSU Auto Evaluation
// @name:zh            中大自动评教
// @namespace          https://github.com/luozhj53/sysu-auto-evaluation
// @version            1.3.1
// @description        中山大学评教系统学生自动评教脚本（支持预设好评轮换、多教师独立生成与可选大模型生成独特简短评语）
// @description:en     Automatic Script for Student Evaluation from Academic Affairs System of Sun Yat-sen University (Supports preset praise rotation, multi-teacher handling, and optional LLM comments)
// @description:zh     中山大学评教系统学生自动评教脚本（支持预设好评轮换、多教师独立生成与可选大模型生成独特简短评语）
// @description:zh-cn  中山大学评教系统学生自动评教脚本（支持预设好评轮换、多教师独立生成与可选大模型生成独特简短评语）
// @author             luozhj53 (Based on the work of KumaTea)
// @match              https://pjxt.sysu.edu.cn/*
// @require            https://unpkg.com/sweetalert@2.1.2/dist/sweetalert.min.js
// @grant              GM_setValue
// @grant              GM_getValue
// @grant              GM_xmlhttpRequest
// @grant              unsafeWindow
// @connect            *
// @run-at             document-end
// @license            MIT
// ==/UserScript==

/* jshint esversion: 8 */

/**
 * 致谢 (Acknowledgments):
 * 本脚本的自动化流程控制、延迟防封设计以及 SweetAlert 弹窗通知的基础架构启发自 KumaTea 的原版脚本。
 * 原脚本链接: https://greasyfork.org/zh-CN/scripts/417056 (GitHub: https://github.com/KumaTea)
 * 感谢原作者对中大学生自动评教做出的早期开创性贡献！
 */

(() => {
  'use strict';

  /* ========================================================================
   * 1. 静态配置、服务商目录与提示词素材
   * ======================================================================== */

  const CONFIG = {
    delay: 1500,          // 操作间延迟 (ms)
    pageLoadDelay: 3000,  // 页面加载等待 (ms)
    sliderValue: 100,     // 滑动条分值 (0-100)
    checkInterval: 1000,  // 状态轮询间隔 (ms)
    actionCooldown: 3000, // 动作冷却，防 SPA 重复点击 (ms)
    timeoutLimit: 30000,  // 无响应超时阈值 (30s)
    courseCacheTtl: 60000,// 列表行课程缓存有效期 (60s)
    llmBaseTimeout: 25000,// 大模型基础超时 (25s)
  };

  const KEYS = {
    state: 'auto_eval_state',
    completed: 'auto_eval_completed_count',
    lastAction: 'auto_eval_last_action_time',
    statusDetail: 'auto_eval_status_detail',
    commentCfg: 'auto_eval_comment_config',
    recentComments: 'auto_eval_recent_comments',
    recentTeachers: 'auto_eval_recent_teachers',
    presetBag: 'auto_eval_preset_bag',
    currentCourse: 'auto_eval_current_course',
  };

  const DEFAULT_PRESET_PRAISES = [
    '老师授课认真负责，教学重难点突出，讲解清晰流畅，收获很大，感谢老师的悉心指导！',
    '课堂氛围轻松活跃，老师备课充分、条理分明，能耐心解答同学疑问，非常棒的课程体验。',
    '老师治学严谨，对课程内容把握深入透彻，启发式教学让人印象深刻，受益匪浅。',
    '课程结构安排合理，老师讲解生动细致，注重理论与实际结合，能够充分调动课堂积极性。',
    '老师和蔼可亲、敬业认真，每次课都准备得很用心，课后答疑也很及时，感谢老师一学期的辛勤付出！',
    '教学思路非常清晰，重点难点讲得通俗易懂，作业与课程内容衔接紧密，对我的学习帮助很大。',
    '老师专业素养高，讲课节奏把握得恰到好处，既有知识深度又富有趣味性，是一门很值得推荐的好课。',
    '老师非常有耐心，善于引导同学们独立思考，课堂互动良好，这学期学到了很多实用的知识。',
    '备课认真细致，课件详实有条理，老师讲授耐心透彻，让我对这门学科产生了更浓厚的兴趣。',
    '老师教学态度端正、热情投入，对学生要求严格又充满关怀，真心感谢老师的教导与帮助！',
  ];

  // 各家当前高性价比主力模型预设与接口协议
  const LLM_PROVIDERS = {
    deepseek:    { name: 'DeepSeek',                        baseUrl: 'https://api.deepseek.com/v1',                             model: 'deepseek-flash',                  apiFormat: 'openai' },
    anthropic:   { name: 'Anthropic (Claude)',              baseUrl: 'https://api.anthropic.com/v1',                            model: 'claude-sonnet-5-5',               apiFormat: 'anthropic' },
    gemini:      { name: 'Google Gemini (兼容接口)',         baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-4-hydrogen',               apiFormat: 'openai' },
    openai:      { name: 'OpenAI',                          baseUrl: 'https://api.openai.com/v1',                               model: 'gpt-6-luna',                      apiFormat: 'openai' },
    xiaomimimo:  { name: '小米 MiMo (Xiaomi MiMo)',          baseUrl: 'https://api.xiaomimimo.com/v1',                           model: 'mimo-v2.6-flash',                 apiFormat: 'openai' },
    qwen:        { name: '阿里云百炼 (通义千问)',            baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',       model: 'qwen3.8-flash',                   apiFormat: 'openai' },
    zhipu:       { name: '智谱清言 (GLM)',                  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',                    model: 'glm-5.3-flash',                   apiFormat: 'openai' },
    moonshot:    { name: 'Moonshot (Kimi)',                 baseUrl: 'https://api.moonshot.cn/v1',                              model: 'kimi-k3.1-pro',                   apiFormat: 'openai' },
    siliconflow: { name: '硅基流动 (SiliconFlow)',          baseUrl: 'https://api.siliconflow.cn/v1',                           model: 'deepseek-ai/DeepSeek-V4.1-Flash', apiFormat: 'openai' },
    custom:      { name: '自定义 (OpenAI / Anthropic 兼容)', baseUrl: '',                                                        model: '',                                apiFormat: 'auto' },
  };

  const THINKING_LEVELS = {
    off:    { label: '关闭思考 · 极速省流',               shortLabel: '极速',   timeoutMs: 20000, maxTokens: 1024, budget: 0 },
    low:    { label: '低思考 · 均衡推荐（低幻觉）',       shortLabel: '低思考', timeoutMs: 25000, maxTokens: 1024, budget: 512 },
    medium: { label: '中思考 · 更低幻觉（稳妥）',         shortLabel: '中思考', timeoutMs: 35000, maxTokens: 2048, budget: 1536 },
    high:   { label: '高思考 · 严谨（最低幻觉，较慢）',   shortLabel: '高思考', timeoutMs: 50000, maxTokens: 4096, budget: 3072 },
  };

  const DEFAULT_COMMENT_CONFIG = {
    useAI: false,
    usePresets: false,
    provider: 'deepseek',
    apiKey: '',
    baseUrl: LLM_PROVIDERS.deepseek.baseUrl,
    model: LLM_PROVIDERS.deepseek.model,
    thinkingLevel: 'off',
    presets: DEFAULT_PRESET_PRAISES.slice(),
  };

  const TEACHER_FOCUS_HINTS = [
    '侧重课堂讲解清晰与逻辑条理',
    '侧重课堂氛围轻松与师生互动',
    '侧重老师备课用心与答疑耐心',
    '侧重课程带来的知识收获与启发',
    '侧重讲课节奏舒适与重难点把握',
    '侧重理论结合实例与良好学习体验',
  ];

  const COURSE_POSITIVE_HINTS = [
    '高度认可课程整体质量与知识体系，表达收获满满并希望这门好课一直保持这样高水准办下去',
    '赞赏课程内容充实生动、节奏舒适，表示学完非常有成就感，祝愿课程越办越好',
    '肯定课程设计用心、兼具深度与实用性，表示非常喜欢这门课，希望继续保持现有优良特色',
    '感谢课程带来的思维启发与扎实收获，表示这是一门很值得推荐的好课，期待课程越办越出色',
    '赞扬课程结构清晰、学习体验极佳，表示非常满意，希望今后继续保持这份高水准',
  ];

  /* ========================================================================
   * 2. 基础环境与共享存储
   * ======================================================================== */

  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  function shuffle(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fitMaxLength(text, maxLen) {
    const clean = String(text || '').trim();
    if (!maxLen || maxLen <= 0 || clean.length <= maxLen) return clean;
    const sliced = clean.slice(0, maxLen);
    const cut = Math.max(
      sliced.lastIndexOf('。'),
      sliced.lastIndexOf('！'),
      sliced.lastIndexOf('，'),
      sliced.lastIndexOf('；')
    );
    return cut >= Math.floor(maxLen * 0.6) ? sliced.slice(0, cut + 1) : sliced;
  }

  const Storage = {
    set(key, val) {
      if (typeof GM_setValue === 'function') {
        GM_setValue(key, val);
      } else {
        try { localStorage.setItem(key, val); } catch (e) { console.warn('[AutoEval] Storage write failed:', e); }
      }
    },
    get(key) {
      if (typeof GM_getValue === 'function') return GM_getValue(key, null);
      try { return localStorage.getItem(key); } catch (e) { return null; }
    },
    getJSON(key, fallback) {
      const raw = this.get(key);
      if (!raw) return fallback;
      if (typeof raw === 'object') return raw;
      try { return JSON.parse(raw); } catch (e) { return fallback; }
    },
    setJSON(key, obj) {
      try { this.set(key, JSON.stringify(obj)); } catch (e) { console.warn('[AutoEval] JSON 序列化失败:', e); }
    },
  };

  const RunState = {
    get: () => Storage.get(KEYS.state),
    set: (state) => Storage.set(KEYS.state, state),
    isRunning: () => Storage.get(KEYS.state) === 'running',
    keepAlive: () => Storage.set(KEYS.lastAction, Date.now().toString()),
    lastActionTime: () => parseInt(Storage.get(KEYS.lastAction) || '0', 10),
    getCount: () => parseInt(Storage.get(KEYS.completed) || '0', 10),
    setCount: (n) => Storage.set(KEYS.completed, String(n)),
    incCount() { this.setCount(this.getCount() + 1); },
    getDetail: () => Storage.get(KEYS.statusDetail) || '',
    setDetail: (text) => Storage.set(KEYS.statusDetail, text || ''),
    clearCourseCache: () => Storage.set(KEYS.currentCourse, ''),
    clearSessionCaches() {
      this.clearCourseCache();
      Storage.setJSON(KEYS.recentComments, []);
      Storage.setJSON(KEYS.recentTeachers, []);
    },
    getRecentComments() {
      const list = Storage.getJSON(KEYS.recentComments, []);
      return Array.isArray(list) ? list.filter(Boolean).slice(-6) : [];
    },
    pushRecentComment(comment) {
      if (!comment) return;
      const list = this.getRecentComments();
      list.push(comment);
      Storage.setJSON(KEYS.recentComments, list.slice(-6));
    },
    getSeenTeachers() {
      const list = Storage.getJSON(KEYS.recentTeachers, []);
      return Array.isArray(list) ? list.filter(Boolean).slice(-12) : [];
    },
    pushSeenTeacher(name) {
      const clean = String(name || '').trim();
      if (!clean) return;
      const list = this.getSeenTeachers();
      if (!list.includes(clean)) {
        list.push(clean);
        Storage.setJSON(KEYS.recentTeachers, list.slice(-12));
      }
    },
  };

  const Settings = {
    parsePresets(raw) {
      if (!raw) return DEFAULT_PRESET_PRAISES.slice();
      const lines = String(raw).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      return lines.length ? lines : DEFAULT_PRESET_PRAISES.slice();
    },
    resolveThinkingLevel(cfg) {
      const lv = cfg && cfg.thinkingLevel;
      return THINKING_LEVELS[lv] ? lv : DEFAULT_COMMENT_CONFIG.thinkingLevel;
    },
    load() {
      const merged = Object.assign({}, DEFAULT_COMMENT_CONFIG, Storage.getJSON(KEYS.commentCfg, null) || {});
      merged.provider = LLM_PROVIDERS[merged.provider] ? merged.provider : 'custom';
      merged.useAI = Boolean(merged.useAI);
      merged.usePresets = Boolean(merged.usePresets);
      merged.apiKey = typeof merged.apiKey === 'string' ? merged.apiKey.trim() : '';
      merged.baseUrl = typeof merged.baseUrl === 'string' ? merged.baseUrl.trim() : '';
      merged.model = typeof merged.model === 'string' ? merged.model.trim() : '';
      merged.thinkingLevel = this.resolveThinkingLevel(merged);
      const cleaned = Array.isArray(merged.presets) ? merged.presets.map(s => String(s || '').trim()).filter(Boolean) : [];
      merged.presets = cleaned.length ? cleaned : DEFAULT_PRESET_PRAISES.slice();
      return merged;
    },
    save(partial) {
      const next = Object.assign({}, this.load(), partial || {});
      const cleaned = Array.isArray(next.presets) ? next.presets.map(s => String(s || '').trim()).filter(Boolean) : [];
      next.presets = cleaned.length ? cleaned : DEFAULT_PRESET_PRAISES.slice();
      next.thinkingLevel = this.resolveThinkingLevel(next);
      Storage.setJSON(KEYS.commentCfg, next);
      return next;
    },
    isAIReady(cfg) {
      const c = cfg || this.load();
      return Boolean(c.useAI && c.apiKey && c.baseUrl && c.model);
    },
    pickPreset(presets, usedInPage, maxLen) {
      const pool = (Array.isArray(presets) && presets.length) ? presets : DEFAULT_PRESET_PRAISES;
      let bag = Storage.getJSON(KEYS.presetBag, []);
      bag = Array.isArray(bag) ? bag.filter(i => Number.isInteger(i) && i >= 0 && i < pool.length) : [];
      if (bag.length === 0) bag = shuffle(pool.map((_, i) => i));

      let pickPos = 0;
      if (usedInPage && usedInPage.size > 0 && pool.length > 1) {
        const freshPos = bag.findIndex(i => !usedInPage.has(pool[i]));
        if (freshPos !== -1) pickPos = freshPos;
      }
      const chosenIdx = bag.splice(pickPos, 1)[0];
      Storage.setJSON(KEYS.presetBag, bag);
      return fitMaxLength(pool[chosenIdx], maxLen);
    },
  };

  /* ========================================================================
   * 3. DOM 与 Vue/iView 通用工具
   * ======================================================================== */

  const DOM = {
    win: () => (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window),
    doc: () => DOM.win().document,

    isVisible(el) {
      if (!el || el.isConnected === false) return false;
      const win = this.win();
      try {
        const style = win.getComputedStyle ? win.getComputedStyle(el) : null;
        if (style) {
          if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
          if (parseFloat(style.opacity) === 0) return false;
        }
        const tabPane = el.closest ? el.closest('.ivu-tabs-tabpane') : null;
        if (tabPane && win.getComputedStyle) {
          const ps = win.getComputedStyle(tabPane);
          if (ps.display === 'none' || ps.visibility === 'hidden' || parseFloat(ps.opacity) === 0) return false;
        }
        if (typeof el.getBoundingClientRect === 'function') {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        }
      } catch (e) { /* fallback */ }
      return el.offsetWidth > 0 || el.offsetHeight > 0 || el.offsetParent !== null;
    },

    setFieldValue(el, value, triggerBlur = false) {
      const win = this.win();
      const proto = el.tagName === 'TEXTAREA'
        ? (win.HTMLTextAreaElement || window.HTMLTextAreaElement).prototype
        : (win.HTMLInputElement || window.HTMLInputElement).prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (triggerBlur) el.dispatchEvent(new Event('blur', { bubbles: true }));
    },

    findTinyMceEditor(target) {
      const win = this.win();
      const ta = target.textarea;
      const id = (ta && ta.id) || (target.iframe?.id?.endsWith('_ifr') ? target.iframe.id.slice(0, -4) : '');

      const tmce = win.tinymce || win.tinyMCE;
      if (tmce) {
        if (id && typeof tmce.get === 'function') {
          const ed = tmce.get(id);
          if (ed && typeof ed.setContent === 'function') return ed;
        }
        if (Array.isArray(tmce.editors)) {
          const ed = tmce.editors.find(e => e && (e.id === id || (ta && e.targetElm === ta) || (target.iframe && e.iframeElement === target.iframe)));
          if (ed && typeof ed.setContent === 'function') return ed;
        }
      }

      const matchVueEditor = (vm, depth = 0) => {
        if (!vm || depth > 2) return null;
        const ed = vm.editor || vm.tinymceEditor || vm._editor;
        if (ed && typeof ed.setContent === 'function' && (!id || ed.id === id || (ta && ed.targetElm === ta))) return ed;
        if (Array.isArray(vm.$children)) {
          for (const ch of vm.$children) {
            const found = matchVueEditor(ch, depth + 1);
            if (found) return found;
          }
        }
        return null;
      };

      let cur = target.toxEl || target.anchorEl || ta;
      for (let i = 0; i < 4 && cur; i++) {
        const found = matchVueEditor(cur.__vue__);
        if (found) return found;
        cur = cur.parentElement;
      }
      return null;
    },

    getEditorText(target) {
      if (target.type !== 'tinymce') return String(target.textarea?.value || '').trim();
      const clean = (s) => String(s || '').replace(/[\u00a0\u200b\ufeff]/g, ' ').trim();
      const body = target.iframe?.contentDocument?.body || null;
      const ph = clean(body?.getAttribute?.('data-mce-placeholder') || target.textarea?.getAttribute?.('placeholder') || '');

      let txt = '';
      const ed = this.findTinyMceEditor(target);
      if (ed) {
        try { txt = clean(ed.getContent({ format: 'text' }) || ed.getBody()?.innerText || ''); }
        catch (e) { /* fallback to iframe */ }
      }
      if (!txt && body) txt = clean(body.innerText || body.textContent || '');
      if (!txt && target.textarea?.value) txt = clean(target.textarea.value.replace(/<[^>]+>/g, ''));
      return (ph && txt === ph) ? '' : txt;
    },

    setEditorValue(target, value) {
      if (target.type !== 'tinymce') {
        this.setFieldValue(target.textarea, value, true);
        return;
      }
      const html = `<p>${escapeHtml(value)}</p>`;
      const ed = this.findTinyMceEditor(target);
      if (ed) {
        try {
          ed.setContent(html);
          if (typeof ed.setDirty === 'function') ed.setDirty(true);
          if (typeof ed.save === 'function') ed.save();
          // 触发 @tinymce/tinymce-vue 默认 modelEvents ('change keyup undo redo') 及常见事件以同步 v-model 与字数统计
          ['input', 'change', 'keyup', 'blur'].forEach(evt => {
            try { ed.fire(evt); } catch (e) { /* ignore */ }
          });
          if (typeof ed.nodeChanged === 'function') ed.nodeChanged();
          return;
        } catch (e) {
          console.warn('[AutoEval] TinyMCE API 赋值异常，降级至 iframe DOM 写入:', e);
        }
      }

      const ifrDoc = target.iframe?.contentDocument;
      const ifrWin = target.iframe?.contentWindow || this.win();
      if (ifrDoc?.body) {
        try {
          ifrDoc.body.focus();
          ifrDoc.body.innerHTML = html;
          const InputEvt = ifrWin.InputEvent || ifrWin.Event;
          const KeyEvt = ifrWin.KeyboardEvent || ifrWin.Event;
          const FocusEvt = ifrWin.FocusEvent || ifrWin.Event;
          ifrDoc.body.dispatchEvent(new InputEvt('input', { bubbles: true }));
          ifrDoc.body.dispatchEvent(new KeyEvt('keyup', { bubbles: true, key: ' ' }));
          ifrDoc.body.dispatchEvent(new ifrWin.Event('change', { bubbles: true }));
          ifrDoc.body.dispatchEvent(new FocusEvt('blur', { bubbles: true }));
        } catch (e) {
          console.warn('[AutoEval] TinyMCE iframe DOM 写入失败:', e);
        }
      }
      if (target.textarea) this.setFieldValue(target.textarea, value, true);
    },

    findClickable(doc, exactTexts, selector = 'button, a, .ivu-btn') {
      const targetSet = new Set(exactTexts);
      for (const el of doc.querySelectorAll(selector)) {
        if (this.isVisible(el) && targetSet.has(el.textContent.trim())) return el;
      }
      return null;
    },

    selectLastRadio(options) {
      if (!options || !options.length) return false;
      const last = options[options.length - 1];
      if (last.classList.contains('ivu-radio-wrapper-checked')) return false;
      (last.querySelector('input[type="radio"]') || last).click();
      return true;
    },
  };

  /* ========================================================================
   * 4. 教师姓名解析、历史脱敏与防串名强校验
   * ======================================================================== */

  const TeacherGuard = (() => {
    const TITLES_RE = /(?:副教授|研究员|老师|教授|讲师|助教|博士|先生|女士)$/;
    const GENERIC_PREFIX_RE = /^(?:任课|授课|主讲|指导|实验|代课|被评|该|该位|这位|哪位|各位|每位|所有|其他|本课|本课程|课程|教学|评价|针对|以上|以下|这些|好|优秀|尊敬|感谢|喜欢|欣赏|外籍|男|女|新|老)$/;
    const COMPOUND_RE = /^(欧阳|司马|上官|诸葛|东方|皇甫|尉迟|公孙|慕容|长孙|宇文|司徒|司空|令狐|轩辕|夏侯|端木|南宫|太史|申屠|闻人|澹台|公冶|宗政|濮阳|淳于|单于|仲孙|公羊|万俟|赫连|鲜于|闾丘|百里|呼延|西门|东郭|南门|羊舌|微生|梁丘|左丘|东门|第五)$/;
    // 剔除极易作介词/动词直接接在“老师”前的字（如“和/向/从/连/爱”等），避免误伤正常语句
    const SINGLE_SURNAMES = new Set('赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆荣翁荀羊惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰鄂索咸籍赖卓蔺屠蒙池乔阴胥能苍双闻党翟谭贡劳逄姬申扶堵冉宰郦雍璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕茹习宦艾鱼容古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷辛阚那简饶空曾毋沙乜鞠须丰巢关蒯相查后荆红游竺权逯盖益桓'.split(''));
    const LEAD_SURNAME_RE = /(^|[，,。；;！!？?\s、对向给]|感谢|谢谢|喜欢|欣赏|点赞|夸夸|推荐)([\u4e00-\u9fa5]{1,2})(副教授|研究员|老师|教授|讲师|助教)/g;

    const escapeRe = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isSurname = (p) => (p.length === 1 ? SINGLE_SURNAMES.has(p) : (p.length === 2 && COMPOUND_RE.test(p)));

    function parseIdentity(name) {
      const raw = String(name || '').replace(/\s+/g, '').trim();
      if (!raw) return null;
      const core = raw.replace(TITLES_RE, '');
      if (!core) return null;
      const surname = COMPOUND_RE.test(core.slice(0, 2)) ? core.slice(0, 2) : core.slice(0, 1);
      return { raw, core, surname, address: `${surname}老师` };
    }

    function extractFromText(text) {
      const s = String(text || '').replace(/\s+/g, ' ').trim();
      if (!s) return '';

      const labeled = s.match(/(?:任课教师|教师姓名|授课教师|被评教师|主讲教师|指导教师|评价教师|评价对象|被评人|教师|老师)[：:]\s*([^\n\r，,。；;|｜(（【\[]+)/);
      if (labeled && labeled[1]) {
        const cand = labeled[1].split(/\s+(?:课程|职称|学院|院系|评价|意见|建议|分数|得分|总分|工号|教学)/)[0].trim();
        if (
          cand.length >= 2 && cand.length <= 16
          && !/(?:评价|建议|希望|意见|课程|得分|分数|情况|表现|教学|方面)/.test(cand)
          && !GENERIC_PREFIX_RE.test(cand.replace(TITLES_RE, ''))
        ) {
          return cand;
        }
      }

      const titled = s.match(/(?:^|[\s:：、，,（(【\[对给向])([\u4e00-\u9fa5]{1,3})(副教授|研究员|老师|教授|讲师|助教)/);
      if (titled && titled[1] && titled[2]) {
        const prefix = titled[1].trim();
        if (prefix && !GENERIC_PREFIX_RE.test(prefix) && !/(?:对|的|和|与|及|或|本|这|那|您|你|我|他|她)/.test(prefix)) {
          return prefix + titled[2];
        }
      }
      return '';
    }

    function splitNames(raw) {
      return raw
        ? String(raw).split(/[,，、;；/|｜]+/).map(s => s.trim()).filter(s => s.length >= 2 && s.length <= 18)
        : [];
    }

    function replaceTeacherTokens(text, info, replacement) {
      let out = text;
      if (info.core.length >= 2) {
        out = out.replace(new RegExp(escapeRe(info.core) + '(?:副教授|研究员|老师|教授|讲师|助教)?', 'g'), replacement);
      }
      if (info.surname) {
        out = out.replace(new RegExp(escapeRe(info.surname) + '(?:副教授|研究员|老师|教授|讲师|助教)', 'g'), replacement);
      }
      return out;
    }

    function anonymizeHistory(comment, seenTeachers) {
      let text = String(comment || '');
      if (!text) return '';
      for (const t of (seenTeachers || [])) {
        const info = parseIdentity(t);
        if (info) text = replaceTeacherTokens(text, info, '老师');
      }
      return text.replace(LEAD_SURNAME_RE, (m, lead, prefix) => (isSurname(prefix) ? `${lead}老师` : m));
    }

    function enforceConsistency(comment, currentTeacherName, seenTeachers) {
      let text = String(comment || '');
      if (!text) return '';
      const cur = parseIdentity(currentTeacherName);
      const fallbackAddr = cur ? cur.address : '老师';

      for (const t of (seenTeachers || [])) {
        const prev = parseIdentity(t);
        if (!prev) continue;
        if (cur && (prev.core === cur.core || prev.surname === cur.surname)) continue;
        text = replaceTeacherTokens(text, prev, fallbackAddr);
      }

      return text.replace(LEAD_SURNAME_RE, (m, lead, prefix, title) => {
        if (!isSurname(prefix)) return m;
        if (cur) return (prefix === cur.surname || prefix === cur.core) ? m : `${lead}${cur.surname}${title}`;
        return `${lead}老师`;
      });
    }

    return { parseIdentity, extractFromText, splitNames, anonymizeHistory, enforceConsistency };
  })();

  /* ========================================================================
   * 5. 大模型多协议客户端与评语生成
   * ======================================================================== */

  const LLMClient = (() => {
    function resolveFormat(cfg) {
      const rawUrl = String((cfg && cfg.baseUrl) || '').trim().replace(/\/+$/, '');
      if (/\/chat\/completions$/i.test(rawUrl)) return 'openai';
      if (/\/messages$/i.test(rawUrl) || /\/anthropic$/i.test(rawUrl)) return 'anthropic';
      const meta = cfg && LLM_PROVIDERS[cfg.provider];
      if (meta && (meta.apiFormat === 'anthropic' || meta.apiFormat === 'openai')) return meta.apiFormat;
      return /api\.anthropic\.com/i.test(rawUrl) ? 'anthropic' : 'openai';
    }

    function normalizeUrl(rawUrl, format) {
      const base = String(rawUrl || '').trim().replace(/\/+$/, '');
      if (!base) return '';
      if (format === 'anthropic') {
        if (/\/messages$/i.test(base)) return base;
        return /\/v\d+$/i.test(base) ? `${base}/messages` : `${base}/v1/messages`;
      }
      if (/\/chat\/completions$/i.test(base)) return base;
      return /\/(v\d+|openai)$/i.test(base) ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
    }

    function resolveThinkingStyle(cfg) {
      const model = String((cfg && cfg.model) || '').trim();
      const provider = (cfg && cfg.provider) || '';
      const baseUrl = String((cfg && cfg.baseUrl) || '').trim();
      if (/^(?:openai\/)?(?:gpt-6|gpt-5|o1|o3|o4)(?:$|[.\-_])/i.test(model)) return 'openai';
      if ((provider === 'deepseek' || /api\.deepseek\.com/i.test(baseUrl)) && /^deepseek-(?:flash|v4)/i.test(model)) return 'deepseek';
      if ((provider === 'gemini' || /generativelanguage\.googleapis\.com/i.test(baseUrl)) && /gemini-4/i.test(model)) return 'gemini';
      if ((provider === 'xiaomimimo' || /xiaomimimo\.com/i.test(baseUrl)) && /mimo-v2\.6/i.test(model)) return 'mimo';
      if ((provider === 'zhipu' || /bigmodel\.cn/i.test(baseUrl)) && /^glm-5\.3/i.test(model)) return 'glm53';
      if ((provider === 'qwen' || /dashscope/i.test(baseUrl)) && /^qwen(?:3|4)/i.test(model)) return 'budget';
      if ((provider === 'siliconflow' || /siliconflow\.cn/i.test(baseUrl)) && /DeepSeek-V4|Qwen3/i.test(model)) return 'budget';
      return 'none';
    }

    function applyOpenAIThinking(body, cfg, level, meta) {
      const style = resolveThinkingStyle(cfg);
      if (style === 'openai') {
        body.max_completion_tokens = meta.maxTokens;
        body.reasoning_effort = level === 'off'
          ? (/gpt-6-luna/i.test(cfg.model) ? 'none' : 'low')
          : level;
      } else if (style === 'deepseek') {
        body.thinking = { type: level === 'off' ? 'disabled' : 'enabled' };
        if (level === 'low' || level === 'high') body.reasoning_effort = level;
        body.max_tokens = level === 'off' ? 256 : meta.maxTokens;
      } else if (style === 'gemini') {
        body.reasoning_effort = level === 'off' ? 'low' : level;
        body.max_tokens = meta.maxTokens;
      } else if (style === 'mimo') {
        body.thinking = { type: level === 'off' ? 'disabled' : 'enabled' };
        body.max_tokens = level === 'off' ? 256 : meta.maxTokens;
      } else if (style === 'budget') {
        body.enable_thinking = level !== 'off';
        if (level !== 'off') body.thinking_budget = meta.budget;
        body.max_tokens = level === 'off' ? 256 : meta.maxTokens;
      } else if (style === 'glm53') {
        body.thinking = { type: 'enabled' };
        body.reasoning_effort = (level === 'off' || level === 'low') ? 'low' : (level === 'medium' ? 'high' : 'max');
        body.max_tokens = meta.maxTokens;
      } else {
        body.max_tokens = meta.maxTokens;
      }
    }

    function parseJsonResponse(status, rawText) {
      let data = null;
      try { data = JSON.parse(rawText || '{}'); } catch (e) { data = null; }
      if (status >= 200 && status < 300) return { status, data, rawText };
      const msg = (data && data.error && (data.error.message || data.error.code))
        || (data && data.message)
        || `HTTP ${status}`;
      throw new Error(`接口返回错误 (${status}): ${msg}`);
    }

    function postJSON(url, headers, bodyObj, timeoutMs) {
      const payload = JSON.stringify(bodyObj);
      const reqHeaders = Object.assign({ 'Content-Type': 'application/json' }, headers || {});

      if (typeof GM_xmlhttpRequest === 'function') {
        return new Promise((resolve, reject) => {
          GM_xmlhttpRequest({
            method: 'POST',
            url,
            headers: reqHeaders,
            data: payload,
            timeout: timeoutMs,
            onload: (res) => {
              try { resolve(parseJsonResponse(res.status, res.responseText)); }
              catch (err) { reject(err); }
            },
            onerror: () => reject(new Error('网络请求失败，请检查接口地址、网络连接或油猴跨域权限')),
            ontimeout: () => reject(new Error(`请求超时（>${Math.round(timeoutMs / 1000)}s）`)),
          });
        });
      }

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      return fetch(url, { method: 'POST', headers: reqHeaders, body: payload, signal: controller?.signal })
        .then(async (res) => parseJsonResponse(res.status, await res.text()))
        .catch((err) => {
          if (err && err.name === 'AbortError') throw new Error(`请求超时（>${Math.round(timeoutMs / 1000)}s）`);
          throw err;
        })
        .finally(() => { if (timer) clearTimeout(timer); });
    }

    function extractText(data, format) {
      if (!data || typeof data !== 'object') return '';
      if (format === 'anthropic' || Array.isArray(data.content)) {
        if (Array.isArray(data.content)) {
          return data.content.filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n');
        }
        return typeof data.content === 'string' ? data.content : '';
      }
      const content = data.choices?.[0]?.message?.content;
      if (typeof content === 'string') return content;
      if (Array.isArray(content)) {
        return content.filter(p => p && typeof p.text === 'string').map(p => p.text).join('\n');
      }
      return '';
    }

    function cleanOutput(raw, maxLen) {
      let text = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
      text = text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
      text = text.replace(/^(评语|评价|课程评价|教师评价|回复|建议)[:：]\s*/i, '');
      text = text.replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』]+$/g, '').trim();
      return fitMaxLength(text, maxLen);
    }

    function buildPrompts(ctx, recentComments, seenTeachers, maxLen) {
      const isCourse = ctx?.kind === 'course_suggestion';
      const pool = isCourse ? COURSE_POSITIVE_HINTS : TEACHER_FOCUS_HINTS;
      const focusHint = ctx?.focusHint || pool[Math.floor(Math.random() * pool.length)];
      const targetMax = (maxLen && maxLen > 10) ? Math.min(55, maxLen) : 50;
      const targetMin = Math.min(18, Math.max(8, targetMax - 12));

      const lines = [];
      if (ctx?.courseName) lines.push(`课程名称：${ctx.courseName}`);
      if (!isCourse && ctx?.teacherName) lines.push(`任课教师：${ctx.teacherName}`);
      if (ctx?.questionPrompt) lines.push(`填空题干：${ctx.questionPrompt}`);
      lines.push(`本次侧重角度：${focusHint}`);
      lines.push(`字数要求：${targetMin}～${targetMax}字`);

      if (Array.isArray(recentComments) && recentComments.length > 0) {
        const history = recentComments
          .slice(-4)
          .map((c, idx) => `${idx + 1}. ${TeacherGuard.anonymizeHistory(c, seenTeachers)}`)
          .join('\n');
        lines.push(`最近已写过的评语句式参考（已脱敏，请换一种表达不要重复）：\n${history}`);
      }

      let systemPrompt;
      if (isCourse) {
        systemPrompt = [
          '你是一名中山大学学生，正在填写期末课程教学评教中的“对课程的希望与建议”主观填空题。',
          '请生成一条特别正面、真诚热情、毫无贬义或挑刺意味的简短寄语：',
          '1. 充分肯定这门课程的整体设计、学习收获与上课体验，表达非常满意并祝愿课程继续保持高水准、越办越好；聚焦课程本身而非单独评价某一位老师。',
          '2. 严禁出现任何负面、批评、抱怨或暗指不足的措辞（不要写“不足”“缺点”“偏难”“太快”“略显”“有待改进”“希望补充/改善短板”等含批评意味的表达）。',
          '3. 像真实学生口吻，自然朴实不浮夸，避免官腔与明显 AI 腔（不要出现“总之”“值得注意的是”“作为一名学生”等表达）。',
          '4. 仅基于当前提供的课程名称与题干信息发挥，绝对不要编造未提及的教材章节、实验器材或具体事件，也不要把历史评语中的其他课程混入本次回答。',
          '5. 只输出纯文本正文，不要加引号、编号、标题、emoji 或额外说明。',
        ].join('\n');
      } else {
        const teacherInfo = ctx?.teacherName ? TeacherGuard.parseIdentity(ctx.teacherName) : null;
        const namingRule = teacherInfo
          ? `2. 本次仅评价“${ctx.teacherName}”，如需称呼只能称呼“${teacherInfo.address}”或“${ctx.teacherName}”或“老师”，严禁出现任何其他姓氏；绝对不要编造未提及的教材章节、实验器材或具体事件。`
          : '2. 当前未提供具体教师姓名，请统一使用“老师”称呼，严禁猜测、编造或沿用任何具体姓氏（如张老师、李老师、廖老师等）；绝对不要编造未提及的教材章节、实验器材或具体事件。';
        systemPrompt = [
          '你是一名中山大学学生，正在填写期末课程教学评教中针对任课教师的主观评价填空题。',
          '请生成一条真诚、自然、得体的正向短评：',
          '1. 像真实学生口吻，简洁具体，避免浮夸套话与明显 AI 腔（不要出现“总之”“值得注意的是”“作为一名学生”等表达）。',
          namingRule,
          '3. 若题干同时询问意见或建议，请以肯定该教师现有教学质量为主，温和表达希望继续保持。',
          '4. 只输出评语纯文本，不要加引号、编号、标题、emoji 或额外说明。',
        ].join('\n');
      }

      return { systemPrompt, userPrompt: lines.join('\n') };
    }

    async function generate(cfg, ctx, recentComments, maxLen) {
      const format = resolveFormat(cfg);
      const endpoint = normalizeUrl(cfg.baseUrl, format);
      if (!endpoint) throw new Error('未填写接口地址 (Base URL)');
      if (!cfg.apiKey) throw new Error('未填写 API Key');
      if (!cfg.model) throw new Error('未填写模型名称');

      const level = Settings.resolveThinkingLevel(cfg);
      const levelMeta = THINKING_LEVELS[level];
      const timeoutMs = Math.max(CONFIG.llmBaseTimeout, levelMeta.timeoutMs);
      const seenTeachers = RunState.getSeenTeachers();
      const { systemPrompt, userPrompt } = buildPrompts(ctx, recentComments, seenTeachers, maxLen);

      let headers;
      let body;
      if (format === 'anthropic') {
        headers = {
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        };
        body = {
          model: cfg.model,
          max_tokens: levelMeta.maxTokens,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        };
        if (/^claude-(?:fable|opus|sonnet|haiku)-5/i.test(cfg.model)) {
          body.output_config = { effort: level === 'off' ? 'low' : level };
        }
      } else {
        headers = { Authorization: `Bearer ${cfg.apiKey}` };
        body = {
          model: cfg.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        };
        applyOpenAIThinking(body, cfg, level, levelMeta);
      }

      // 请求期间定时续命，防止高思考档位响应较慢触发 30s 超时保护
      const heartbeat = setInterval(() => { if (RunState.isRunning()) RunState.keepAlive(); }, 5000);
      let res;
      try {
        res = await postJSON(endpoint, headers, body, timeoutMs);
      } finally {
        clearInterval(heartbeat);
      }

      let cleaned = cleanOutput(extractText(res.data, format), maxLen);
      if (ctx?.kind !== 'course_suggestion') {
        cleaned = fitMaxLength(TeacherGuard.enforceConsistency(cleaned, ctx?.teacherName, seenTeachers), maxLen);
      }
      if (!cleaned || cleaned.length < 6) throw new Error('模型返回内容为空或过短');
      return cleaned;
    }

    return { generate };
  })();

  /* ========================================================================
   * 6. 评教表单解析与填答引擎
   * ======================================================================== */

  const FormFiller = (() => {
    const TEACHER_KEY_RE = /^(?:任课教师|教师姓名|授课教师|被评教师|主讲教师|评价对象|被评人|教师|老师姓名)[：:]?$/;
    const COURSE_KEY_RE = /^(?:课程名称|课程名|评价课程)[：:]?$/;

    function fillRadios(doc) {
      let count = 0;
      doc.querySelectorAll('.ivu-radio-group').forEach(g => {
        if (DOM.isVisible(g) && DOM.selectLastRadio(g.querySelectorAll('.ivu-radio-wrapper'))) count++;
      });
      doc.querySelectorAll('tr').forEach(tr => {
        if (!DOM.isVisible(tr)) return;
        const opts = tr.querySelectorAll('.ivu-radio-wrapper');
        if (opts.length > 1 && DOM.selectLastRadio(opts)) count++;
      });
      const names = new Set();
      doc.querySelectorAll('input[type="radio"]').forEach(r => {
        if (DOM.isVisible(r) && r.name) names.add(r.name);
      });
      names.forEach(name => {
        const list = doc.querySelectorAll(`input[type="radio"][name="${name}"]`);
        const last = list[list.length - 1];
        if (last && !last.checked) { last.click(); count++; }
      });
      return count;
    }

    function fillSliders(doc, win) {
      let count = 0;
      doc.querySelectorAll('.ivu-slider').forEach(slider => {
        if (!DOM.isVisible(slider)) return;
        let filled = false;

        if (slider.__vue__) {
          try {
            slider.__vue__.currentValue = CONFIG.sliderValue;
            slider.__vue__.$emit('input', CONFIG.sliderValue);
            slider.__vue__.$emit('on-change', CONFIG.sliderValue);
            filled = true;
          } catch (e) { console.error('[AutoEval] Vue 滑动条赋值失败:', e); }
        }

        const track = slider.querySelector('.ivu-slider-wrap') || slider;
        if (track) {
          try {
            const rect = track.getBoundingClientRect();
            const opts = { bubbles: true, cancelable: true, view: win, clientX: rect.left + rect.width * 0.98, clientY: rect.top + rect.height / 2 };
            track.dispatchEvent(new MouseEvent('mousedown', opts));
            track.dispatchEvent(new MouseEvent('mouseup', opts));
            filled = true;
          } catch (e) { console.error('[AutoEval] 模拟滑块点击失败:', e); }
        }

        const nativeRange = slider.querySelector('input[type="range"]');
        if (nativeRange) {
          try { DOM.setFieldValue(nativeRange, CONFIG.sliderValue); filled = true; }
          catch (e) { console.error('[AutoEval] 原生滑块赋值失败:', e); }
        }
        if (filled) count++;
      });
      return count;
    }

    function saveCourseFromRow(row, doc) {
      RunState.clearCourseCache();
      if (!row) return;
      try {
        const tableWrap = row.closest('.ivu-table') || row.closest('table') || doc;
        let dataRow = row;
        if (row.closest('.ivu-table-fixed, .ivu-table-fixed-right') && tableWrap) {
          const idx = row.parentElement ? Array.from(row.parentElement.children).indexOf(row) : -1;
          const bodyRows = tableWrap.querySelectorAll('.ivu-table-body tbody tr');
          if (idx >= 0 && bodyRows[idx]) dataRow = bodyRows[idx];
        }

        let ths = tableWrap?.querySelector('.ivu-table-header')
          ? Array.from(tableWrap.querySelectorAll('.ivu-table-header thead tr:last-child th'))
          : Array.from((dataRow.closest('table') || tableWrap).querySelectorAll('thead tr:last-child th'));
        if (!ths.length) ths = Array.from((dataRow.closest('table') || tableWrap).querySelectorAll('th')).filter(el => DOM.isVisible(el));

        const headers = ths.map(th => th.textContent.trim());
        const tds = Array.from(dataRow.querySelectorAll('td'));
        const courseIdx = headers.findIndex(h => h.includes('课程名称') || (h.includes('课程') && !h.includes('代码') && !h.includes('性质')));
        const teacherIdx = headers.findIndex(h => /教师姓名|任课教师|被评教师|授课教师|教师/.test(h));

        const courseName = (courseIdx !== -1 && tds[courseIdx]) ? tds[courseIdx].textContent.replace(/\s+/g, ' ').trim() : '';
        const teacherName = (teacherIdx !== -1 && tds[teacherIdx]) ? tds[teacherIdx].textContent.replace(/\s+/g, ' ').trim() : '';
        if (courseName || teacherName) {
          Storage.setJSON(KEYS.currentCourse, { courseName, teacherName, timestamp: Date.now() });
        }
      } catch (e) {
        console.warn('[AutoEval] 提取列表行课程信息失败:', e);
      }
    }

    function extractAdjacentValue(root, keyRe) {
      if (!root) return '';
      for (const el of root.querySelectorAll('th, td, label, span, div, p, dt')) {
        if (!DOM.isVisible(el) || el.children.length > 2) continue;
        const label = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!label || label.length > 16 || !keyRe.test(label)) continue;
        const next = el.nextElementSibling;
        if (next && DOM.isVisible(next) && !next.querySelector('textarea, input, .ivu-radio-group, .ivu-slider')) {
          const val = (next.textContent || '').replace(/\s+/g, ' ').trim();
          if (val.length >= 2 && val.length <= 48 && !keyRe.test(val)) return val;
        }
      }
      return '';
    }

    function extractPageContext(doc) {
      let courseName = '';
      let teacherName = '';
      let teacherFromDom = false;

      try {
        for (const el of doc.querySelectorAll('h1, h2, h3, h4, .ivu-card-head, .ivu-form-item, p, span, td, th, li, div')) {
          if (!DOM.isVisible(el) || el.children.length > 4) continue;
          const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!text || text.length > 120) continue;

          if (!courseName) {
            const m = text.match(/(?:课程名称|课程名|评价课程|课程)[：:]\s*([^\n\r，,。；;|｜]{1,40})/);
            const val = m?.[1]?.split(/\s+(?:任课教师|教师姓名|授课教师|被评教师|评价对象|被评人|教师|课程代码|学分|院系|开课)/)[0]?.trim();
            if (val && !/^(代码|性质|类别|类型)$/.test(val)) courseName = val;
          }
          if (!teacherName) {
            const m = text.match(/(?:任课教师|教师姓名|授课教师|被评教师|主讲教师|评价对象|被评人|教师)[：:]\s*([^\n\r。；;|｜]{1,48})/);
            const val = m?.[1]?.split(/\s+(?:课程名称|课程名|课程代码|学分|院系|开课|职称)/)[0]?.trim();
            if (val && !/(?:评价|建议|希望|意见|得分|分数)/.test(val)) {
              teacherName = val;
              teacherFromDom = true;
            }
          }
          if (courseName && teacherName) break;
        }

        if (!courseName) courseName = extractAdjacentValue(doc, COURSE_KEY_RE);
        if (!teacherName) {
          const adj = extractAdjacentValue(doc, TEACHER_KEY_RE);
          if (adj && !/(?:评价|建议|希望|意见|得分|分数)/.test(adj)) {
            teacherName = adj;
            teacherFromDom = true;
          }
        }
        if (!teacherName) {
          const tab = doc.querySelector('.ivu-tabs-tab-active');
          if (tab && DOM.isVisible(tab)) {
            const txt = (tab.textContent || '').replace(/\s+/g, ' ').trim();
            const parsed = TeacherGuard.extractFromText(txt)
              || (/^[\u4e00-\u9fa5]{2,4}$/.test(txt) && !/(?:课程|评价|列表|任务|首页|全部|信息|详情|总体)/.test(txt) ? txt : '');
            if (parsed) { teacherName = parsed; teacherFromDom = true; }
          }
        }
      } catch (e) {
        console.warn('[AutoEval] 解析答题页上下文失败:', e);
      }

      // 仅当实时 DOM 未找到且缓存未过期且课程不冲突时，才允许使用列表行缓存
      const cached = Storage.getJSON(KEYS.currentCourse, null);
      if (cached && cached.timestamp && Date.now() - cached.timestamp < CONFIG.courseCacheTtl) {
        const conflict = Boolean(
          courseName && cached.courseName
          && courseName !== cached.courseName
          && !courseName.includes(cached.courseName)
          && !cached.courseName.includes(courseName)
        );
        if (!courseName && cached.courseName) courseName = cached.courseName;
        if (!teacherName && !conflict && cached.teacherName) teacherName = cached.teacherName;
      }

      return { courseName, teacherName, teacherFromDom };
    }

    function isTinyMceVisible(tox, doc) {
      if (!tox || tox.isConnected === false) return false;
      const ifr = tox.querySelector('iframe.tox-edit-area__iframe')
        || (tox.previousElementSibling?.id ? doc.getElementById(`${tox.previousElementSibling.id}_ifr`) : null);
      return DOM.isVisible(ifr || tox.querySelector('.tox-editor-container') || tox);
    }

    function resolveTinyMcePair(tox, doc) {
      const ifr = tox.querySelector('iframe.tox-edit-area__iframe')
        || (tox.previousElementSibling?.id ? doc.getElementById(`${tox.previousElementSibling.id}_ifr`) : null);
      const ta = (ifr?.id?.endsWith('_ifr') ? doc.getElementById(ifr.id.slice(0, -4)) : null)
        || (tox.previousElementSibling?.tagName === 'TEXTAREA' ? tox.previousElementSibling : null)
        || tox.closest('.dft-option-editor')?.querySelector('textarea')
        || null;
      return { ifr, ta };
    }

    function countVisibleEditors(el, doc) {
      if (!el) return 0;
      const owned = new Set();
      let count = 0;
      el.querySelectorAll('.tox-tinymce').forEach(tox => {
        const { ta } = resolveTinyMcePair(tox, doc);
        if (ta) owned.add(ta);
        if (isTinyMceVisible(tox, doc)) count++;
      });
      el.querySelectorAll('textarea').forEach(ta => {
        if (!owned.has(ta) && DOM.isVisible(ta)) count++;
      });
      return count;
    }

    function discoverEditors(doc) {
      const targets = [];
      const owned = new Set();

      doc.querySelectorAll('.tox-tinymce').forEach(tox => {
        const { ifr, ta } = resolveTinyMcePair(tox, doc);
        if (ta) owned.add(ta);
        if (!isTinyMceVisible(tox, doc)) return;
        targets.push({
          type: 'tinymce',
          anchorEl: tox.closest('.dft-option-editor') || tox,
          textarea: ta,
          toxEl: tox,
          iframe: ifr,
        });
      });

      doc.querySelectorAll('textarea').forEach(ta => {
        if (owned.has(ta) || !DOM.isVisible(ta)) return;
        targets.push({ type: 'textarea', anchorEl: ta, textarea: ta, toxEl: null, iframe: null });
      });

      targets.sort((a, b) => {
        if (a.anchorEl === b.anchorEl) return 0;
        const pos = a.anchorEl.compareDocumentPosition(b.anchorEl);
        return (pos & 4) ? -1 : ((pos & 2) ? 1 : 0);
      });
      return targets;
    }

    function findLocalBlockAndHeaders(target, doc, prompts) {
      const anchor = target.anchorEl;
      const sections = [];
      let localTeacher = '';
      let localBlock = anchor;
      let node = anchor;

      for (let d = 0; d < 7 && node && node !== doc.body; d++) {
        // 逐层检查当前节点前置兄弟，精准命中 .dft-ms-option 上方的“6、我对该课程的希望和建议”等独立标题节点
        let sib = node.previousElementSibling;
        for (let k = 0; k < 3 && sib; k++) {
          if (countVisibleEditors(sib, doc) > 0) break;
          if (DOM.isVisible(sib) && !sib.closest('.tox-tinymce') && !sib.querySelector('.ivu-radio-group, .ivu-slider, input, select, table')) {
            const st = (sib.textContent || '').replace(/\s+/g, ' ').trim();
            if (st && st.length <= 120) {
              if (!prompts.length) prompts.push(st);
              else if (!sections.includes(st)) sections.push(st);
              const parsed = TeacherGuard.extractFromText(st);
              if (parsed && !localTeacher) localTeacher = parsed;
            }
          }
          sib = sib.previousElementSibling;
        }

        const parent = node.parentElement;
        if (!parent || parent === doc.body || countVisibleEditors(parent, doc) > 1) break;
        localBlock = parent;

        for (const h of parent.querySelectorAll('.ivu-card-head, .ivu-collapse-header, legend, caption, h1, h2, h3, h4, h5, .section-title, .teacher-title, .teacher-name, .eval-title, .title, [class*="question-title"], [class*="topic-title"], [class*="ms-title"], [class*="subject-title"]')) {
          if (!DOM.isVisible(h) || h.contains(anchor) || h.closest('.tox-tinymce')) continue;
          const t = (h.textContent || '').replace(/\s+/g, ' ').trim();
          if (t && t.length <= 120 && !sections.includes(t)) sections.push(t);
        }

        if (parent.tagName === 'TR') {
          const wrap = parent.closest('.ivu-table') || parent.closest('table');
          if (wrap) {
            const ths = Array.from(wrap.querySelectorAll('th')).filter(el => DOM.isVisible(el)).map(th => th.textContent.trim());
            const colIdx = ths.findIndex(h => /教师|老师|姓名/.test(h));
            const cell = colIdx !== -1 ? parent.children[colIdx] : null;
            if (cell && !cell.contains(anchor)) {
              const ct = (cell.textContent || '').replace(/\s+/g, ' ').trim();
              if (ct.length >= 2 && ct.length <= 16) localTeacher = ct;
            }
          }
          for (const cell of parent.querySelectorAll('td, th')) {
            if (cell.contains(anchor) || cell.closest('.tox-tinymce')) continue;
            const ct = (cell.textContent || '').replace(/\s+/g, ' ').trim();
            if (!ct) continue;
            if (!localTeacher) {
              const parsed = TeacherGuard.extractFromText(ct);
              if (parsed) { localTeacher = parsed; continue; }
            }
            if (ct.length <= 100) {
              if (!prompts.length) prompts.push(ct);
              else if (!sections.includes(ct)) sections.push(ct);
            }
          }
        }
        node = parent;
      }

      return { localBlock, sections, localTeacher };
    }

    function scanPreviousSiblingHeaders(localBlock, doc, prompts, sections) {
      let foundTeacher = '';
      let prev = localBlock.previousElementSibling;
      for (let s = 0; s < 8 && prev; s++) {
        if (countVisibleEditors(prev, doc) > 0) break;
        if (DOM.isVisible(prev) && !prev.closest('.tox-tinymce')) {
          const t = (prev.textContent || '').replace(/\s+/g, ' ').trim();
          if (t && t.length <= 120) {
            if (!prompts.length && s === 0 && !prev.querySelector('.ivu-radio-group, .ivu-slider, input, select')) {
              prompts.push(t);
            }
            const parsed = TeacherGuard.extractFromText(t);
            const isHeading = /^H[1-6]$/.test(prev.tagName)
              || /(?:title|head|header|teacher|course|section|label|subject|question|stem)/i.test(prev.className || '')
              || Boolean(parsed)
              || /(?:课程|教师|老师|希望|建议|意见|评价)/.test(t);
            if (isHeading && !sections.includes(t)) {
              sections.push(t);
              if (parsed && !foundTeacher) foundTeacher = parsed;
            }
          }
        }
        prev = prev.previousElementSibling;
      }
      return foundTeacher;
    }

    function extractEditorMeta(target, doc) {
      const anchor = target.anchorEl;
      const ta = target.textarea;
      const prompts = [];
      const direct = anchor.closest('.ivu-form-item, tr, li, .question-item, .topic-item, .dft-ms-item, .dft-question');
      if (direct) {
        const lbl = direct.querySelector('.ivu-form-item-label, label, th, h3, h4, .title, .question-title, [class*="ms-title"], p');
        if (lbl && !lbl.contains(anchor) && !lbl.closest('.tox-tinymce') && DOM.isVisible(lbl)) {
          const t = (lbl.textContent || '').replace(/\s+/g, ' ').trim();
          if (t && t.length <= 120) prompts.push(t);
        }
      }

      const { localBlock, sections, localTeacher: blockTeacher } = findLocalBlockAndHeaders(target, doc, prompts);
      const siblingTeacher = scanPreviousSiblingHeaders(localBlock, doc, prompts, sections);

      const aria = (ta?.getAttribute?.('aria-label') || '').trim();
      const ph = (ta?.getAttribute?.('placeholder') || target.iframe?.contentDocument?.body?.getAttribute?.('data-mce-placeholder') || '').trim();
      if (aria) prompts.push(aria);
      if (ph && (!/^(?:请|在这里)(?:输入|填写)/.test(ph) || !prompts.length)) prompts.push(ph);

      const questionPrompt = (prompts.find(Boolean) || '').slice(0, 120);
      const sectionHeader = sections.filter(s => s !== questionPrompt).slice(0, 2).join(' | ').slice(0, 140);
      const localTeacher = blockTeacher
        || siblingTeacher
        || (localBlock !== anchor ? extractAdjacentValue(localBlock, TEACHER_KEY_RE) : '')
        || TeacherGuard.extractFromText(questionPrompt)
        || TeacherGuard.extractFromText(sectionHeader);

      return {
        target,
        questionPrompt,
        sectionHeader,
        localTeacherName: localTeacher,
        maxLength: (ta && typeof ta.maxLength === 'number' && ta.maxLength > 0) ? ta.maxLength : 0,
        kind: 'teacher_eval',
        resolvedTeacherName: '',
      };
    }

    function classifyEditors(emptyEditors, pageCtx, doc) {
      const items = emptyEditors.map(ed => extractEditorMeta(ed, doc));
      const STRONG_COURSE_RE = /(?:课程(?![的]?[教老]师).{0,8}(?:希望|建议|意见|期望|改进|展望|评价)|希望[与和或]建议|意见[与和或]建议|课程意见|课程建议|课程期望|课程改进|课程评价)/;
      const STRONG_TEACHER_RE = /(?:评价老师|评价教师|教师评价|对.{0,8}(?:老师|教师)|(?:老师|教师).{0,8}(?:评价|亮点|方面|意见|建议|印象|优点)|任课教师|授课教师|师德)/;

      items.forEach(item => {
        const prompt = item.questionPrompt;
        const section = item.sectionHeader;
        const combined = `${prompt} ${section}`.trim();
        let cScore = 0;
        let tScore = 0;

        if (STRONG_COURSE_RE.test(prompt)) cScore += 5;
        else if (STRONG_COURSE_RE.test(section)) cScore += 4;

        if (/课程/.test(combined) && /(?:希望|建议|意见|期望|改进|展望|评价|感想|看法)/.test(combined)) cScore += 3;
        if (/(?:希望|建议|意见|期望)/.test(combined) && !/(?:老师|教师|教授|讲师|授课|讲课)/.test(combined)) cScore += 1;

        if (STRONG_TEACHER_RE.test(prompt)) tScore += 5;
        else if (STRONG_TEACHER_RE.test(section) && !STRONG_COURSE_RE.test(prompt)) tScore += 4;

        if (/(?:老师|教师|教授|副教授|讲师|授课|讲课)/.test(combined) || Boolean(item.localTeacherName)) tScore += 3;

        item.courseScore = cScore;
        item.teacherScore = tScore;
      });

      // 每门课至多一个“对课程的希望与建议”填空
      let candidates = items.filter(it => it.courseScore > 0 && it.courseScore > it.teacherScore);
      if (!candidates.length && items.length >= 2 && items.some(it => it.teacherScore > 0)) {
        candidates = items.filter(it => it.teacherScore === 0 && /(?:希望|建议|意见|期望|课程)/.test(`${it.questionPrompt} ${it.sectionHeader}`));
      }
      if (candidates.length) {
        const best = candidates.reduce((acc, cur) => (cur.courseScore - cur.teacherScore >= acc.courseScore - acc.teacherScore ? cur : acc));
        best.kind = 'course_suggestion';
      }

      // 为各“评价老师”填空绑定准确教师名（优先局部 DOM，多老师防张冠李戴）
      const teacherItems = items.filter(it => it.kind === 'teacher_eval');
      const hasLocal = teacherItems.some(it => Boolean(it.localTeacherName));
      const pageTeachers = (pageCtx.teacherFromDom || !hasLocal) ? TeacherGuard.splitNames(pageCtx.teacherName) : [];

      teacherItems.forEach((item, idx) => {
        if (item.localTeacherName) item.resolvedTeacherName = item.localTeacherName;
        else if (teacherItems.length === 1 && pageTeachers.length === 1) item.resolvedTeacherName = pageTeachers[0];
        else if (teacherItems.length > 1 && pageTeachers.length === teacherItems.length) item.resolvedTeacherName = pageTeachers[idx];
      });

      return items;
    }

    async function fillCourseSuggestion(item, cfg, pageCtx, recent, usedInPage) {
      RunState.setDetail('AI 生成课程正面寄语...');
      RunState.keepAlive();
      try {
        const text = await LLMClient.generate(
          cfg,
          { kind: 'course_suggestion', courseName: pageCtx.courseName, questionPrompt: item.questionPrompt },
          recent,
          item.maxLength
        );
        DOM.setEditorValue(item.target, text);
        usedInPage.add(text);
        recent.push(text);
        RunState.pushRecentComment(text);
        RunState.setDetail('AI 课程寄语已填入');
        return true;
      } catch (e) {
        console.warn('[AutoEval] AI 课程寄语生成失败，保持留空:', e);
        RunState.setDetail('AI 课程寄语异常，已留空');
        return false;
      } finally {
        RunState.keepAlive();
      }
    }

    async function fillTeacherEval(item, step, cfg, aiEnabled, presetsEnabled, pageCtx, recent, usedInPage) {
      const teacherTag = item.resolvedTeacherName ? ` · ${item.resolvedTeacherName}` : '';
      let comment = '';

      if (aiEnabled) {
        RunState.setDetail(`AI 生成教师评语 (${step.index}/${step.total})${teacherTag}...`);
        RunState.keepAlive();
        try {
          comment = await LLMClient.generate(cfg, {
            kind: 'teacher_eval',
            courseName: pageCtx.courseName,
            teacherName: item.resolvedTeacherName,
            questionPrompt: item.questionPrompt,
            focusHint: step.focusHint,
          }, recent, item.maxLength);
          RunState.setDetail(`AI 教师评语已填入 (${step.index}/${step.total})`);
        } catch (e) {
          if (!presetsEnabled) {
            console.warn(`[AutoEval] AI 评语失败${teacherTag}且已关闭预设兜底，保持留空:`, e);
            RunState.setDetail('AI 异常，已按设置留空');
            RunState.keepAlive();
            return false;
          }
          console.warn(`[AutoEval] AI 评语失败${teacherTag}，回退至预设好评:`, e);
          comment = Settings.pickPreset(cfg.presets, usedInPage, item.maxLength);
          RunState.setDetail('AI 异常，已用预设兜底');
        }
        RunState.keepAlive();
      } else if (presetsEnabled) {
        comment = Settings.pickPreset(cfg.presets, usedInPage, item.maxLength);
        RunState.setDetail(`已填入预设教师评语 (${step.index}/${step.total})`);
      } else {
        return false;
      }

      DOM.setEditorValue(item.target, comment);
      if (item.resolvedTeacherName) RunState.pushSeenTeacher(item.resolvedTeacherName);
      usedInPage.add(comment);
      recent.push(comment);
      RunState.pushRecentComment(comment);
      return true;
    }

    async function waitTinyMceReady(doc) {
      if (!doc.querySelector('.tox-tinymce')) return;
      for (let i = 0; i < 5; i++) {
        const throbberBusy = Array.from(doc.querySelectorAll('.tox-throbber')).some(el => DOM.isVisible(el));
        const iframes = Array.from(doc.querySelectorAll('.tox-tinymce iframe.tox-edit-area__iframe')).filter(el => DOM.isVisible(el));
        const bodyReady = !iframes.length || iframes.every(ifr => Boolean(ifr.contentDocument?.body));
        if (!throbberBusy && bodyReady) return;
        await sleep(200);
      }
    }

    async function fillTextareas(doc) {
      await waitTinyMceReady(doc);
      const emptyEditors = discoverEditors(doc).filter(ed => !DOM.getEditorText(ed));
      if (!emptyEditors.length) return 0;

      const cfg = Settings.load();
      const aiEnabled = Settings.isAIReady(cfg);
      const presetsEnabled = Boolean(cfg.usePresets);

      if (!aiEnabled && !presetsEnabled) {
        console.log('[AutoEval] 已关闭 AI 与预设好评填充，所有主观简答题均保持留空。');
        RunState.setDetail('主观题已按设置全部留空');
        return 0;
      }

      const pageCtx = extractPageContext(doc);
      const recent = RunState.getRecentComments();
      const usedInPage = new Set();
      const items = classifyEditors(emptyEditors, pageCtx, doc);
      console.log('[AutoEval] 识别到空白主观题:', items.map(it => `${it.target.type}:${it.kind}(${it.questionPrompt.slice(0, 24)})`).join(' | '));

      const focusOrder = shuffle(TEACHER_FOCUS_HINTS);
      const teacherTotal = items.filter(it => it.kind === 'teacher_eval').length;
      let teacherIdx = 0;
      let filledCount = 0;
      let aiCallCount = 0;

      for (const item of items) {
        if (!RunState.isRunning()) break;
        if (item.kind === 'course_suggestion') {
          if (aiEnabled) {
            if (aiCallCount > 0) await sleep(350);
            aiCallCount++;
            if (await fillCourseSuggestion(item, cfg, pageCtx, recent, usedInPage)) filledCount++;
          }
          continue;
        }
        teacherIdx++;
        if (aiEnabled && aiCallCount > 0) await sleep(350);
        if (aiEnabled) aiCallCount++;
        const step = { index: teacherIdx, total: teacherTotal, focusHint: focusOrder[(teacherIdx - 1) % focusOrder.length] };
        if (await fillTeacherEval(item, step, cfg, aiEnabled, presetsEnabled, pageCtx, recent, usedInPage)) filledCount++;
      }
      return filledCount;
    }

    return { fillRadios, fillSliders, saveCourseFromRow, fillTextareas };
  })();

  /* ========================================================================
   * 7. 页面识别与自动流转控制器 (iframe)
   * ======================================================================== */

  const PageRunner = (() => {
    let busy = false;
    let lastTickTime = 0;
    let backAttempts = 0;

    function detectPage(doc) {
      if (Array.from(doc.querySelectorAll('.ivu-slider, .ivu-radio-group, .dft-option-editor .tox-edit-area__iframe')).some(el => DOM.isVisible(el))) {
        return 'answer';
      }
      const headers = Array.from(doc.querySelectorAll('th')).filter(el => DOM.isVisible(el)).map(th => th.textContent.trim());
      if (headers.some(h => h.includes('任务名称') || h.includes('总评数') || h.includes('已评数'))) return 'parent';
      if (headers.some(h => h.includes('教师姓名') || h.includes('课程代码') || h.includes('课程名称'))) return 'child';
      return null;
    }

    async function submitAndConfirm(doc) {
      const submitBtn = DOM.findClickable(doc, ['提交', 'Submit']);
      if (!submitBtn) {
        console.error('[AutoEval] 未找到提交按钮');
        return false;
      }
      submitBtn.click();
      RunState.keepAlive();
      await sleep(CONFIG.delay);

      for (let i = 0; i < 10; i++) {
        const confirmBtn = DOM.findClickable(doc, ['确定', 'OK', '确认', 'ok'], 'button, a, .ivu-btn, span');
        if (confirmBtn) {
          RunState.incCount();
          RunState.clearCourseCache();
          confirmBtn.click();
          RunState.keepAlive();
          await sleep(CONFIG.pageLoadDelay);
          return true;
        }
        await sleep(300);
      }
      console.error('[AutoEval] 未找到确认弹窗按钮，提交可能失败');
      return false;
    }

    function navigateBack(doc, win) {
      backAttempts++;
      let navigated = false;
      const backBtn = DOM.findClickable(doc, ['返回', '返回列表', 'Back']);

      if (backAttempts === 1) {
        if (win.myVue && typeof win.myVue.returnLastPage === 'function') {
          try { win.myVue.returnLastPage(); navigated = true; }
          catch (e) { console.error('[AutoEval] myVue.returnLastPage 失败:', e); }
        }
        if (!navigated && backBtn) { backBtn.click(); navigated = true; }
      } else if (backAttempts === 2 && backBtn) {
        try {
          ['mousedown', 'mouseup', 'click'].forEach(type => backBtn.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: win })));
          navigated = true;
        } catch (e) { backBtn.click(); navigated = true; }
      } else {
        try {
          const baseUrl = win.baseUrl || '/jwxt/mk/evaluation/';
          win.location.href = `${baseUrl}studentAssess/studentEvaluationTaskPage`;
          navigated = true;
        } catch (e) { console.error('[AutoEval] 强制重定向失败:', e); }
      }

      if (!navigated && backAttempts > 3) RunState.set('completed');
    }

    async function runAnswerPage() {
      const doc = DOM.doc();
      const win = DOM.win();
      await sleep(CONFIG.pageLoadDelay);

      FormFiller.fillRadios(doc);
      RunState.keepAlive();
      await sleep(CONFIG.delay);

      FormFiller.fillSliders(doc, win);
      RunState.keepAlive();
      await sleep(CONFIG.delay);

      await FormFiller.fillTextareas(doc);
      RunState.keepAlive();
      if (!RunState.isRunning()) return;
      await sleep(CONFIG.delay);

      if (!RunState.isRunning()) return;
      await submitAndConfirm(doc);
      RunState.setDetail('');
    }

    async function runChildListPage() {
      RunState.clearCourseCache();
      await sleep(CONFIG.pageLoadDelay);
      const doc = DOM.doc();

      const evalBtn = Array.from(doc.querySelectorAll('button, a, .ivu-btn')).find(btn => {
        if (!DOM.isVisible(btn) || btn.textContent.trim() !== '去评价') return false;
        if (btn.disabled || btn.classList.contains('ivu-btn-disabled')) return false;
        const row = btn.closest('tr');
        return row && DOM.isVisible(row) && !row.textContent.includes('已评价');
      });

      if (evalBtn) {
        backAttempts = 0;
        FormFiller.saveCourseFromRow(evalBtn.closest('tr'), doc);
        evalBtn.click();
        RunState.keepAlive();
      } else {
        navigateBack(doc, DOM.win());
      }
    }

    async function runParentListPage() {
      RunState.clearCourseCache();
      await sleep(CONFIG.pageLoadDelay);
      const doc = DOM.doc();

      const headers = Array.from(doc.querySelectorAll('th')).map(th => th.textContent.trim());
      const totalIdx = headers.findIndex(h => h.includes('总评') || h.includes('总数'));
      const doneIdx = headers.findIndex(h => h.includes('已评') || h.includes('已完成'));
      const tCol = totalIdx !== -1 ? totalIdx : 5;
      const dCol = doneIdx !== -1 ? doneIdx : 6;
      const minCols = Math.max(tCol, dCol) + 1;

      let targetBtn = null;
      for (const row of doc.querySelectorAll('tr')) {
        if (!DOM.isVisible(row)) continue;
        const tds = row.querySelectorAll('td');
        if (tds.length < minCols) continue;
        const total = parseInt(tds[tCol].textContent.trim(), 10);
        const done = parseInt(tds[dCol].textContent.trim(), 10);
        if (!isNaN(total) && !isNaN(done) && done < total) {
          const btn = row.querySelector('button, a, .ivu-btn');
          if (btn && DOM.isVisible(btn) && !btn.disabled && !btn.classList.contains('ivu-btn-disabled') && btn.textContent.trim() === '去评价') {
            targetBtn = btn;
            break;
          }
        }
      }

      if (targetBtn) {
        backAttempts = 0;
        targetBtn.click();
        RunState.keepAlive();
      } else {
        RunState.set('completed');
      }
    }

    async function tick() {
      if (busy || Date.now() - lastTickTime < CONFIG.actionCooldown || !RunState.isRunning()) return;
      const page = detectPage(DOM.doc());
      if (!page) return;

      busy = true;
      lastTickTime = Date.now();
      try {
        if (page === 'answer') await runAnswerPage();
        else if (page === 'parent') await runParentListPage();
        else if (page === 'child') await runChildListPage();
      } catch (e) {
        console.error('[AutoEval] 自动评教流程异常:', e);
      } finally {
        busy = false;
      }
    }

    return { tick };
  })();

  /* ========================================================================
   * 8. 顶层悬浮控制面板 UI
   * ======================================================================== */

  const FloatingPanel = (() => {
    const STYLE_CSS = `
      #auto-eval-panel { position: fixed; top: 20px; right: 20px; z-index: 99999; width: 248px; max-height: calc(100vh - 40px); overflow-y: auto; background: #fff; border: 1px solid #d5e2dc; border-radius: 12px; box-shadow: 0 8px 28px rgba(15,35,25,.12); padding: 14px 16px; box-sizing: border-box; color: #1f2937; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif; transition: width .2s ease; }
      #auto-eval-panel.is-open { width: 312px; }
      #auto-eval-panel.is-mini { width: 168px; }
      #auto-eval-panel * { box-sizing: border-box; font-family: inherit; }
      #auto-eval-panel .ae-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
      #auto-eval-panel.is-mini .ae-head { margin-bottom: 0; }
      #auto-eval-panel .ae-drag { display: flex; align-items: center; gap: 6px; flex: 1; font-size: 15px; font-weight: 600; color: #1a7f5a; cursor: move; user-select: none; }
      #auto-eval-panel .ae-dot { width: 8px; height: 8px; border-radius: 50%; background: #1a7f5a; display: inline-block; }
      #auto-eval-panel .ae-mini-btn { background: transparent; border: none; font-size: 16px; line-height: 1; padding: 2px 6px; cursor: pointer; color: #8c9993; user-select: none; border-radius: 4px; }
      #auto-eval-panel .ae-status { font-size: 13px; color: #4b5563; text-align: center; margin-bottom: 4px; line-height: 1.4; }
      #auto-eval-panel .ae-hint { font-size: 11px; color: #6b7280; text-align: center; margin-bottom: 12px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #auto-eval-panel .ae-btn-primary { width: 100%; padding: 9px 0; background: #1a7f5a; color: #fff; border: none; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; user-select: none; transition: background .15s; }
      #auto-eval-panel .ae-btn-primary.is-stop { background: #c93b32; }
      #auto-eval-panel .ae-btn-toggle { width: 100%; margin-top: 8px; padding: 6px 8px; background: #f6f9f7; color: #374151; border: 1px solid #e2ebe6; border-radius: 7px; font-size: 12px; cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-drawer { display: none; margin-top: 12px; padding-top: 12px; border-top: 1px solid #e7eeea; font-size: 12px; color: #374151; }
      #auto-eval-panel.is-open .ae-drawer { display: block; }
      #auto-eval-panel.is-mini .ae-body { display: none; }
      #auto-eval-panel .ae-check { display: flex; align-items: center; gap: 6px; font-weight: 600; color: #1f2937; cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-check input { margin: 0; accent-color: #1a7f5a; cursor: pointer; }
      #auto-eval-panel .ae-field { margin-bottom: 7px; }
      #auto-eval-panel .ae-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 3px; }
      #auto-eval-panel .ae-label { color: #6b7280; margin-bottom: 3px; }
      #auto-eval-panel .ae-link-btn { background: none; border: none; color: #1a7f5a; font-size: 11px; padding: 0; margin: 0; cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-input { width: 100%; height: 30px; margin: 0; padding: 4px 8px; border: 1px solid #d1ddd7; border-radius: 6px; font-size: 12px; color: #1f2937; background: #fff; }
      #auto-eval-panel .ae-sep { border-top: 1px solid #eef3f0; padding-top: 9px; margin: 8px 0; }
      #auto-eval-panel .ae-textarea { width: 100%; padding: 6px 8px; border: 1px solid #d1ddd7; border-radius: 6px; font-size: 11px; line-height: 1.5; color: #1f2937; resize: vertical; background: #fff; }
      #auto-eval-panel .ae-caption { font-size: 11px; color: #6b7280; margin-top: 3px; line-height: 1.45; }
      #auto-eval-panel .ae-actions { display: flex; gap: 8px; margin-top: 10px; }
      #auto-eval-panel .ae-btn-outline { flex: 1; padding: 6px 0; background: #fff; color: #1a7f5a; border: 1px solid #1a7f5a; border-radius: 6px; font-size: 12px; cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-btn-solid { flex: 1; padding: 6px 0; background: #1a7f5a; color: #fff; border: 1px solid #1a7f5a; border-radius: 6px; font-size: 12px; font-weight: 500; cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-feedback { display: none; margin-top: 8px; padding: 7px 8px; border-radius: 6px; font-size: 11px; line-height: 1.45; word-break: break-word; border: 1px solid #d7e7df; background: #f4f8f6; color: #1f513d; }
      #auto-eval-panel .ae-feedback.is-err { background: #fdf3f2; border-color: #f2c8c5; color: #9f2c24; }
    `;

    function notify(msg, icon) {
      if (typeof sweetAlert !== 'undefined') sweetAlert(msg, { icon });
      else alert(msg);
    }

    function buildOptions(map, selectedKey, labelFn) {
      return Object.keys(map).map(k => `<option value="${k}"${k === selectedKey ? ' selected' : ''}>${labelFn(map[k])}</option>`).join('');
    }

    function bindDrag(doc, card, handle) {
      let dragging = false, sx = 0, sy = 0, sl = 0, st = 0;
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        dragging = true;
        const r = card.getBoundingClientRect();
        sx = e.clientX; sy = e.clientY; sl = r.left; st = r.top;
      });
      doc.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        card.style.left = `${sl + e.clientX - sx}px`;
        card.style.top = `${st + e.clientY - sy}px`;
        card.style.right = 'auto';
      });
      doc.addEventListener('mouseup', () => { dragging = false; });
    }

    function createPanelElement(doc, cfg) {
      doc.getElementById('auto-eval-panel')?.remove();
      doc.getElementById('auto-eval-styles')?.remove();

      const styleEl = doc.createElement('style');
      styleEl.id = 'auto-eval-styles';
      styleEl.textContent = STYLE_CSS;
      (doc.head || doc.documentElement).appendChild(styleEl);

      const card = doc.createElement('div');
      card.id = 'auto-eval-panel';
      card.innerHTML = `
        <div class="ae-head">
          <div id="eval-drag-handle" class="ae-drag"><span class="ae-dot"></span><span>中大自动评教</span></div>
          <button id="eval-minimize-btn" class="ae-mini-btn" type="button" title="最小化">−</button>
        </div>
        <div class="ae-body">
          <div id="eval-status" class="ae-status">等待开始...</div>
          <div id="eval-mode-hint" class="ae-hint"></div>
          <button id="eval-start-btn" class="ae-btn-primary" type="button">开始评教</button>
          <button id="eval-settings-toggle" class="ae-btn-toggle" type="button">评语与 AI 设置 ▾</button>

          <div id="eval-settings-drawer" class="ae-drawer">
            <label class="ae-check ae-field">
              <input id="eval-ai-enabled" type="checkbox" />
              <span>启用大模型生成独特短评（可选）</span>
            </label>
            <div class="ae-field">
              <div class="ae-label">模型服务商</div>
              <select id="eval-ai-provider" class="ae-input">${buildOptions(LLM_PROVIDERS, cfg.provider, p => p.name)}</select>
            </div>
            <div class="ae-field">
              <div class="ae-row">
                <span style="color:#6b7280;">API Key（留空则不调用 AI）</span>
                <button id="eval-key-visibility" class="ae-link-btn" type="button">显示</button>
              </div>
              <input id="eval-ai-key" class="ae-input" type="password" autocomplete="off" placeholder="sk-...（可选）" />
            </div>
            <div class="ae-field">
              <div class="ae-label">模型名称</div>
              <input id="eval-ai-model" class="ae-input" type="text" placeholder="例如 deepseek-flash / claude-sonnet-5-5" />
            </div>
            <div class="ae-field">
              <div class="ae-label">思考强度（更高可降低幻觉与串名）</div>
              <select id="eval-ai-thinking" class="ae-input">${buildOptions(THINKING_LEVELS, cfg.thinkingLevel, t => t.label)}</select>
            </div>
            <div class="ae-field">
              <div class="ae-label">接口地址 (Base URL)</div>
              <input id="eval-ai-baseurl" class="ae-input" type="text" placeholder="https://api.deepseek.com/v1" />
            </div>
            <div class="ae-sep">
              <div class="ae-row" style="margin-bottom:4px;">
                <label class="ae-check">
                  <input id="eval-presets-enabled" type="checkbox" />
                  <span>启用预设好评（关则留空）</span>
                </label>
                <button id="eval-reset-presets" class="ae-link-btn" type="button">恢复默认</button>
              </div>
              <div id="eval-presets-box">
                <textarea id="eval-presets-input" class="ae-textarea" rows="3"></textarea>
                <div class="ae-caption">每行一条（仅用于教师评价；“对课程的希望和建议”在启用 AI 时生成正面寄语，未开 AI 保持留空）；两项全关则全部简答题留空。</div>
              </div>
            </div>
            <div class="ae-actions">
              <button id="eval-test-ai-btn" class="ae-btn-outline" type="button">测试生成</button>
              <button id="eval-save-cfg-btn" class="ae-btn-solid" type="button">保存设置</button>
            </div>
            <div id="eval-cfg-feedback" class="ae-feedback"></div>
          </div>
        </div>
      `;
      doc.body.appendChild(card);
      return card;
    }

    function queryRefs(doc) {
      const $ = (id) => doc.getElementById(id);
      return {
        dragHandle: $('eval-drag-handle'),
        startBtn: $('eval-start-btn'),
        status: $('eval-status'),
        modeHint: $('eval-mode-hint'),
        miniBtn: $('eval-minimize-btn'),
        toggleBtn: $('eval-settings-toggle'),
        aiEnabled: $('eval-ai-enabled'),
        provider: $('eval-ai-provider'),
        apiKey: $('eval-ai-key'),
        keyVis: $('eval-key-visibility'),
        model: $('eval-ai-model'),
        thinking: $('eval-ai-thinking'),
        baseUrl: $('eval-ai-baseurl'),
        presetsEnabled: $('eval-presets-enabled'),
        presetsBox: $('eval-presets-box'),
        presetsInput: $('eval-presets-input'),
        resetPresets: $('eval-reset-presets'),
        testBtn: $('eval-test-ai-btn'),
        saveBtn: $('eval-save-cfg-btn'),
        feedback: $('eval-cfg-feedback'),
      };
    }

    function startWatchdog(renderState) {
      setInterval(() => {
        const state = RunState.get();
        renderState(state);
        if (state === 'completed') {
          const count = RunState.getCount();
          RunState.set('idle');
          RunState.setDetail('');
          notify(`评教已完成！\n共完成 ${count} 门课程的自动评教。`, 'success');
          return;
        }
        if (state === 'running') {
          const last = RunState.lastActionTime();
          if (last > 0 && Date.now() - last > CONFIG.timeoutLimit) {
            RunState.set('idle');
            RunState.setDetail('');
            RunState.clearCourseCache();
            renderState('idle');
            notify('自动评教已自动停止。\n原因：脚本检测到评教逻辑未响应超过 30 秒（可能已全部评完，或网页加载超时）。', 'warning');
          }
        }
      }, CONFIG.checkInterval);
    }

    function bindEvents(doc, card, ui, cfg, ctl) {
      bindDrag(doc, card, ui.dragHandle);

      ui.miniBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ui.miniBtn.textContent = card.classList.toggle('is-mini') ? '+' : '−';
      });
      ui.toggleBtn.addEventListener('click', () => {
        ui.toggleBtn.textContent = card.classList.toggle('is-open') ? '收起评语设置 ▴' : '评语与 AI 设置 ▾';
      });
      ui.provider.addEventListener('change', () => {
        const p = LLM_PROVIDERS[ui.provider.value];
        if (p && ui.provider.value !== 'custom') { ui.baseUrl.value = p.baseUrl; ui.model.value = p.model; }
        else ui.baseUrl.focus();
      });

      let hadKey = Boolean(cfg.apiKey);
      ui.apiKey.addEventListener('input', () => {
        const val = ui.apiKey.value.trim();
        if (val && !hadKey) { ui.aiEnabled.checked = true; hadKey = true; }
        else if (!val) hadKey = false;
      });
      ui.keyVis.addEventListener('click', () => {
        const hide = ui.apiKey.type === 'text';
        ui.apiKey.type = hide ? 'password' : 'text';
        ui.keyVis.textContent = hide ? '显示' : '隐藏';
      });
      ui.presetsEnabled.addEventListener('change', ctl.syncPresetsDim);
      ui.resetPresets.addEventListener('click', () => {
        ui.presetsInput.value = DEFAULT_PRESET_PRAISES.join('\n');
        ctl.showFeedback(`已恢复 ${DEFAULT_PRESET_PRAISES.length} 条默认好评（点击“保存设置”生效）。`);
      });

      ui.saveBtn.addEventListener('click', () => {
        const saved = ctl.saveForm();
        if (Settings.isAIReady(saved)) {
          const tShort = THINKING_LEVELS[saved.thinkingLevel].shortLabel;
          ctl.showFeedback(`已保存：将使用 ${saved.model}（${tShort}）生成独特短评，${saved.usePresets ? `异常时回退 ${saved.presets.length} 条预设` : '异常时保持留空'}。`);
        } else if (!saved.usePresets) {
          ctl.showFeedback('已保存：已关闭 AI 与预设好评，所有主观简答题将全部留空。');
        } else if (saved.useAI && !saved.apiKey) {
          ctl.showFeedback(`已保存：暂未填写 API Key，将自动使用 ${saved.presets.length} 条预设好评轮换。`);
        } else {
          ctl.showFeedback(`已保存：将随机轮换 ${saved.presets.length} 条预设好评。`);
        }
      });

      ui.testBtn.addEventListener('click', async () => {
        const saved = ctl.saveForm();
        if (!saved.apiKey) return ctl.showFeedback('请先填写 API Key 再测试大模型生成；不填 Key 时不调用大模型。', true);
        if (!saved.baseUrl || !saved.model) return ctl.showFeedback('请填写完整的模型名称与接口地址 (Base URL)。', true);

        ui.testBtn.disabled = true;
        ui.testBtn.textContent = '生成中...';
        ctl.showFeedback('正在请求模型生成试写评语...');
        try {
          const sample = await LLMClient.generate(saved, {
            kind: 'teacher_eval',
            courseName: '高等数学',
            teacherName: '陈老师',
            questionPrompt: '请对本课程教学或任课教师提出评价与建议',
          }, [], 120);
          ctl.showFeedback(`生成成功：${sample}`);
        } catch (e) {
          ctl.showFeedback(`测试失败：${e?.message || String(e)}`, true);
        } finally {
          ui.testBtn.disabled = false;
          ui.testBtn.textContent = '测试生成';
        }
      });

      ui.startBtn.addEventListener('click', () => {
        if (RunState.isRunning()) {
          RunState.set('idle');
          RunState.setDetail('');
          RunState.clearCourseCache();
          ctl.renderState('idle');
          return;
        }
        const active = ctl.saveForm();
        const tShort = THINKING_LEVELS[active.thinkingLevel].shortLabel;
        const desc = Settings.isAIReady(active)
          ? `大模型生成（${active.model} · ${tShort}，${active.usePresets ? '失败回退预设' : '失败保持留空'}）`
          : (active.usePresets ? `预设好评随机轮换（共 ${active.presets.length} 条，课程建议留空）` : '主观题全部留空（不填写任何评价文本框）');
        if (confirm(`请确保已切换到评教首页（任务分类列表页）！\n当前评语模式：${desc}\n\n点击“确定”开始自动评教。`)) {
          RunState.clearSessionCaches();
          RunState.set('running');
          RunState.setCount(0);
          RunState.setDetail('');
          RunState.keepAlive();
          ctl.renderState('running');
        }
      });
    }

    function mount() {
      const doc = DOM.doc();
      const cfg = Settings.load();
      const card = createPanelElement(doc, cfg);
      const ui = queryRefs(doc);

      const syncPresetsDim = () => { ui.presetsBox.style.opacity = ui.presetsEnabled.checked ? '1' : '0.5'; };
      const showFeedback = (msg, isErr = false) => {
        ui.feedback.style.display = 'block';
        ui.feedback.textContent = msg;
        ui.feedback.classList.toggle('is-err', isErr);
        card.scrollTop = card.scrollHeight;
      };
      const renderModeHint = (state) => {
        const detail = state === 'running' ? RunState.getDetail() : '';
        if (detail) { ui.modeHint.textContent = detail; ui.modeHint.style.color = '#1a7f5a'; return; }
        const c = Settings.load();
        if (Settings.isAIReady(c)) {
          const tShort = THINKING_LEVELS[Settings.resolveThinkingLevel(c)].shortLabel;
          ui.modeHint.textContent = `评语：${c.usePresets ? 'AI' : '仅 AI'} · ${c.model}（${tShort}）`;
          ui.modeHint.style.color = '#1a7f5a';
        } else if (!c.usePresets) {
          ui.modeHint.textContent = '评语：主观题全部留空';
          ui.modeHint.style.color = '#6b7280';
        } else if (c.useAI && !c.apiKey) {
          ui.modeHint.textContent = `评语：未填 Key，自动用预设 (${c.presets.length} 条)`;
          ui.modeHint.style.color = '#9a6700';
        } else {
          ui.modeHint.textContent = `评语：预设好评轮换 (${c.presets.length} 条)`;
          ui.modeHint.style.color = '#6b7280';
        }
      };
      const renderState = (state) => {
        const count = RunState.getCount();
        ui.startBtn.textContent = state === 'running' ? '停止评教' : '开始评教';
        ui.startBtn.classList.toggle('is-stop', state === 'running');
        if (state === 'running') {
          ui.status.textContent = `自动评教进行中... (已完成: ${count})`;
          ui.status.style.color = '#1a7f5a';
        } else if (state === 'completed') {
          ui.status.textContent = `评教已完成！共 ${count} 门。`;
          ui.status.style.color = '#1a7f5a';
        } else {
          ui.status.textContent = '等待开始...';
          ui.status.style.color = '#4b5563';
        }
        renderModeHint(state);
      };
      const saveForm = () => {
        const saved = Settings.save({
          useAI: ui.aiEnabled.checked,
          usePresets: ui.presetsEnabled.checked,
          provider: ui.provider.value,
          apiKey: ui.apiKey.value.trim(),
          model: ui.model.value.trim(),
          thinkingLevel: ui.thinking.value,
          baseUrl: ui.baseUrl.value.trim(),
          presets: Settings.parsePresets(ui.presetsInput.value),
        });
        Storage.setJSON(KEYS.presetBag, []);
        renderModeHint(RunState.get());
        return saved;
      };

      ui.aiEnabled.checked = cfg.useAI;
      ui.presetsEnabled.checked = cfg.usePresets;
      ui.provider.value = cfg.provider;
      ui.apiKey.value = cfg.apiKey;
      ui.model.value = cfg.model;
      ui.thinking.value = cfg.thinkingLevel;
      ui.baseUrl.value = cfg.baseUrl;
      ui.presetsInput.value = cfg.presets.join('\n');
      syncPresetsDim();

      bindEvents(doc, card, ui, cfg, { syncPresetsDim, showFeedback, renderState, saveForm });
      startWatchdog(renderState);
      renderState(RunState.get());
    }

    return { mount };
  })();

  /* ========================================================================
   * 9. 统一入口
   * ======================================================================== */

  const win = DOM.win();
  if (win.self === win.top) {
    const doc = DOM.doc();
    if (!doc.documentElement.dataset.autoEvalLoaded) {
      doc.documentElement.dataset.autoEvalLoaded = 'true';
      FloatingPanel.mount();
    }
  } else {
    setInterval(() => PageRunner.tick(), CONFIG.checkInterval);
  }
})();
