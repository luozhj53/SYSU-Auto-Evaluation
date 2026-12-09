// ==UserScript==
// @name               中大自动评教
// @name:en            SYSU Auto Evaluation
// @name:zh            中大自动评教
// @namespace          https://github.com/luozhj53/sysu-auto-evaluation
// @version            1.4.2
// @description        中山大学评教系统学生自动评教脚本（客观题默认全好评、主观题默认留空，可选配置 API Key 由大模型生成教师评价与课程建议）
// @description:en     Automatic Script for Student Evaluation from Academic Affairs System of Sun Yat-sen University (Optional API Key for LLM teacher comments and course suggestions)
// @description:zh     中山大学评教系统学生自动评教脚本（客观题默认全好评、主观题默认留空，可选配置 API Key 由大模型生成教师评价与课程建议）
// @description:zh-cn  中山大学评教系统学生自动评教脚本（客观题默认全好评、主观题默认留空，可选配置 API Key 由大模型生成教师评价与课程建议）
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
    currentCourse: 'auto_eval_current_course',
  };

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
    provider: 'deepseek',
    apiKey: '',
    baseUrl: LLM_PROVIDERS.deepseek.baseUrl,
    model: LLM_PROVIDERS.deepseek.model,
    thinkingLevel: 'off',
    theme: 'light',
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
    resolveThinkingLevel(cfg) {
      const lv = cfg && cfg.thinkingLevel;
      return THINKING_LEVELS[lv] ? lv : DEFAULT_COMMENT_CONFIG.thinkingLevel;
    },
    resolveTheme: (cfg) => (cfg && cfg.theme === 'dark' ? 'dark' : 'light'),
    load() {
      const merged = Object.assign({}, DEFAULT_COMMENT_CONFIG, Storage.getJSON(KEYS.commentCfg, null) || {});
      merged.provider = LLM_PROVIDERS[merged.provider] ? merged.provider : 'custom';
      merged.useAI = Boolean(merged.useAI);
      merged.apiKey = typeof merged.apiKey === 'string' ? merged.apiKey.trim() : '';
      merged.baseUrl = typeof merged.baseUrl === 'string' ? merged.baseUrl.trim() : '';
      merged.model = typeof merged.model === 'string' ? merged.model.trim() : '';
      merged.thinkingLevel = this.resolveThinkingLevel(merged);
      merged.theme = this.resolveTheme(merged);
      return merged;
    },
    save(partial) {
      const next = Object.assign({}, this.load(), partial || {});
      next.thinkingLevel = this.resolveThinkingLevel(next);
      next.theme = this.resolveTheme(next);
      Storage.setJSON(KEYS.commentCfg, next);
      return next;
    },
    isAIReady(cfg) {
      const c = cfg || this.load();
      return Boolean(c.useAI && c.apiKey && c.baseUrl && c.model);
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
    // 剔除极易作介词/动词直接接在“老师”前的字（如“和/向/从/连/爱”等），避免误伤正常语句；补充常见简写及粤桂姓氏
    const SINGLE_SURNAMES = new Set('赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅付皮卞齐康伍余元卜顾孟平黄穆萧肖尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆荣翁荀羊惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰鄂索咸籍赖卓蔺屠蒙池乔阴胥能苍双闻党翟谭贡劳逄姬申扶堵冉宰郦雍璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎闫充慕茹习宦艾鱼容古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷辛阚那简饶空曾毋沙乜鞠须丰巢关蒯相查后荆红游竺权逯盖益桓冼覃麦邝涂招区'.split(''));
    const NON_NAME_RE = /(?:评价|建议|希望|意见|期望|改进|课程|得分|分数|简答|问答|填空|单选|多选|判断|输入|填写|内容|提交|取消|说明|其他|备注|总体|整体|教学|老师|教师|教授|讲师|助教|学生|班级|学院|院系|专业|题目|问题|必填|选填|字数|清空|确定|返回|任务|列表|首页|全部|信息|详情|成绩|考核|作业|实验|实践|理论|课堂|互动|收获|满意|同意|一般|良好|优秀|是否|暂无|无意见|无建议)/;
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

    function matchKnownName(text, knownNames) {
      const s = String(text || '').replace(/\s+/g, ' ').trim();
      if (!s || !Array.isArray(knownNames) || !knownNames.length) return '';
      const sorted = knownNames.map(n => String(n || '').trim()).filter(n => n.length >= 2).sort((a, b) => b.length - a.length);
      for (const name of sorted) {
        if (s.includes(name)) return name;
        const info = parseIdentity(name);
        if (info && info.core.length >= 2 && s.includes(info.core)) return name;
      }
      return '';
    }

    function extractStandaloneName(text) {
      let s = String(text || '').replace(/\s+/g, ' ').trim();
      if (!s || s.length > 32) return '';
      s = s.replace(/^(?:[(（]?\d+[)）]?[、.．:：\s]+)+/, '')
        .replace(/[(（][^()（）]{1,18}[)）]\s*$/, '')
        .replace(/[：:]\s*$/, '')
        .trim();
      if (!s || NON_NAME_RE.test(s)) return '';
      if (/^[\u4e00-\u9fa5]{2,4}$/.test(s)) {
        return (COMPOUND_RE.test(s.slice(0, 2)) || SINGLE_SURNAMES.has(s.slice(0, 1))) ? s : '';
      }
      if (/^[\u4e00-\u9fa5]{2,8}[·•.][\u4e00-\u9fa5]{2,8}$/.test(s)) return s;
      if (/^[A-Z][a-z]+(?:\s+[A-Z][a-z.'-]+){1,2}$/.test(s) && !/^(?:Submit|Input|Comment|Note|Teacher|Course|Question|Answer)\b/i.test(s)) {
        return s;
      }
      return '';
    }

    function isSameTeacher(a, b) {
      const ia = parseIdentity(a);
      const ib = parseIdentity(b);
      return Boolean(ia && ib && (ia.core === ib.core || ia.raw === ib.raw));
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

    return { parseIdentity, extractFromText, matchKnownName, extractStandaloneName, isSameTeacher, splitNames, anonymizeHistory, enforceConsistency };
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
          if (el.querySelector('textarea, input, select, .ivu-radio-group, .ivu-slider, .tox-tinymce')) continue;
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

    function resolveLocalTeacher(texts, knownTeachers) {
      for (const t of texts) {
        const labeled = TeacherGuard.extractFromText(t);
        if (labeled) return labeled;
      }
      if (knownTeachers.length) {
        for (const t of texts) {
          const matched = TeacherGuard.matchKnownName(t, knownTeachers);
          if (matched) return matched;
        }
      }
      for (const t of texts) {
        const bare = TeacherGuard.extractStandaloneName(t);
        if (bare) return bare;
      }
      return '';
    }

    function extractGroupHeading(localBlock, doc) {
      const META_HEADER_RE = /^(?:课程名称|课程名|评价课程|任课教师|教师姓名|学年学期|被评对象)[：:]/;
      const isQuestionStem = (t) => Boolean(
        t && t.length <= 120
        && !META_HEADER_RE.test(t)
        && !TeacherGuard.extractStandaloneName(t)
        && /(?:课程|教师|老师|希望|建议|意见|评价|简答|^\d+[、.．)])/.test(t)
      );

      let cur = localBlock?.parentElement;
      for (let d = 0; d < 3 && cur && cur !== doc.body; d++) {
        // 先找当前题组容器自身的标题子节点（如平铺结构中的 .q-title），再向外回溯前置兄弟，避免误抓外部页头
        for (const lbl of cur.querySelectorAll(':scope > .ivu-form-item-label, :scope > label, :scope > h2, :scope > h3, :scope > h4, :scope > [class*="title"], :scope > div:first-child, :scope > p:first-child')) {
          if (!DOM.isVisible(lbl) || lbl.contains(localBlock) || lbl.closest('.tox-tinymce') || countVisibleEditors(lbl, doc) > 0) continue;
          if (lbl.querySelector('.ivu-radio-group, .ivu-slider, input, select, table')) continue;
          const t = (lbl.textContent || '').replace(/\s+/g, ' ').trim();
          if (isQuestionStem(t)) return t;
        }
        let sib = cur.previousElementSibling;
        for (let k = 0; k < 2 && sib; k++) {
          if (countVisibleEditors(sib, doc) > 0) break;
          if (DOM.isVisible(sib) && !sib.closest('.tox-tinymce') && !sib.querySelector('.ivu-radio-group, .ivu-slider, input, select, table')) {
            const st = (sib.textContent || '').replace(/\s+/g, ' ').trim();
            if (isQuestionStem(st)) return st;
          }
          sib = sib.previousElementSibling;
        }
        cur = cur.parentElement;
      }
      return '';
    }

    function extractEditorMeta(target, doc, knownTeachers) {
      const anchor = target.anchorEl;
      const ta = target.textarea;
      const prompts = [];
      const direct = anchor.closest('.ivu-form-item, tr, li, .question-item, .topic-item, .dft-ms-item, .dft-question');
      if (direct && countVisibleEditors(direct, doc) <= 1) {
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

      // 优先从当前编辑框自身的局部文案识别教师名（支持“杜善重”等无前后缀纯姓名，彻底不受外部列表顺序干扰）
      const localTexts = [];
      for (const t of prompts.concat(sections)) {
        if (t && !localTexts.includes(t)) localTexts.push(t);
      }
      const localTeacher = blockTeacher
        || siblingTeacher
        || (localBlock !== anchor ? extractAdjacentValue(localBlock, TEACHER_KEY_RE) : '')
        || resolveLocalTeacher(localTexts, knownTeachers);

      let questionPrompt = (prompts.find(Boolean) || '').slice(0, 120);
      const sectionList = sections.slice();
      // 若直接题干为空、仅为通用占位符或仅为教师纯姓名（如“杜善重”），补抓共享父题干（如“6、我对任课教师的希望或建议：（简答题）”）
      const promptIsBareName = Boolean(questionPrompt && localTeacher && TeacherGuard.isSameTeacher(questionPrompt, localTeacher));
      const promptIsGeneric = Boolean(questionPrompt && /^(?:请|在这里)(?:输入|填写)/.test(questionPrompt));
      if (!questionPrompt || promptIsBareName || promptIsGeneric) {
        const nonNameSection = sectionList.find(s => !TeacherGuard.isSameTeacher(s, localTeacher) && !TeacherGuard.extractStandaloneName(s));
        const groupHeading = nonNameSection || extractGroupHeading(localBlock, doc);
        if (groupHeading) {
          questionPrompt = groupHeading.slice(0, 120);
          if (!sectionList.includes(groupHeading)) sectionList.unshift(groupHeading);
        }
      }
      const sectionHeader = sectionList.filter(s => s !== questionPrompt).slice(0, 2).join(' | ').slice(0, 140);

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
      const knownTeachers = TeacherGuard.splitNames(pageCtx.teacherName);
      const items = emptyEditors.map(ed => extractEditorMeta(ed, doc, knownTeachers));
      const STRONG_COURSE_RE = /(?:课程(?![的]?[教老]师).{0,8}(?:希望|建议|意见|期望|改进|展望|评价)|课程意见|课程建议|课程期望|课程改进|课程评价)/;
      const STRONG_TEACHER_RE = /(?:评价老师|评价教师|教师评价|对.{0,8}(?:老师|教师)|(?:老师|教师).{0,8}(?:评价|亮点|方面|意见|建议|印象|优点)|任课教师|授课教师|师德)/;

      items.forEach(item => {
        const prompt = item.questionPrompt;
        const section = item.sectionHeader;
        const combined = `${prompt} ${section}`.trim();
        const mentionsTeacher = /(?:老师|教师|教授|副教授|讲师|授课|讲课)/.test(combined);
        let cScore = 0;
        let tScore = 0;

        if (STRONG_COURSE_RE.test(prompt)) cScore += 5;
        else if (STRONG_COURSE_RE.test(section)) cScore += 4;
        if (/(?:希望[与和或]建议|意见[与和或]建议)/.test(combined) && !mentionsTeacher) cScore += 5;

        if (/课程/.test(combined) && /(?:希望|建议|意见|期望|改进|展望|评价|感想|看法)/.test(combined)) cScore += 3;
        if (/(?:希望|建议|意见|期望)/.test(combined) && !mentionsTeacher) cScore += 1;

        if (STRONG_TEACHER_RE.test(prompt)) tScore += 5;
        else if (STRONG_TEACHER_RE.test(section) && !STRONG_COURSE_RE.test(prompt)) tScore += 4;

        if (mentionsTeacher || Boolean(item.localTeacherName)) tScore += 3;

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

      // 为各“评价老师”填空绑定准确教师名：严格以局部 DOM 为准，严禁多教师场景按外部列表顺序盲配
      const teacherItems = items.filter(it => it.kind === 'teacher_eval');
      const hasLocal = teacherItems.some(it => Boolean(it.localTeacherName));
      const pageTeachers = (pageCtx.teacherFromDom || !hasLocal) ? knownTeachers : [];

      teacherItems.forEach(item => {
        if (item.localTeacherName) item.resolvedTeacherName = item.localTeacherName;
      });

      const unresolved = teacherItems.filter(it => !it.resolvedTeacherName);
      if (unresolved.length === 1) {
        if (teacherItems.length === 1 && pageTeachers.length === 1) {
          unresolved[0].resolvedTeacherName = pageTeachers[0];
        } else if (knownTeachers.length) {
          // 排除已局部命中的教师后仅余唯一候选时，按集合排除法安全补齐（与外部顺序无关）
          const remaining = knownTeachers.filter(name => !teacherItems.some(it => TeacherGuard.isSameTeacher(it.resolvedTeacherName, name)));
          if (remaining.length === 1) unresolved[0].resolvedTeacherName = remaining[0];
        }
      }

      return items;
    }

    async function fillCourseSuggestion(item, cfg, pageCtx, recent) {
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

    async function fillTeacherEval(item, step, cfg, pageCtx, recent) {
      const teacherTag = item.resolvedTeacherName ? ` · ${item.resolvedTeacherName}` : '';
      RunState.setDetail(`AI 生成教师评语 (${step.index}/${step.total})${teacherTag}...`);
      RunState.keepAlive();
      try {
        const comment = await LLMClient.generate(cfg, {
          kind: 'teacher_eval',
          courseName: pageCtx.courseName,
          teacherName: item.resolvedTeacherName,
          questionPrompt: item.questionPrompt,
          focusHint: step.focusHint,
        }, recent, item.maxLength);
        DOM.setEditorValue(item.target, comment);
        if (item.resolvedTeacherName) RunState.pushSeenTeacher(item.resolvedTeacherName);
        recent.push(comment);
        RunState.pushRecentComment(comment);
        RunState.setDetail(`AI 教师评语已填入 (${step.index}/${step.total})`);
        return true;
      } catch (e) {
        console.warn(`[AutoEval] AI 教师评语失败${teacherTag}，保持留空:`, e);
        RunState.setDetail('AI 异常，已保持留空');
        return false;
      } finally {
        RunState.keepAlive();
      }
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
      if (!Settings.isAIReady(cfg)) {
        console.log('[AutoEval] 未启用大模型或未配置 API Key，所有主观简答题均保持留空。');
        RunState.setDetail('主观题保持留空');
        return 0;
      }

      const pageCtx = extractPageContext(doc);
      const recent = RunState.getRecentComments();
      const items = classifyEditors(emptyEditors, pageCtx, doc);
      console.log('[AutoEval] 识别到空白主观题:', items.map(it => `${it.target.type}:${it.kind}(${it.questionPrompt.slice(0, 24)})`).join(' | '));

      const focusOrder = shuffle(TEACHER_FOCUS_HINTS);
      const teacherTotal = items.filter(it => it.kind === 'teacher_eval').length;
      let teacherIdx = 0;
      let filledCount = 0;
      let aiCallCount = 0;

      for (const item of items) {
        if (!RunState.isRunning()) break;
        if (aiCallCount > 0) await sleep(350);
        aiCallCount++;

        if (item.kind === 'course_suggestion') {
          if (await fillCourseSuggestion(item, cfg, pageCtx, recent)) filledCount++;
        } else {
          teacherIdx++;
          const step = { index: teacherIdx, total: teacherTotal, focusHint: focusOrder[(teacherIdx - 1) % focusOrder.length] };
          if (await fillTeacherEval(item, step, cfg, pageCtx, recent)) filledCount++;
        }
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
    const ICON_SUN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
    const ICON_MOON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

    const STYLE_CSS = `
      #auto-eval-panel { --ae-bg: #fff; --ae-surface: #f6f9f7; --ae-input-bg: #fff; --ae-border: #d5e2dc; --ae-border-subtle: #e7eeea; --ae-input-border: #d1ddd7; --ae-text: #1f2937; --ae-text-muted: #4b5563; --ae-text-dim: #6b7280; --ae-accent: #1a7f5a; --ae-accent-text: #1a7f5a; --ae-warn-text: #9a6700; --ae-shadow: 0 8px 28px rgba(15,35,25,.12); --ae-fb-bg: #f4f8f6; --ae-fb-border: #d7e7df; --ae-fb-text: #1f513d; --ae-err-bg: #fdf3f2; --ae-err-border: #f2c8c5; --ae-err-text: #9f2c24; --ae-seg-bg: #eef3f0; --ae-seg-active: #fff; --ae-seg-icon: #7d8b85; --ae-seg-active-icon: #1a7f5a; color-scheme: light; position: fixed; top: 20px; right: 20px; z-index: 99999; width: 256px; max-height: calc(100vh - 40px); overflow-y: auto; background: var(--ae-bg); border: 1px solid var(--ae-border); border-radius: 12px; box-shadow: var(--ae-shadow); padding: 14px 16px; box-sizing: border-box; color: var(--ae-text); font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif; transition: width .2s ease, background-color .18s ease, border-color .18s ease, color .18s ease; }
      #auto-eval-panel.is-dark { --ae-bg: #161b19; --ae-surface: #1e2623; --ae-input-bg: #111614; --ae-border: #2a3631; --ae-border-subtle: #24302b; --ae-input-border: #2f3d37; --ae-text: #e6ece9; --ae-text-muted: #b6c2bc; --ae-text-dim: #8a9992; --ae-accent: #1f8f66; --ae-accent-text: #4ac495; --ae-warn-text: #e0b055; --ae-shadow: 0 10px 30px rgba(0,0,0,.45); --ae-fb-bg: #1a2823; --ae-fb-border: #29463b; --ae-fb-text: #9bd9be; --ae-err-bg: #2c1b1a; --ae-err-border: #592e2b; --ae-err-text: #f3a6a0; --ae-seg-bg: #212a26; --ae-seg-active: #2e3b35; --ae-seg-icon: #7a8a83; --ae-seg-active-icon: #e6ece9; color-scheme: dark; }
      #auto-eval-panel.is-open { width: 312px; }
      #auto-eval-panel.is-mini { width: 172px; }
      #auto-eval-panel * { box-sizing: border-box; font-family: inherit; }
      #auto-eval-panel .ae-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 10px; }
      #auto-eval-panel.is-mini .ae-head { margin-bottom: 0; }
      #auto-eval-panel .ae-drag { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 0; font-size: 15px; font-weight: 600; color: var(--ae-accent-text); cursor: move; user-select: none; white-space: nowrap; }
      #auto-eval-panel .ae-dot { width: 8px; height: 8px; flex-shrink: 0; border-radius: 50%; background: var(--ae-accent); display: inline-block; }
      #auto-eval-panel .ae-head-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
      #auto-eval-panel .ae-theme-switch { display: inline-flex; align-items: center; gap: 1px; padding: 2px; border-radius: 7px; background: var(--ae-seg-bg); }
      #auto-eval-panel.is-mini .ae-theme-switch { display: none; }
      #auto-eval-panel .ae-theme-btn { width: 22px; height: 22px; padding: 0; margin: 0; border: none; border-radius: 5px; background: transparent; color: var(--ae-seg-icon); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: background-color .15s, color .15s; }
      #auto-eval-panel .ae-theme-btn:hover { color: var(--ae-text); }
      #auto-eval-panel .ae-theme-btn.is-active { background: var(--ae-seg-active); color: var(--ae-seg-active-icon); box-shadow: 0 1px 2px rgba(0,0,0,.08); }
      #auto-eval-panel .ae-mini-btn { background: transparent; border: none; font-size: 16px; line-height: 1; padding: 2px 5px; cursor: pointer; color: var(--ae-text-dim); user-select: none; border-radius: 4px; }
      #auto-eval-panel .ae-mini-btn:hover { color: var(--ae-text); }
      #auto-eval-panel .ae-status { font-size: 13px; color: var(--ae-text-muted); text-align: center; margin-bottom: 4px; line-height: 1.4; }
      #auto-eval-panel .ae-status.is-accent { color: var(--ae-accent-text); }
      #auto-eval-panel .ae-hint { font-size: 11px; color: var(--ae-text-dim); text-align: center; margin-bottom: 12px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #auto-eval-panel .ae-hint.is-accent { color: var(--ae-accent-text); }
      #auto-eval-panel .ae-hint.is-warn { color: var(--ae-warn-text); }
      #auto-eval-panel .ae-btn-primary { width: 100%; padding: 9px 0; background: var(--ae-accent); color: #fff; border: none; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; user-select: none; transition: background .15s; }
      #auto-eval-panel .ae-btn-primary.is-stop { background: #c93b32; }
      #auto-eval-panel .ae-btn-toggle { width: 100%; margin-top: 8px; padding: 6px 8px; background: var(--ae-surface); color: var(--ae-text); border: 1px solid var(--ae-border-subtle); border-radius: 7px; font-size: 12px; cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-drawer { display: none; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--ae-border-subtle); font-size: 12px; color: var(--ae-text-muted); }
      #auto-eval-panel.is-open .ae-drawer { display: block; }
      #auto-eval-panel.is-mini .ae-body { display: none; }
      #auto-eval-panel .ae-check { display: flex; align-items: center; gap: 6px; font-weight: 600; color: var(--ae-text); cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-check input { margin: 0; accent-color: var(--ae-accent); cursor: pointer; }
      #auto-eval-panel .ae-field { margin-bottom: 7px; }
      #auto-eval-panel .ae-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 3px; }
      #auto-eval-panel .ae-label { color: var(--ae-text-dim); margin-bottom: 3px; }
      #auto-eval-panel .ae-label-inline { color: var(--ae-text-dim); }
      #auto-eval-panel .ae-link-btn { background: none; border: none; color: var(--ae-accent-text); font-size: 11px; padding: 0; margin: 0; cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-input { width: 100%; height: 30px; margin: 0; padding: 4px 8px; border: 1px solid var(--ae-input-border); border-radius: 6px; font-size: 12px; color: var(--ae-text); background: var(--ae-input-bg); }
      #auto-eval-panel .ae-caption { font-size: 11px; color: var(--ae-text-dim); margin-top: 4px; line-height: 1.45; }
      #auto-eval-panel .ae-actions { display: flex; gap: 8px; margin-top: 10px; }
      #auto-eval-panel .ae-btn-outline { flex: 1; padding: 6px 0; background: transparent; color: var(--ae-accent-text); border: 1px solid var(--ae-accent); border-radius: 6px; font-size: 12px; cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-btn-solid { flex: 1; padding: 6px 0; background: var(--ae-accent); color: #fff; border: 1px solid var(--ae-accent); border-radius: 6px; font-size: 12px; font-weight: 500; cursor: pointer; user-select: none; }
      #auto-eval-panel .ae-feedback { display: none; margin-top: 8px; padding: 7px 8px; border-radius: 6px; font-size: 11px; line-height: 1.45; word-break: break-word; border: 1px solid var(--ae-fb-border); background: var(--ae-fb-bg); color: var(--ae-fb-text); }
      #auto-eval-panel .ae-feedback.is-err { background: var(--ae-err-bg); border-color: var(--ae-err-border); color: var(--ae-err-text); }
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
          <div class="ae-head-actions">
            <div class="ae-theme-switch" role="group" aria-label="浅色/深色主题切换">
              <button id="eval-theme-light" class="ae-theme-btn" type="button" title="白色模式" aria-label="切换白色模式">${ICON_SUN}</button>
              <button id="eval-theme-dark" class="ae-theme-btn" type="button" title="黑色模式" aria-label="切换黑色模式">${ICON_MOON}</button>
            </div>
            <button id="eval-minimize-btn" class="ae-mini-btn" type="button" title="最小化">−</button>
          </div>
        </div>
        <div class="ae-body">
          <div id="eval-status" class="ae-status">等待开始...</div>
          <div id="eval-mode-hint" class="ae-hint"></div>
          <button id="eval-start-btn" class="ae-btn-primary" type="button">开始评教</button>
          <button id="eval-settings-toggle" class="ae-btn-toggle" type="button">AI 评语设置 ▾</button>

          <div id="eval-settings-drawer" class="ae-drawer">
            <label class="ae-check ae-field">
              <input id="eval-ai-enabled" type="checkbox" />
              <span>启用大模型填写主观题（可选）</span>
            </label>
            <div class="ae-field">
              <div class="ae-label">模型服务商</div>
              <select id="eval-ai-provider" class="ae-input">${buildOptions(LLM_PROVIDERS, cfg.provider, p => p.name)}</select>
            </div>
            <div class="ae-field">
              <div class="ae-row">
                <span class="ae-label-inline">API Key（留空则主观题保持留空）</span>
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
            <div class="ae-caption">开启并配置 API Key 后将自动生成教师评价与正面课程建议；未配置或请求异常时所有主观题保持留空。</div>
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
        themeLightBtn: $('eval-theme-light'),
        themeDarkBtn: $('eval-theme-dark'),
        toggleBtn: $('eval-settings-toggle'),
        aiEnabled: $('eval-ai-enabled'),
        provider: $('eval-ai-provider'),
        apiKey: $('eval-ai-key'),
        keyVis: $('eval-key-visibility'),
        model: $('eval-ai-model'),
        thinking: $('eval-ai-thinking'),
        baseUrl: $('eval-ai-baseurl'),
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

      ui.themeLightBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ctl.applyTheme('light', true);
      });
      ui.themeDarkBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ctl.applyTheme('dark', true);
      });
      ui.miniBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ui.miniBtn.textContent = card.classList.toggle('is-mini') ? '+' : '−';
      });
      ui.toggleBtn.addEventListener('click', () => {
        ui.toggleBtn.textContent = card.classList.toggle('is-open') ? '收起 AI 设置 ▴' : 'AI 评语设置 ▾';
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

      ui.saveBtn.addEventListener('click', () => {
        const saved = ctl.saveForm();
        if (Settings.isAIReady(saved)) {
          const tShort = THINKING_LEVELS[saved.thinkingLevel].shortLabel;
          ctl.showFeedback(`已保存：将使用 ${saved.model}（${tShort}）生成教师评价与课程建议，异常时保持留空。`);
        } else if (saved.useAI && !saved.apiKey) {
          ctl.showFeedback('已保存：尚未填写 API Key，所有主观题将保持留空。');
        } else {
          ctl.showFeedback('已保存：未启用大模型，所有主观题将保持留空。');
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
          ? `大模型生成（${active.model} · ${tShort}，失败保持留空）`
          : '主观题全部留空（未配置或未启用 API Key）';
        if (confirm(`请确保已切换到评教首页（任务分类列表页）！\n当前主观题模式：${desc}\n\n点击“确定”开始自动评教。`)) {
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

      const applyTheme = (theme, persist = false) => {
        const isDark = theme === 'dark';
        card.classList.toggle('is-dark', isDark);
        ui.themeLightBtn.classList.toggle('is-active', !isDark);
        ui.themeDarkBtn.classList.toggle('is-active', isDark);
        ui.themeLightBtn.setAttribute('aria-pressed', String(!isDark));
        ui.themeDarkBtn.setAttribute('aria-pressed', String(isDark));
        if (persist) Settings.save({ theme: isDark ? 'dark' : 'light' });
      };
      const showFeedback = (msg, isErr = false) => {
        ui.feedback.style.display = 'block';
        ui.feedback.textContent = msg;
        ui.feedback.classList.toggle('is-err', isErr);
        card.scrollTop = card.scrollHeight;
      };
      const renderModeHint = (state) => {
        const detail = state === 'running' ? RunState.getDetail() : '';
        ui.modeHint.classList.remove('is-accent', 'is-warn');
        if (detail) { ui.modeHint.textContent = detail; ui.modeHint.classList.add('is-accent'); return; }
        const c = Settings.load();
        if (Settings.isAIReady(c)) {
          const tShort = THINKING_LEVELS[Settings.resolveThinkingLevel(c)].shortLabel;
          ui.modeHint.textContent = `主观题：AI · ${c.model}（${tShort}）`;
          ui.modeHint.classList.add('is-accent');
        } else if (c.useAI && !c.apiKey) {
          ui.modeHint.textContent = '主观题：未填 Key，保持留空';
          ui.modeHint.classList.add('is-warn');
        } else {
          ui.modeHint.textContent = '主观题：默认留空';
        }
      };
      const renderState = (state) => {
        const count = RunState.getCount();
        ui.startBtn.textContent = state === 'running' ? '停止评教' : '开始评教';
        ui.startBtn.classList.toggle('is-stop', state === 'running');
        ui.status.classList.toggle('is-accent', state === 'running' || state === 'completed');
        if (state === 'running') {
          ui.status.textContent = `自动评教进行中... (已完成: ${count})`;
        } else if (state === 'completed') {
          ui.status.textContent = `评教已完成！共 ${count} 门。`;
        } else {
          ui.status.textContent = '等待开始...';
        }
        renderModeHint(state);
      };
      const saveForm = () => {
        const saved = Settings.save({
          useAI: ui.aiEnabled.checked,
          provider: ui.provider.value,
          apiKey: ui.apiKey.value.trim(),
          model: ui.model.value.trim(),
          thinkingLevel: ui.thinking.value,
          baseUrl: ui.baseUrl.value.trim(),
        });
        renderModeHint(RunState.get());
        return saved;
      };

      ui.aiEnabled.checked = cfg.useAI;
      ui.provider.value = cfg.provider;
      ui.apiKey.value = cfg.apiKey;
      ui.model.value = cfg.model;
      ui.thinking.value = cfg.thinkingLevel;
      ui.baseUrl.value = cfg.baseUrl;
      applyTheme(cfg.theme, false);

      bindEvents(doc, card, ui, cfg, { applyTheme, showFeedback, renderState, saveForm });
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
