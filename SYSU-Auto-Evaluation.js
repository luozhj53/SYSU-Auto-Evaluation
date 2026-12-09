// ==UserScript==
// @name               中大自动评教
// @name:en            SYSU Auto Evaluation
// @name:zh            中大自动评教
// @namespace          https://github.com/luozhj53/sysu-auto-evaluation
// @version            1.2.2
// @description        中山大学评教系统学生自动评教脚本（支持预设好评轮换与可选大模型生成独特简短评语）
// @description:en     Automatic Script for Student Evaluation from Academic Affairs System of Sun Yat-sen University (Supports preset praise rotation and optional LLM comment generation)
// @description:zh     中山大学评教系统学生自动评教脚本（支持预设好评轮换与可选大模型生成独特简短评语）
// @description:zh-cn  中山大学评教系统学生自动评教脚本（支持预设好评轮换与可选大模型生成独特简短评语）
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

const CONFIG = {
  delay: 1500,           // 操作间延迟 (ms)
  pageLoadDelay: 3000,   // 页面加载延迟 (ms)
  sliderValue: 100,      // 滑动条分值 (0-100)
  checkInterval: 1000,   // 状态检查轮询间隔 (ms)
  timeoutLimit: 30000,   // 无响应超时限制 (30 秒)
  llmTimeout: 25000,     // 大模型单次请求超时 (25 秒，兼容深度思考模型)
};

const STATE_KEY = 'auto_eval_state';
const COMPLETED_COUNT_KEY = 'auto_eval_completed_count';
const LAST_ACTION_TIME_KEY = 'auto_eval_last_action_time';
const STATUS_DETAIL_KEY = 'auto_eval_status_detail';
const COMMENT_CONFIG_KEY = 'auto_eval_comment_config';
const RECENT_COMMENTS_KEY = 'auto_eval_recent_comments';
const RECENT_TEACHERS_KEY = 'auto_eval_recent_teachers';
const PRESET_BAG_KEY = 'auto_eval_preset_bag';
const CURRENT_COURSE_KEY = 'auto_eval_current_course';

/**
 * 预设通用正向评语（适用于各类课程，默认自动不重复轮换，并作为 AI 异常时的兜底）
 */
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

/**
 * 常用大模型服务商预设（默认选用各家高性价比、响应快的主力模型，支持 OpenAI 与 Anthropic 协议）
 */
const LLM_PROVIDERS = {
  deepseek: {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-flash',
    apiFormat: 'openai',
  },
  anthropic: {
    name: 'Anthropic (Claude)',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-5-5',
    apiFormat: 'anthropic',
  },
  gemini: {
    name: 'Google Gemini (兼容接口)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-4-hydrogen',
    apiFormat: 'openai',
  },
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-6-luna',
    apiFormat: 'openai',
  },
  xiaomimimo: {
    name: '小米 MiMo (Xiaomi MiMo)',
    baseUrl: 'https://api.xiaomimimo.com/v1',
    model: 'mimo-v2.6-flash',
    apiFormat: 'openai',
  },
  qwen: {
    name: '阿里云百炼 (通义千问)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen3.8-flash',
    apiFormat: 'openai',
  },
  zhipu: {
    name: '智谱清言 (GLM)',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-5.3-flash',
    apiFormat: 'openai',
  },
  moonshot: {
    name: 'Moonshot (Kimi)',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'kimi-k3.1-pro',
    apiFormat: 'openai',
  },
  siliconflow: {
    name: '硅基流动 (SiliconFlow)',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V4.1-Flash',
    apiFormat: 'openai',
  },
  custom: {
    name: '自定义 (OpenAI / Anthropic 兼容)',
    baseUrl: '',
    model: '',
    apiFormat: 'auto',
  },
};

const THINKING_LEVELS = {
  off: {
    label: '关闭思考 · 极速省流',
    shortLabel: '极速',
    timeoutMs: 20000,
    maxTokens: 1024,
  },
  low: {
    label: '低思考 · 均衡推荐（低幻觉）',
    shortLabel: '低思考',
    timeoutMs: 25000,
    maxTokens: 1024,
  },
  medium: {
    label: '中思考 · 更低幻觉（稳妥）',
    shortLabel: '中思考',
    timeoutMs: 35000,
    maxTokens: 2048,
  },
  high: {
    label: '高思考 · 严谨（最低幻觉，较慢）',
    shortLabel: '高思考',
    timeoutMs: 50000,
    maxTokens: 4096,
  },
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

const LLM_FOCUS_HINTS = [
  '侧重课堂讲解清晰与逻辑条理',
  '侧重课堂氛围轻松与师生互动',
  '侧重老师备课用心与答疑耐心',
  '侧重课程带来的知识收获与启发',
  '侧重讲课节奏舒适与重难点把握',
  '侧重理论结合实例与良好学习体验',
];

const LLM_COURSE_SUGGESTION_HINTS = [
  '高度认可课程整体质量与知识体系，表达收获满满并希望这门好课一直保持这样高水准办下去',
  '赞赏课程内容充实生动、节奏舒适，表示学完非常有成就感，祝愿课程越办越好',
  '肯定课程设计用心、兼具深度与实用性，表示非常喜欢这门课，希望继续保持现有优良特色',
  '感谢课程带来的思维启发与扎实收获，表示这是一门很值得推荐的好课，期待课程越办越出色',
  '赞扬课程结构清晰、学习体验极佳，表示非常满意，希望今后继续保持这份高水准',
];

let backAttempts = 0;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 安全获取当前执行环境的 Window 和 Document (兼容沙箱及原生环境)
 */
function getPageWindow() {
  return (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;
}

function getPageDocument() {
  return getPageWindow().document;
}

/**
 * 跨子域及沙箱状态共享：使用 Tampermonkey 全局共享存储
 */
function setShareData(key, value) {
  if (typeof GM_setValue !== 'undefined') {
    GM_setValue(key, value);
  } else {
    // 兼容普通控制台调试
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      console.warn("Storage write failed:", e);
    }
  }
}

function getShareData(key) {
  if (typeof GM_getValue !== 'undefined') {
    return GM_getValue(key, null);
  } else {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }
}

/**
 * 更新最后活跃时间，防止超时停用
 */
function keepAlive() {
  setShareData(LAST_ACTION_TIME_KEY, Date.now().toString());
}

/**
 * 读写共享 JSON 数据
 */
function getShareJSON(key, fallback) {
  const raw = getShareData(key);
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function setShareJSON(key, obj) {
  try {
    setShareData(key, JSON.stringify(obj));
  } catch (e) {
    console.warn('[AutoEval] JSON 序列化失败:', e);
  }
}

function setStatusDetail(text) {
  setShareData(STATUS_DETAIL_KEY, text || '');
}

function getStatusDetail() {
  return getShareData(STATUS_DETAIL_KEY) || '';
}

/**
 * 解析并规范化评语配置
 */
function parsePresetLines(rawText) {
  if (!rawText) return DEFAULT_PRESET_PRAISES.slice();
  const lines = String(rawText)
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  return lines.length > 0 ? lines : DEFAULT_PRESET_PRAISES.slice();
}

function getCommentConfig() {
  const stored = getShareJSON(COMMENT_CONFIG_KEY, null);
  const merged = Object.assign({}, DEFAULT_COMMENT_CONFIG, stored || {});
  if (!LLM_PROVIDERS[merged.provider]) {
    merged.provider = 'custom';
  }
  merged.useAI = Boolean(merged.useAI);
  merged.usePresets = Boolean(merged.usePresets);
  merged.apiKey = typeof merged.apiKey === 'string' ? merged.apiKey.trim() : '';
  merged.baseUrl = typeof merged.baseUrl === 'string' ? merged.baseUrl.trim() : '';
  merged.model = typeof merged.model === 'string' ? merged.model.trim() : '';
  merged.thinkingLevel = THINKING_LEVELS[merged.thinkingLevel] ? merged.thinkingLevel : DEFAULT_COMMENT_CONFIG.thinkingLevel;
  if (!Array.isArray(merged.presets) || merged.presets.length === 0) {
    merged.presets = DEFAULT_PRESET_PRAISES.slice();
  } else {
    const cleaned = merged.presets.map(s => String(s || '').trim()).filter(Boolean);
    merged.presets = cleaned.length > 0 ? cleaned : DEFAULT_PRESET_PRAISES.slice();
  }
  return merged;
}

function saveCommentConfig(partial) {
  const next = Object.assign({}, getCommentConfig(), partial || {});
  if (Array.isArray(next.presets)) {
    const cleaned = next.presets.map(s => String(s || '').trim()).filter(Boolean);
    next.presets = cleaned.length > 0 ? cleaned : DEFAULT_PRESET_PRAISES.slice();
  } else {
    next.presets = DEFAULT_PRESET_PRAISES.slice();
  }
  setShareJSON(COMMENT_CONFIG_KEY, next);
  return next;
}

function isAIReady(cfg) {
  const c = cfg || getCommentConfig();
  return Boolean(c.useAI && c.apiKey && c.baseUrl && c.model);
}

/**
 * 按表单 maxlength 优雅截断文本
 */
function fitTextToMaxLength(text, maxLength) {
  const clean = String(text || '').trim();
  if (!maxLength || maxLength <= 0 || clean.length <= maxLength) {
    return clean;
  }
  const sliced = clean.slice(0, maxLength);
  const lastPunct = Math.max(
    sliced.lastIndexOf('。'),
    sliced.lastIndexOf('！'),
    sliced.lastIndexOf('，'),
    sliced.lastIndexOf('；')
  );
  if (lastPunct >= Math.floor(maxLength * 0.6)) {
    return sliced.slice(0, lastPunct + 1);
  }
  return sliced;
}

/**
 * 洗牌袋策略：从预设评语中随机抽取且避免短期重复
 */
function pickNextPresetPraise(presets, usedInPageSet, maxLength) {
  const pool = (Array.isArray(presets) && presets.length > 0) ? presets : DEFAULT_PRESET_PRAISES;
  let bag = getShareJSON(PRESET_BAG_KEY, []);
  if (!Array.isArray(bag)) bag = [];
  bag = bag.filter(idx => Number.isInteger(idx) && idx >= 0 && idx < pool.length);

  if (bag.length === 0) {
    bag = pool.map((_, idx) => idx);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = bag[i];
      bag[i] = bag[j];
      bag[j] = tmp;
    }
  }

  let pickPos = 0;
  if (usedInPageSet && usedInPageSet.size > 0 && pool.length > 1) {
    const nonDupPos = bag.findIndex(idx => !usedInPageSet.has(pool[idx]));
    if (nonDupPos !== -1) {
      pickPos = nonDupPos;
    }
  }

  const chosenIdx = bag.splice(pickPos, 1)[0];
  setShareJSON(PRESET_BAG_KEY, bag);
  return fitTextToMaxLength(pool[chosenIdx], maxLength);
}

/**
 * 规范化 OpenAI 兼容 Chat Completions 地址
 */
function normalizeChatCompletionsUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/chat\/completions$/i.test(trimmed)) {
    return trimmed;
  }
  if (/\/(v\d+|openai)$/i.test(trimmed)) {
    return trimmed + '/chat/completions';
  }
  return trimmed + '/v1/chat/completions';
}

/**
 * 规范化 Anthropic Messages API 地址
 */
function normalizeAnthropicMessagesUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/messages$/i.test(trimmed)) {
    return trimmed;
  }
  if (/\/v\d+$/i.test(trimmed)) {
    return trimmed + '/messages';
  }
  return trimmed + '/v1/messages';
}

/**
 * 判断本次请求应使用 Anthropic Messages 协议还是 OpenAI Chat Completions 协议
 */
function resolveApiFormat(cfg) {
  const rawUrl = String((cfg && cfg.baseUrl) || '').trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(rawUrl)) return 'openai';
  if (/\/messages$/i.test(rawUrl) || /\/anthropic$/i.test(rawUrl)) return 'anthropic';

  const providerMeta = cfg && LLM_PROVIDERS[cfg.provider];
  if (providerMeta && (providerMeta.apiFormat === 'anthropic' || providerMeta.apiFormat === 'openai')) {
    return providerMeta.apiFormat;
  }
  if (/api\.anthropic\.com/i.test(rawUrl)) return 'anthropic';
  return 'openai';
}

/**
 * 判断是否为 OpenAI 推理系列模型（需使用 max_completion_tokens 且省略 temperature）
 */
function isOpenAIReasoningModel(modelName) {
  const m = String(modelName || '').trim();
  return /^(?:openai\/)?(?:gpt-6|gpt-5|o1|o3|o4)(?:$|[.\-_])/i.test(m);
}

/**
 * 规范化用户选择的思考强度档位（off / low / medium / high）
 */
function resolveThinkingLevel(cfg) {
  const raw = cfg && cfg.thinkingLevel;
  return THINKING_LEVELS[raw] ? raw : DEFAULT_COMMENT_CONFIG.thinkingLevel;
}

/**
 * 按用户所选思考强度与服务商官方规范映射请求参数，兼顾低幻觉与零 400 报错
 */
function applyOptimalThinkingParams(body, cfg) {
  const model = String((cfg && cfg.model) || '').trim();
  const provider = (cfg && cfg.provider) || '';
  const baseUrl = String((cfg && cfg.baseUrl) || '').trim();
  const level = resolveThinkingLevel(cfg);
  const levelMeta = THINKING_LEVELS[level];

  if (isOpenAIReasoningModel(model)) {
    // OpenAI GPT-6 / GPT-5 / o 系列：须用 max_completion_tokens 且省略 temperature
    body.max_completion_tokens = levelMeta.maxTokens;
    if (level === 'off') {
      body.reasoning_effort = /gpt-6-luna/i.test(model) ? 'none' : 'low';
    } else {
      body.reasoning_effort = level; // low / medium / high
    }
    return;
  }

  // DeepSeek 官方接口：deepseek-flash / deepseek-v4-pro 支持 disabled 或 enabled + reasoning_effort (low / high)
  if ((provider === 'deepseek' || /api\.deepseek\.com/i.test(baseUrl)) && /^deepseek-(?:flash|v4)/i.test(model)) {
    if (level === 'off') {
      body.thinking = { type: 'disabled' };
      body.max_tokens = 256;
    } else {
      body.thinking = { type: 'enabled' };
      if (level === 'low') {
        body.reasoning_effort = 'low';
      } else if (level === 'high') {
        body.reasoning_effort = 'high';
      }
      // medium 沿用官方启用思考时的默认平衡强度
      body.max_tokens = levelMeta.maxTokens;
    }
    return;
  }

  // Google Gemini 4：最低支持 low（不支持 none/minimal），支持 low / medium / high
  if ((provider === 'gemini' || /generativelanguage\.googleapis\.com/i.test(baseUrl)) && /gemini-4/i.test(model)) {
    body.reasoning_effort = level === 'off' ? 'low' : level;
    body.max_tokens = levelMeta.maxTokens;
    return;
  }

  // 小米 MiMo V2.6：支持 thinking.type = disabled / enabled
  if ((provider === 'xiaomimimo' || /xiaomimimo\.com/i.test(baseUrl)) && /mimo-v2\.6/i.test(model)) {
    if (level === 'off') {
      body.thinking = { type: 'disabled' };
      body.max_tokens = 256;
    } else {
      body.thinking = { type: 'enabled' };
      body.max_tokens = levelMeta.maxTokens;
    }
    return;
  }

  // 阿里云百炼 Qwen 3/4 混合思考模型：支持 enable_thinking + thinking_budget
  if ((provider === 'qwen' || /dashscope/i.test(baseUrl)) && /^qwen(?:3|4)/i.test(model)) {
    if (level === 'off') {
      body.enable_thinking = false;
      body.max_tokens = 256;
    } else {
      body.enable_thinking = true;
      body.thinking_budget = level === 'low' ? 512 : (level === 'medium' ? 1536 : 3072);
      body.max_tokens = levelMeta.maxTokens;
    }
    return;
  }

  // 智谱 GLM-5.3 系列强制思考（传 disabled 会报 1210），支持 reasoning_effort = low / high / max
  if ((provider === 'zhipu' || /bigmodel\.cn/i.test(baseUrl)) && /^glm-5\.3/i.test(model)) {
    body.thinking = { type: 'enabled' };
    body.reasoning_effort = (level === 'off' || level === 'low') ? 'low' : (level === 'medium' ? 'high' : 'max');
    body.max_tokens = levelMeta.maxTokens;
    return;
  }

  // 硅基流动 DeepSeek-V4 / Qwen3：支持 enable_thinking + thinking_budget
  if ((provider === 'siliconflow' || /siliconflow\.cn/i.test(baseUrl)) && /DeepSeek-V4|Qwen3/i.test(model)) {
    if (level === 'off') {
      body.enable_thinking = false;
      body.max_tokens = 256;
    } else {
      body.enable_thinking = true;
      body.thinking_budget = level === 'low' ? 512 : (level === 'medium' ? 1536 : 3072);
      body.max_tokens = levelMeta.maxTokens;
    }
    return;
  }

  // 其他服务商 / 自定义中转：保持最通用的标准参数，按档位预留充足输出预算避免思考耗尽
  body.max_tokens = levelMeta.maxTokens;
}
/**
 * 从 OpenAI 或 Anthropic 响应体中提取纯文本回复
 */
function extractLLMResponseText(data, apiFormat) {
  if (!data || typeof data !== 'object') return '';

  if (apiFormat === 'anthropic' || Array.isArray(data.content)) {
    if (Array.isArray(data.content)) {
      return data.content
        .filter(block => block && block.type === 'text' && typeof block.text === 'string')
        .map(block => block.text)
        .join('\n');
    }
    if (typeof data.content === 'string') return data.content;
  }

  const msg = data.choices && data.choices[0] && data.choices[0].message;
  if (!msg) return '';
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .filter(part => part && typeof part.text === 'string')
      .map(part => part.text)
      .join('\n');
  }
  return '';
}

/**
 * 发起跨域 JSON POST 请求（优先使用 GM_xmlhttpRequest 绕过 CORS/CSP，兜底使用 fetch）
 */
function requestJsonPost(url, headers, bodyObj, timeoutMs) {
  const payload = JSON.stringify(bodyObj);
  const timeout = timeoutMs || CONFIG.llmTimeout;

  if (typeof GM_xmlhttpRequest === 'function') {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: url,
        headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
        data: payload,
        timeout: timeout,
        onload: (res) => {
          let parsed = null;
          try {
            parsed = JSON.parse(res.responseText || '{}');
          } catch (e) {
            parsed = null;
          }
          if (res.status >= 200 && res.status < 300) {
            resolve({ status: res.status, data: parsed, rawText: res.responseText });
          } else {
            const errMsg = (parsed && parsed.error && (parsed.error.message || parsed.error.code))
              || (parsed && parsed.message)
              || `HTTP ${res.status}`;
            reject(new Error(`接口返回错误 (${res.status}): ${errMsg}`));
          }
        },
        onerror: () => {
          reject(new Error('网络请求失败，请检查接口地址、网络连接或油猴跨域权限'));
        },
        ontimeout: () => {
          reject(new Error(`请求超时（>${Math.round(timeout / 1000)}s）`));
        },
      });
    });
  }

  // 兜底：原生 fetch（用于无油猴环境的本地调试）
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;

  return fetch(url, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
    body: payload,
    signal: controller ? controller.signal : undefined,
  })
    .then(async (res) => {
      const rawText = await res.text();
      let parsed = null;
      try {
        parsed = JSON.parse(rawText || '{}');
      } catch (e) {
        parsed = null;
      }
      if (!res.ok) {
        const errMsg = (parsed && parsed.error && (parsed.error.message || parsed.error.code))
          || (parsed && parsed.message)
          || `HTTP ${res.status}`;
        throw new Error(`接口返回错误 (${res.status}): ${errMsg}`);
      }
      return { status: res.status, data: parsed, rawText };
    })
    .catch((err) => {
      if (err && err.name === 'AbortError') {
        throw new Error(`请求超时（>${Math.round(timeout / 1000)}s）`);
      }
      throw err;
    })
    .finally(() => {
      if (timer) clearTimeout(timer);
    });
}

/**
 * 清洗大模型输出的评语正文
 */
function cleanLLMComment(rawText, maxLength) {
  let text = String(rawText || '');
  // 去除思考链标签（兼容部分推理模型）
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  text = text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  // 去除常见前缀与多余引号
  text = text.replace(/^(评语|评价|课程评价|教师评价|回复|建议)[:：]\s*/i, '');
  text = text.replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』]+$/g, '').trim();
  return fitTextToMaxLength(text, maxLength);
}

/**
 * 记录并获取最近使用过的评语（帮助大模型避免重复句式，并脱敏教师姓氏防止串名）
 */
function getRecentComments() {
  const list = getShareJSON(RECENT_COMMENTS_KEY, []);
  return Array.isArray(list) ? list.filter(Boolean).slice(-6) : [];
}

function recordRecentComment(comment) {
  if (!comment) return;
  const list = getRecentComments();
  list.push(comment);
  setShareJSON(RECENT_COMMENTS_KEY, list.slice(-6));
}

function getSeenTeachers() {
  const list = getShareJSON(RECENT_TEACHERS_KEY, []);
  return Array.isArray(list) ? list.filter(Boolean).slice(-12) : [];
}

function recordSeenTeacherName(name) {
  const clean = String(name || '').trim();
  if (!clean) return;
  const list = getSeenTeachers();
  if (!list.includes(clean)) {
    list.push(clean);
    setShareJSON(RECENT_TEACHERS_KEY, list.slice(-12));
  }
}

function clearCurrentCourseInfo() {
  setShareData(CURRENT_COURSE_KEY, '');
}

function clearRunCaches() {
  clearCurrentCourseInfo();
  setShareJSON(RECENT_COMMENTS_KEY, []);
  setShareJSON(RECENT_TEACHERS_KEY, []);
}

const COMPOUND_SURNAMES_RE = /^(欧阳|司马|上官|诸葛|东方|皇甫|尉迟|公孙|慕容|长孙|宇文|司徒|司空|令狐|轩辕|夏侯|端木|南宫|太史|申屠|闻人|澹台|公冶|宗政|濮阳|淳于|单于|仲孙|公羊|万俟|赫连|鲜于|闾丘|百里|呼延|西门|东郭|南门|羊舌|微生|梁丘|左丘|东门|第五)$/;
// 常见单字中文姓氏表（剔除极易作介词/动词直接接在“老师”前的字如“和/向/从/连/爱”等，避免误伤正常语句）
const COMMON_SINGLE_SURNAMES = new Set('赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆荣翁荀羊惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰鄂索咸籍赖卓蔺屠蒙池乔阴胥能苍双闻党翟谭贡劳逄姬申扶堵冉宰郦雍璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕茹习宦艾鱼容古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷辛阚那简饶空曾毋沙乜鞠须丰巢关蒯相查后荆红游竺权逯盖益桓'.split(''));
const TEACHER_TITLES_RE = /(?:副教授|研究员|老师|教授|讲师|助教|博士|先生|女士)$/;

function isLikelyChineseSurname(prefix) {
  if (!prefix) return false;
  if (prefix.length === 1) return COMMON_SINGLE_SURNAMES.has(prefix);
  if (prefix.length === 2) return COMPOUND_SURNAMES_RE.test(prefix);
  return false;
}

function parseTeacherIdentity(teacherName) {
  const raw = String(teacherName || '').replace(/\s+/g, '').trim();
  if (!raw) return null;
  const core = raw.replace(TEACHER_TITLES_RE, '');
  if (!core) return null;
  const compoundPrefix = core.slice(0, 2);
  const surname = COMPOUND_SURNAMES_RE.test(compoundPrefix) ? compoundPrefix : core.slice(0, 1);
  return {
    raw,
    core,
    surname,
    address: surname + '老师',
  };
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 在将历史评语送入大模型提示词前，脱敏所有教师姓氏/姓名，避免模型受上一位老师影响串名
 */
function anonymizeTeacherNamesForHistory(comment, seenTeachers) {
  let text = String(comment || '');
  if (!text) return '';

  const teachers = Array.isArray(seenTeachers) ? seenTeachers : getSeenTeachers();
  teachers.forEach(t => {
    const info = parseTeacherIdentity(t);
    if (!info) return;
    if (info.core.length >= 2) {
      text = text.replace(new RegExp(escapeRegExp(info.core) + '(?:副教授|研究员|老师|教授|讲师|助教)?', 'g'), '老师');
    }
    if (info.surname) {
      text = text.replace(new RegExp(escapeRegExp(info.surname) + '(?:副教授|研究员|老师|教授|讲师|助教)', 'g'), '老师');
    }
  });

  // 兜底脱敏句首或常见引导词后的“单姓/复姓+称谓”
  text = text.replace(
    /(^|[，,。；;！!？?\s、对向给]|感谢|谢谢|喜欢|欣赏|点赞|夸夸|推荐)([\u4e00-\u9fa5]{1,2})(副教授|研究员|老师|教授|讲师|助教)/g,
    (match, lead, prefix) => {
      if (!isLikelyChineseSurname(prefix)) return match;
      return lead + '老师';
    }
  );
  return text;
}

/**
 * 强校验大模型生成的教师评语，彻底杜绝出现上一位老师的姓氏或错误姓名
 */
function enforceTeacherNameConsistency(comment, currentTeacherName, seenTeachers) {
  let text = String(comment || '');
  if (!text) return '';

  const currentInfo = parseTeacherIdentity(currentTeacherName);
  const replacementAddress = currentInfo ? currentInfo.address : '老师';
  const teachers = Array.isArray(seenTeachers) ? seenTeachers : getSeenTeachers();

  // 1. 精确拦截并替换所有曾出现过、且不属于当前教师的旧老师姓名/姓氏
  teachers.forEach(t => {
    const prevInfo = parseTeacherIdentity(t);
    if (!prevInfo) return;
    if (currentInfo && (prevInfo.core === currentInfo.core || prevInfo.surname === currentInfo.surname)) {
      return;
    }
    if (prevInfo.core.length >= 2) {
      text = text.replace(new RegExp(escapeRegExp(prevInfo.core) + '(?:副教授|研究员|老师|教授|讲师|助教)?', 'g'), replacementAddress);
    }
    if (prevInfo.surname) {
      text = text.replace(new RegExp(escapeRegExp(prevInfo.surname) + '(?:副教授|研究员|老师|教授|讲师|助教)', 'g'), replacementAddress);
    }
  });

  // 2. 拦截句首/引导词后不匹配的编造姓氏（仅匹配真实中文姓氏，避免误伤“本学期老师”“课后老师”等表达）
  text = text.replace(
    /(^|[，,。；;！!？?\s、对向给]|感谢|谢谢|喜欢|欣赏|点赞|夸夸|推荐)([\u4e00-\u9fa5]{1,2})(副教授|研究员|老师|教授|讲师|助教)/g,
    (match, lead, prefix, title) => {
      if (!isLikelyChineseSurname(prefix)) return match;
      if (currentInfo) {
        if (prefix === currentInfo.surname || prefix === currentInfo.core) {
          return match;
        }
        return lead + currentInfo.surname + title;
      }
      return lead + '老师';
    }
  );

  return text;
}

/**
 * 调用大模型生成独特、自然、简短的正向评语（兼容 OpenAI 与 Anthropic Messages 协议）
 */
async function generateLLMComment(cfg, contextInfo, recentComments, maxLength) {
  const apiFormat = resolveApiFormat(cfg);
  const endpoint = apiFormat === 'anthropic'
    ? normalizeAnthropicMessagesUrl(cfg.baseUrl)
    : normalizeChatCompletionsUrl(cfg.baseUrl);
  if (!endpoint) throw new Error('未填写接口地址 (Base URL)');
  if (!cfg.apiKey) throw new Error('未填写 API Key');
  if (!cfg.model) throw new Error('未填写模型名称');

  const isCourseSuggestion = Boolean(contextInfo && contextInfo.kind === 'course_suggestion');
  const hintPool = isCourseSuggestion ? LLM_COURSE_SUGGESTION_HINTS : LLM_FOCUS_HINTS;
  const focusHint = (contextInfo && contextInfo.focusHint)
    || hintPool[Math.floor(Math.random() * hintPool.length)];
  const targetMax = (maxLength && maxLength > 10) ? Math.min(55, maxLength) : 50;
  const targetMin = Math.min(18, Math.max(8, targetMax - 12));

  const contextLines = [];
  if (contextInfo && contextInfo.courseName) {
    contextLines.push(`课程名称：${contextInfo.courseName}`);
  }
  if (!isCourseSuggestion && contextInfo && contextInfo.teacherName) {
    contextLines.push(`任课教师：${contextInfo.teacherName}`);
  }
  if (contextInfo && contextInfo.questionPrompt) {
    contextLines.push(`填空题干：${contextInfo.questionPrompt}`);
  }
  contextLines.push(`本次侧重角度：${focusHint}`);
  contextLines.push(`字数要求：${targetMin}～${targetMax}字`);

  const seenTeachers = getSeenTeachers();
  if (Array.isArray(recentComments) && recentComments.length > 0) {
    const historyBlock = recentComments
      .slice(-4)
      .map((c, idx) => `${idx + 1}. ${anonymizeTeacherNamesForHistory(c, seenTeachers)}`)
      .join('\n');
    contextLines.push(`最近已写过的评语句式参考（已脱敏，请换一种表达不要重复）：\n${historyBlock}`);
  }

  const currentTeacherInfo = !isCourseSuggestion && contextInfo && contextInfo.teacherName
    ? parseTeacherIdentity(contextInfo.teacherName)
    : null;
  const teacherNamingRule = currentTeacherInfo
    ? `2. 本次仅评价“${contextInfo.teacherName}”，如需称呼只能称呼“${currentTeacherInfo.address}”或“${contextInfo.teacherName}”或“老师”，严禁出现任何其他姓氏；绝对不要编造未提及的教材章节、实验器材或具体事件。`
    : '2. 当前未提供具体教师姓名，请统一使用“老师”称呼，严禁猜测、编造或沿用任何具体姓氏（如张老师、李老师、廖老师等）；绝对不要编造未提及的教材章节、实验器材或具体事件。';

  const systemPrompt = isCourseSuggestion
    ? [
        '你是一名中山大学学生，正在填写期末课程教学评教中的“对课程的希望与建议”主观填空题。',
        '请生成一条特别正面、真诚热情、毫无贬义或挑刺意味的简短寄语：',
        '1. 充分肯定这门课程的整体设计、学习收获与上课体验，表达非常满意并祝愿课程继续保持高水准、越办越好；聚焦课程本身而非单独评价某一位老师。',
        '2. 严禁出现任何负面、批评、抱怨或暗指不足的措辞（不要写“不足”“缺点”“偏难”“太快”“略显”“有待改进”“希望补充/改善短板”等含批评意味的表达）。',
        '3. 像真实学生口吻，自然朴实不浮夸，避免官腔与明显 AI 腔（不要出现“总之”“值得注意的是”“作为一名学生”等表达）。',
        '4. 仅基于当前提供的课程名称与题干信息发挥，绝对不要编造未提及的教材章节、实验器材或具体事件，也不要把历史评语中的其他课程混入本次回答。',
        '5. 只输出纯文本正文，不要加引号、编号、标题、emoji 或额外说明。',
      ].join('\n')
    : [
        '你是一名中山大学学生，正在填写期末课程教学评教中针对任课教师的主观评价填空题。',
        '请生成一条真诚、自然、得体的正向短评：',
        '1. 像真实学生口吻，简洁具体，避免浮夸套话与明显 AI 腔（不要出现“总之”“值得注意的是”“作为一名学生”等表达）。',
        teacherNamingRule,
        '3. 若题干同时询问意见或建议，请以肯定该教师现有教学质量为主，温和表达希望继续保持。',
        '4. 只输出评语纯文本，不要加引号、编号、标题、emoji 或额外说明。',
      ].join('\n');

  const userPrompt = contextLines.join('\n');
  const thinkingLevel = resolveThinkingLevel(cfg);
  const thinkingMeta = THINKING_LEVELS[thinkingLevel];
  const requestTimeout = Math.max(CONFIG.llmTimeout, thinkingMeta.timeoutMs);
  let headers;
  let body;

  if (apiFormat === 'anthropic') {
    headers = {
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    body = {
      model: cfg.model,
      max_tokens: thinkingMeta.maxTokens,
      system: systemPrompt,
      messages: [
        { role: 'user', content: userPrompt },
      ],
    };
    // Claude 5 系列开启自适应思考，按用户选择的思考强度映射 effort (low / medium / high)
    if (/^claude-(?:fable|opus|sonnet|haiku)-5/i.test(cfg.model)) {
      body.output_config = { effort: thinkingLevel === 'off' ? 'low' : thinkingLevel };
    }
  } else {
    headers = {
      Authorization: `Bearer ${cfg.apiKey}`,
    };
    body = {
      model: cfg.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };
    applyOptimalThinkingParams(body, cfg);
  }

  // 请求期间定时续命，防止高思考档位响应偏慢时触发 30 秒超时保护
  const heartbeat = setInterval(() => {
    if (getShareData(STATE_KEY) === 'running') {
      keepAlive();
    }
  }, 5000);

  let res;
  try {
    res = await requestJsonPost(endpoint, headers, body, requestTimeout);
  } finally {
    clearInterval(heartbeat);
  }

  const rawContent = extractLLMResponseText(res.data, apiFormat);
  let cleaned = cleanLLMComment(rawContent, maxLength);
  if (!isCourseSuggestion) {
    cleaned = fitTextToMaxLength(
      enforceTeacherNameConsistency(cleaned, contextInfo && contextInfo.teacherName, seenTeachers),
      maxLength
    );
  }
  if (!cleaned || cleaned.length < 6) {
    throw new Error('模型返回内容为空或过短');
  }
  return cleaned;
}

/**
 * 判断元素在页面中是否真正可见（严格过滤 v-show/display:none、visibility:hidden、opacity:0 以及 iView 未激活缓存标签页）
 */
function isElementVisible(el) {
  if (!el || el.isConnected === false) return false;
  const win = getPageWindow();
  try {
    const style = win.getComputedStyle ? win.getComputedStyle(el) : null;
    if (style) {
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
        return false;
      }
      if (parseFloat(style.opacity) === 0) {
        return false;
      }
    }
    const tabPane = el.closest ? el.closest('.ivu-tabs-tabpane') : null;
    if (tabPane && win.getComputedStyle) {
      const paneStyle = win.getComputedStyle(tabPane);
      if (paneStyle.display === 'none' || paneStyle.visibility === 'hidden' || parseFloat(paneStyle.opacity) === 0) {
        return false;
      }
    }
    if (typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return false;
      }
      return true;
    }
  } catch (e) {
    // 兜底回退原有检测
  }
  return el.offsetWidth > 0 || el.offsetHeight > 0 || el.offsetParent !== null;
}

/**
 * 原生方式设置 input 值并触发 React/Vue 兼容事件
 */
function setNativeValue(element, value) {
  const valueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, 'value'
  ).set;
  valueSetter.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * 填答所有选择题（勾选最右侧最好的选项）
 */
function processRadioButtons() {
  let selectedCount = 0;
  const doc = getPageDocument();

  // 策略 1：iview 自定义单选框组 (.ivu-radio-group)
  doc.querySelectorAll('.ivu-radio-group').forEach(group => {
    if (!isElementVisible(group)) return;
    const options = group.querySelectorAll('.ivu-radio-wrapper');
    if (options.length > 0) {
      const lastOption = options[options.length - 1];
      if (!lastOption.classList.contains('ivu-radio-wrapper-checked')) {
        const input = lastOption.querySelector('input[type="radio"]');
        if (input) {
          input.click();
        } else {
          lastOption.click();
        }
        selectedCount++;
      }
    }
  });

  // 策略 2：表格矩阵题，按行 (tr) 寻找
  doc.querySelectorAll('tr').forEach(row => {
    if (!isElementVisible(row)) return;
    const options = row.querySelectorAll('.ivu-radio-wrapper');
    if (options.length > 1) {
      const lastOption = options[options.length - 1];
      if (!lastOption.classList.contains('ivu-radio-wrapper-checked')) {
        const input = lastOption.querySelector('input[type="radio"]');
        if (input) {
          input.click();
        } else {
          lastOption.click();
        }
        selectedCount++;
      }
    }
  });

  // 策略 3：原生 Radio（以 name 分组）作为兜底
  const radioNames = new Set();
  doc.querySelectorAll('input[type="radio"]').forEach(radio => {
    if (isElementVisible(radio) && radio.name) {
      radioNames.add(radio.name);
    }
  });
  radioNames.forEach(name => {
    const radios = doc.querySelectorAll(`input[type="radio"][name="${name}"]`);
    if (radios.length > 0) {
      const lastRadio = radios[radios.length - 1];
      if (!lastRadio.checked) {
        lastRadio.click();
        selectedCount++;
      }
    }
  });

  return selectedCount;
}

/**
 * 拖拽滑动条至满分 (100)
 */
function processSliders() {
  let sliderCount = 0;
  const doc = getPageDocument();
  const win = getPageWindow();

  doc.querySelectorAll('.ivu-slider').forEach(slider => {
    if (!isElementVisible(slider)) return;
    let filled = false;

    // 方法 A：尝试通过 Vue 实例直接修改数据 (最安全且直接)
    if (slider.__vue__) {
      try {
        slider.__vue__.currentValue = CONFIG.sliderValue;
        slider.__vue__.$emit('input', CONFIG.sliderValue);
        slider.__vue__.$emit('on-change', CONFIG.sliderValue);
        filled = true;
      } catch (e) {
        console.error("[AutoEval] 无法通过 Vue 实例修改滑动条:", e);
      }
    }

    // 方法 B：模拟鼠标点击滑动轨道的右端 (DOM 级事件模拟)
    const track = slider.querySelector('.ivu-slider-wrap') || slider;
    if (track) {
      try {
        const rect = track.getBoundingClientRect();
        const clientX = rect.left + rect.width * 0.98; // 设定在 98% 宽度处点击
        const clientY = rect.top + rect.height / 2;

        const mousedown = new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          view: win,
          clientX: clientX,
          clientY: clientY
        });

        const mouseup = new MouseEvent('mouseup', {
          bubbles: true,
          cancelable: true,
          view: win,
          clientX: clientX,
          clientY: clientY
        });

        track.dispatchEvent(mousedown);
        track.dispatchEvent(mouseup);
        filled = true;
      } catch (e) {
        console.error("[AutoEval] 无法模拟点击滑动条轨道:", e);
      }
    }

    // 方法 C：原生 Range input 兼容兜底
    const nativeRange = slider.querySelector('input[type="range"]');
    if (nativeRange) {
      try {
        setNativeValue(nativeRange, CONFIG.sliderValue);
        filled = true;
      } catch (e) {
        console.error("[AutoEval] 无法修改原生 range 滑动条:", e);
      }
    }

    if (filled) {
      sliderCount++;
    }
  });

  return sliderCount;
}

/**
 * 原生方式设置 textarea 值并触发 Vue/iView 响应与校验事件
 */
function setNativeTextareaValue(element, value) {
  const proto = getPageWindow().HTMLTextAreaElement
    ? getPageWindow().HTMLTextAreaElement.prototype
    : window.HTMLTextAreaElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor && descriptor.set) {
    descriptor.set.call(element, value);
  } else {
    element.value = value;
  }
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  element.dispatchEvent(new Event('blur', { bubbles: true }));
}

/**
 * 从二级列表行记录当前待评教课程与教师信息，供答题页兜底参考（先清空旧缓存，兼容 iView 固定列）
 */
function saveCurrentCourseInfoFromRow(row, doc) {
  // 每次点击新课程前必须立即清空旧缓存，防止解析失败时残留上一位老师
  clearCurrentCourseInfo();
  if (!row) return;
  try {
    const tableWrap = row.closest('.ivu-table') || row.closest('table') || doc;

    // 兼容 iView 固定列：若“去评价”按钮位于 fixed-right 浮层，则按行索引定位主表格对应行
    let dataRow = row;
    if (row.closest('.ivu-table-fixed, .ivu-table-fixed-right') && tableWrap) {
      const rowIdx = row.parentElement ? Array.from(row.parentElement.children).indexOf(row) : -1;
      const bodyRows = tableWrap.querySelectorAll('.ivu-table-body tbody tr');
      if (rowIdx >= 0 && bodyRows[rowIdx]) {
        dataRow = bodyRows[rowIdx];
      }
    }

    // 仅从主表头取列头，避免固定列重复 th 造成列下标错位
    let headerEls = [];
    if (tableWrap && tableWrap.querySelector('.ivu-table-header')) {
      headerEls = Array.from(tableWrap.querySelectorAll('.ivu-table-header thead tr:last-child th'));
    } else {
      const nearestTable = dataRow.closest('table') || tableWrap;
      headerEls = Array.from(nearestTable.querySelectorAll('thead tr:last-child th'));
      if (headerEls.length === 0) {
        headerEls = Array.from(nearestTable.querySelectorAll('th')).filter(isElementVisible);
      }
    }

    const headers = headerEls.map(th => th.textContent.trim());
    const tds = Array.from(dataRow.querySelectorAll('td'));

    const courseIdx = headers.findIndex(h => h.includes('课程名称') || (h.includes('课程') && !h.includes('代码') && !h.includes('性质')));
    const teacherIdx = headers.findIndex(h => h.includes('教师姓名') || h.includes('任课教师') || h.includes('被评教师') || h.includes('授课教师') || h.includes('教师'));

    const courseName = (courseIdx !== -1 && tds[courseIdx]) ? tds[courseIdx].textContent.replace(/\s+/g, ' ').trim() : '';
    const teacherName = (teacherIdx !== -1 && tds[teacherIdx]) ? tds[teacherIdx].textContent.replace(/\s+/g, ' ').trim() : '';

    if (courseName || teacherName) {
      setShareJSON(CURRENT_COURSE_KEY, {
        courseName,
        teacherName,
        timestamp: Date.now(),
      });
    }
  } catch (e) {
    console.warn('[AutoEval] 提取课程信息失败:', e);
  }
}

/**
 * 辅助：从邻接键值节点（如 <td>任课教师</td><td>吴某某</td> 或 label + content）中提取对应值
 */
function extractAdjacentFieldValue(rootEl, keyRegex) {
  if (!rootEl) return '';
  const els = rootEl.querySelectorAll('th, td, label, span, div, p, dt');
  for (const el of els) {
    if (!isElementVisible(el)) continue;
    if (el.children.length > 2) continue;
    const labelText = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!labelText || labelText.length > 16 || !keyRegex.test(labelText)) continue;

    const next = el.nextElementSibling;
    if (next && isElementVisible(next) && !next.querySelector('textarea, input, .ivu-radio-group, .ivu-slider')) {
      const val = (next.textContent || '').replace(/\s+/g, ' ').trim();
      if (val && val.length >= 2 && val.length <= 48 && !keyRegex.test(val)) {
        return val;
      }
    }
  }
  return '';
}

/**
 * 从答题页实时可见 DOM 提取课程名称与教师姓名（优先实时 DOM，严格校验缓存防止跨课串名）
 */
function extractEvalPageContext(doc) {
  let courseName = '';
  let teacherName = '';
  let teacherFromDom = false;

  try {
    const candidates = doc.querySelectorAll('h1, h2, h3, h4, .ivu-card-head, .ivu-form-item, p, span, td, th, li, div');
    for (const el of candidates) {
      if (!isElementVisible(el)) continue;
      if (el.children.length > 4) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length > 120) continue;

      if (!courseName) {
        const mCourse = text.match(/(?:课程名称|课程名|评价课程|课程)[：:]\s*([^\n\r，,。；;|｜]{1,40})/);
        if (mCourse && mCourse[1]) {
          const cleanedCourse = mCourse[1]
            .split(/\s+(?:任课教师|教师姓名|授课教师|被评教师|评价对象|被评人|教师|课程代码|学分|院系|开课)/)[0]
            .trim();
          if (cleanedCourse && !/^(代码|性质|类别|类型)$/.test(cleanedCourse)) {
            courseName = cleanedCourse;
          }
        }
      }
      if (!teacherName) {
        const mTeacher = text.match(/(?:任课教师|教师姓名|授课教师|被评教师|主讲教师|评价对象|被评人|教师)[：:]\s*([^\n\r。；;|｜]{1,48})/);
        if (mTeacher && mTeacher[1]) {
          const cleanedTeacher = mTeacher[1]
            .split(/\s+(?:课程名称|课程名|课程代码|学分|院系|开课|职称)/)[0]
            .trim();
          if (cleanedTeacher && !/(?:评价|建议|希望|意见|得分|分数)/.test(cleanedTeacher)) {
            teacherName = cleanedTeacher;
            teacherFromDom = true;
          }
        }
      }
      if (courseName && teacherName) break;
    }

    // 补充策略 1：无冒号的邻接单元格 / label-value 结构（如 <td>任课教师</td><td>吴某某</td>）
    if (!courseName) {
      courseName = extractAdjacentFieldValue(doc, /^(?:课程名称|课程名|评价课程)[：:]?$/);
    }
    if (!teacherName) {
      const adjTeacher = extractAdjacentFieldValue(doc, /^(?:任课教师|教师姓名|授课教师|被评教师|主讲教师|评价对象|被评人|教师|老师姓名)[：:]?$/);
      if (adjTeacher && !/(?:评价|建议|希望|意见|得分|分数)/.test(adjTeacher)) {
        teacherName = adjTeacher;
        teacherFromDom = true;
      }
    }

    // 补充策略 2：若采用 iView Tab 切换多位教师，读取当前激活标签名
    if (!teacherName) {
      const activeTab = doc.querySelector('.ivu-tabs-tab-active');
      if (activeTab && isElementVisible(activeTab)) {
        const tabText = (activeTab.textContent || '').replace(/\s+/g, ' ').trim();
        const parsedTabTeacher = extractTeacherNameFromText(tabText)
          || (/^[\u4e00-\u9fa5]{2,4}$/.test(tabText) && !/(?:课程|评价|列表|任务|首页|全部|信息|详情|总体)/.test(tabText) ? tabText : '');
        if (parsedTabTeacher) {
          teacherName = parsedTabTeacher;
          teacherFromDom = true;
        }
      }
    }
  } catch (e) {
    console.warn('[AutoEval] 解析答题页上下文失败:', e);
  }

  // 仅当实时 DOM 未提取到且列表缓存处于 60 秒内且课程不冲突时，才允许使用列表缓存兜底
  const cached = getShareJSON(CURRENT_COURSE_KEY, null);
  const cacheFresh = Boolean(cached && cached.timestamp && Date.now() - cached.timestamp < 60 * 1000);
  if (cacheFresh) {
    const courseConflicts = Boolean(
      courseName
      && cached.courseName
      && courseName !== cached.courseName
      && !courseName.includes(cached.courseName)
      && !cached.courseName.includes(courseName)
    );
    if (!courseName && cached.courseName) {
      courseName = cached.courseName;
    }
    if (!teacherName && !courseConflicts && cached.teacherName) {
      teacherName = cached.teacherName;
    }
  }

  return { courseName, teacherName, teacherFromDom };
}

/**
 * 从单段文字中提取具体教师称呼（过滤“任课老师”“该老师”等泛指词）
 */
function extractTeacherNameFromText(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  const genericPrefixRe = /^(?:任课|授课|主讲|指导|实验|代课|被评|该|该位|这位|哪位|各位|每位|所有|其他|本课|本课程|课程|教学|评价|针对|以上|以下|这些|好|优秀|尊敬|感谢|喜欢|欣赏|外籍|男|女|新|老)$/;

  // 模式 1：显式键值标签（如“任课教师：张三”“教师姓名：林教授”）
  const labeled = s.match(/(?:任课教师|教师姓名|授课教师|被评教师|主讲教师|指导教师|评价教师|教师|老师)[：:]\s*([^\n\r，,。；;|｜(（【\[]+)/);
  if (labeled && labeled[1]) {
    const candidate = labeled[1]
      .split(/\s+(?:课程|职称|学院|院系|评价|意见|建议|分数|得分|总分|工号|教学)/)[0]
      .trim();
    if (
      candidate
      && candidate.length >= 2
      && candidate.length <= 16
      && !/(?:评价|建议|希望|意见|课程|得分|分数|情况|表现|教学|方面)/.test(candidate)
      && !genericPrefixRe.test(candidate.replace(/(?:老师|教授|副教授|讲师|研究员|助教)$/, ''))
    ) {
      return candidate;
    }
  }

  // 模式 2：带称谓姓名（如“林教授”“周老师”“陈副教授”）
  const titled = s.match(/(?:^|[\s:：、，,（(【\[对给向])([\u4e00-\u9fa5]{1,3})(老师|教授|副教授|讲师|研究员|助教)/);
  if (titled && titled[1] && titled[2]) {
    const prefix = titled[1].trim();
    if (prefix && !genericPrefixRe.test(prefix) && !/(?:对|的|和|与|及|或|本|这|那|您|你|我|他|她)/.test(prefix)) {
      return prefix + titled[2];
    }
  }

  return '';
}

/**
 * 拆分多教师字符串（如“林教授、周老师”或“张三, 李四”）
 */
function splitTeacherNames(rawTeacherStr) {
  if (!rawTeacherStr) return [];
  return String(rawTeacherStr)
    .split(/[,，、;；/|｜]+/)
    .map(name => name.trim())
    .filter(name => name.length >= 2 && name.length <= 18);
}

/**
 * 判断元素内部包含多少个可见 textarea（用于界定单个主观题的局部区块，避免跨老师串上下文）
 */
function countVisibleTextareas(el) {
  if (!el) return 0;
  return Array.from(el.querySelectorAll('textarea')).filter(isElementVisible).length;
}

/**
 * 提取单个主观题 textarea 的题干、所属区块标题与局部教师姓名
 */
function extractTextareaMeta(textarea, doc) {
  const promptCandidates = [];
  const sectionCandidates = [];
  let localTeacherName = '';

  const placeholder = (textarea.getAttribute('placeholder') || '').trim();
  const ariaLabel = (textarea.getAttribute('aria-label') || '').trim();

  // 1. 提取直接题干
  const directContainer = textarea.closest('.ivu-form-item, tr, li, .question-item, .topic-item');
  if (directContainer) {
    const labelEl = directContainer.querySelector('.ivu-form-item-label, label, th, h3, h4, .title, .question-title, p');
    if (labelEl && !labelEl.contains(textarea)) {
      const t = (labelEl.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) promptCandidates.push(t);
    }
  }

  // 2. 向上查找“仅包含当前这一个可见 textarea”的最大局部区块（避免跨越到其他老师或课程意见区块）
  let localBlock = textarea;
  let cur = textarea.parentElement;
  for (let depth = 0; depth < 7 && cur && cur !== doc.body; depth++) {
    if (countVisibleTextareas(cur) > 1) {
      break;
    }
    localBlock = cur;

    // 收集该局部区块内的标题元素
    const headerEls = cur.querySelectorAll('.ivu-card-head, .ivu-collapse-header, legend, caption, h1, h2, h3, h4, h5, .section-title, .teacher-title, .teacher-name, .eval-title, .title');
    for (const h of headerEls) {
      if (!isElementVisible(h) || h.contains(textarea)) continue;
      const t = (h.textContent || '').replace(/\s+/g, ' ').trim();
      if (t && t.length <= 100 && !sectionCandidates.includes(t)) {
        sectionCandidates.push(t);
      }
    }

    // 表格行场景：每行一位老师时，从同行其他单元格读取教师姓名
    if (cur.tagName === 'TR') {
      const tableWrap = cur.closest('.ivu-table') || cur.closest('table');
      const tds = Array.from(cur.querySelectorAll('td, th')).filter(cell => !cell.contains(textarea));
      if (tableWrap) {
        const ths = Array.from(tableWrap.querySelectorAll('th')).filter(isElementVisible).map(th => th.textContent.trim());
        const teacherColIdx = ths.findIndex(h => h.includes('教师') || h.includes('老师') || h.includes('姓名'));
        if (teacherColIdx !== -1 && cur.children[teacherColIdx] && !cur.children[teacherColIdx].contains(textarea)) {
          const cellText = (cur.children[teacherColIdx].textContent || '').replace(/\s+/g, ' ').trim();
          if (cellText && cellText.length >= 2 && cellText.length <= 16) {
            localTeacherName = cellText;
          }
        }
      }
      if (!localTeacherName) {
        for (const cell of tds) {
          const t = (cell.textContent || '').replace(/\s+/g, ' ').trim();
          const parsed = extractTeacherNameFromText(t);
          if (parsed) {
            localTeacherName = parsed;
            break;
          }
          if (t && t.length <= 80 && !sectionCandidates.includes(t)) {
            sectionCandidates.push(t);
          }
        }
      }
    }

    cur = cur.parentElement;
  }

  // 3. 在同级前置兄弟节点中回溯（兼容平铺式表单：上方标题/教师信息 + 单选/滑块 + 下方 textarea）
  let prev = localBlock.previousElementSibling;
  for (let steps = 0; steps < 8 && prev; steps++) {
    if (countVisibleTextareas(prev) > 0) {
      break; // 遇到上一位老师/上一题的 textarea 即停止，防止串信息
    }
    if (isElementVisible(prev)) {
      const t = (prev.textContent || '').replace(/\s+/g, ' ').trim();
      if (t && t.length <= 100) {
        if (promptCandidates.length === 0 && steps === 0) {
          promptCandidates.push(t);
        }
        if (!sectionCandidates.includes(t)) {
          const parsedTeacher = extractTeacherNameFromText(t);
          const isHeadingLike = /^H[1-6]$/.test(prev.tagName)
            || /(?:title|head|header|teacher|course|section|label)/i.test(prev.className || '')
            || Boolean(parsedTeacher)
            || /(?:课程|教师|老师|希望|建议|意见|评价)/.test(t);
          if (isHeadingLike) {
            sectionCandidates.push(t);
            if (parsedTeacher && !localTeacherName) {
              localTeacherName = parsedTeacher;
            }
          }
        }
      }
    }
    prev = prev.previousElementSibling;
  }

  if (ariaLabel) promptCandidates.push(ariaLabel);
  if (placeholder && !/^请输入|^请填写/.test(placeholder)) {
    promptCandidates.push(placeholder);
  } else if (placeholder && promptCandidates.length === 0) {
    promptCandidates.push(placeholder);
  }

  const questionPrompt = (promptCandidates.find(Boolean) || '').slice(0, 100);
  const sectionHeader = sectionCandidates.filter(s => s !== questionPrompt).slice(0, 2).join(' | ').slice(0, 120);

  if (!localTeacherName && localBlock && localBlock !== textarea) {
    localTeacherName = extractAdjacentFieldValue(
      localBlock,
      /^(?:任课教师|教师姓名|授课教师|被评教师|主讲教师|评价对象|被评人|教师|老师姓名)[：:]?$/
    );
  }
  if (!localTeacherName) {
    localTeacherName = extractTeacherNameFromText(questionPrompt) || extractTeacherNameFromText(sectionHeader);
  }

  const maxLength = (typeof textarea.maxLength === 'number' && textarea.maxLength > 0)
    ? textarea.maxLength
    : 0;

  return {
    textarea,
    questionPrompt,
    sectionHeader,
    localTeacherName,
    maxLength,
    kind: 'teacher_eval',
    resolvedTeacherName: '',
  };
}

/**
 * 对页面上所有空白主观题分类：
 * - 区分“评价老师”（多老师时每个老师独立一项）与“对课程的希望与建议”（每门课至多一项）
 */
function classifyTextareas(emptyTextareas, pageContext, doc) {
  const items = emptyTextareas.map(ta => extractTextareaMeta(ta, doc));

  // 为每个 textarea 计算属于“课程希望与建议”还是“评价老师”的语义分值
  items.forEach(item => {
    const prompt = item.questionPrompt || '';
    const section = item.sectionHeader || '';
    const combined = `${prompt} ${section}`.trim();

    let courseScore = 0;
    let teacherScore = 0;

    if (/(?:课程.{0,6}(?:希望|建议|意见|期望|改进|展望)|希望与建议|希望和建议|课程意见|课程建议|课程期望|课程改进)/.test(prompt)) {
      courseScore += 5;
    }
    if (/课程/.test(combined) && /(?:希望|建议|意见|期望|改进|展望)/.test(prompt)) {
      courseScore += 3;
    }
    if (/(?:课程总体|课程整体|课程评价|对课程)/.test(section) && /(?:希望|建议|意见|期望|感想|看法)/.test(prompt)) {
      courseScore += 3;
    }
    if (/(?:希望|建议|意见|期望)/.test(prompt) && !/(?:老师|教师|教授|讲师|授课|教学|讲课)/.test(combined)) {
      courseScore += 1;
    }

    if (/(?:评价老师|评价教师|教师评价|对.{0,8}(?:老师|教师)|(?:老师|教师).{0,8}(?:评价|亮点|方面|意见|建议|印象|优点)|任课教师|授课教师|师德)/.test(prompt)) {
      teacherScore += 5;
    }
    if (/(?:老师|教师|教授|副教授|讲师|授课|讲课)/.test(combined) || Boolean(item.localTeacherName)) {
      teacherScore += 3;
    }

    item.courseScore = courseScore;
    item.teacherScore = teacherScore;
  });

  // 规则约束：每门课至多只有一个“对课程的希望与建议”填空
  let courseCandidates = items.filter(it => it.courseScore > 0 && it.courseScore > it.teacherScore);
  if (courseCandidates.length === 0 && items.length >= 2) {
    const hasExplicitTeacher = items.some(it => it.teacherScore > 0);
    if (hasExplicitTeacher) {
      courseCandidates = items.filter(
        it => it.teacherScore === 0 && /(?:希望|建议|意见|期望|课程)/.test(`${it.questionPrompt} ${it.sectionHeader}`)
      );
    }
  }

  if (courseCandidates.length > 0) {
    // 选出得分差最高者；若并列，优先取靠后的（通常“对课程的希望与建议”在表单末尾）
    let bestCourseItem = courseCandidates[0];
    let bestMargin = bestCourseItem.courseScore - bestCourseItem.teacherScore;
    for (let i = 1; i < courseCandidates.length; i++) {
      const candidate = courseCandidates[i];
      const margin = candidate.courseScore - candidate.teacherScore;
      if (margin >= bestMargin) {
        bestCourseItem = candidate;
        bestMargin = margin;
      }
    }
    bestCourseItem.kind = 'course_suggestion';
  }

  // 为所有“评价老师”填空解析对应的教师姓名（实时 DOM 优先，多老师时严格避免张冠李戴）
  const teacherItems = items.filter(it => it.kind === 'teacher_eval');
  const hasAnyLocalTeacher = teacherItems.some(it => Boolean(it.localTeacherName));
  const allowPageTeacherFallback = Boolean(pageContext && (pageContext.teacherFromDom || !hasAnyLocalTeacher));
  const pageTeachers = allowPageTeacherFallback ? splitTeacherNames(pageContext && pageContext.teacherName) : [];

  teacherItems.forEach((item, idx) => {
    if (item.localTeacherName) {
      item.resolvedTeacherName = item.localTeacherName;
    } else if (teacherItems.length === 1 && pageTeachers.length === 1) {
      item.resolvedTeacherName = pageTeachers[0];
    } else if (teacherItems.length > 1 && pageTeachers.length === teacherItems.length) {
      item.resolvedTeacherName = pageTeachers[idx];
    } else {
      item.resolvedTeacherName = '';
    }
  });

  return items;
}

/**
 * 填答主观题：
 * - 评价老师（支持多老师分别生成独立评语）：已配 API Key 用 AI 生成（失败回退预设），未配 Key 用预设好评不重复轮换
 * - 对课程的希望与建议（每门课至多一项）：已配 API Key 用 AI 生成，未配 Key（或 AI 失败）保持留空
 */
async function processTextareas() {
  let count = 0;
  const doc = getPageDocument();
  const emptyTextareas = Array.from(doc.querySelectorAll('textarea')).filter(
    textarea => isElementVisible(textarea) && !textarea.value.trim()
  );

  if (emptyTextareas.length === 0) {
    return 0;
  }

  const cfg = getCommentConfig();
  const aiEnabled = isAIReady(cfg);
  const presetsEnabled = Boolean(cfg.usePresets);

  if (!aiEnabled && !presetsEnabled) {
    console.log('[AutoEval] 已关闭 AI 与预设好评填充，所有主观填空题均保持留空。');
    setStatusDetail('主观题已按设置全部留空');
    return 0;
  }

  const pageContext = extractEvalPageContext(doc);
  const recentComments = getRecentComments();
  const usedInPage = new Set();

  const items = classifyTextareas(emptyTextareas, pageContext, doc);
  const teacherTotal = items.filter(it => it.kind === 'teacher_eval').length;
  let teacherDone = 0;

  // 为同一页的多位老师打乱侧重角度，避免相邻老师评语雷同
  const shuffledFocusHints = LLM_FOCUS_HINTS.slice();
  for (let i = shuffledFocusHints.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = shuffledFocusHints[i];
    shuffledFocusHints[i] = shuffledFocusHints[j];
    shuffledFocusHints[j] = tmp;
  }

  for (let i = 0; i < items.length; i++) {
    if (getShareData(STATE_KEY) !== 'running') {
      break;
    }

    const item = items[i];

    // 1. 对课程的希望与建议（未配置 API Key 时留空）
    if (item.kind === 'course_suggestion') {
      if (!aiEnabled) {
        console.log('[AutoEval] 未配置 API Key，已留空“对课程的希望与建议”填空:', item.questionPrompt || '(课程建议)');
        continue;
      }

      setStatusDetail('AI 生成课程希望与建议...');
      keepAlive();
      try {
        const suggestionText = await generateLLMComment(
          cfg,
          {
            kind: 'course_suggestion',
            courseName: pageContext.courseName,
            questionPrompt: item.questionPrompt,
          },
          recentComments,
          item.maxLength
        );
        console.log('[AutoEval] AI 生成课程建议成功:', suggestionText);
        setNativeTextareaValue(item.textarea, suggestionText);
        usedInPage.add(suggestionText);
        recentComments.push(suggestionText);
        recordRecentComment(suggestionText);
        setStatusDetail('AI 课程建议已填入');
        count++;
      } catch (e) {
        console.warn('[AutoEval] AI 课程建议生成失败，该选填项保持留空:', e);
        setStatusDetail('AI 课程建议异常，已留空');
      }
      keepAlive();
      continue;
    }

    // 2. 评价老师（支持多老师分别生成）
    teacherDone++;
    const focusHint = shuffledFocusHints[(teacherDone - 1) % shuffledFocusHints.length];
    const teacherTag = item.resolvedTeacherName ? ` · ${item.resolvedTeacherName}` : '';

    let commentText = '';
    if (aiEnabled) {
      setStatusDetail(`AI 生成教师评语 (${teacherDone}/${teacherTotal})${teacherTag}...`);
      keepAlive();
      try {
        commentText = await generateLLMComment(
          cfg,
          {
            kind: 'teacher_eval',
            courseName: pageContext.courseName,
            teacherName: item.resolvedTeacherName,
            questionPrompt: item.questionPrompt,
            focusHint: focusHint,
          },
          recentComments,
          item.maxLength
        );
        console.log(`[AutoEval] AI 生成教师评语成功${teacherTag}:`, commentText);
        setStatusDetail(`AI 教师评语已填入 (${teacherDone}/${teacherTotal})`);
      } catch (e) {
        if (presetsEnabled) {
          console.warn(`[AutoEval] AI 教师评语生成失败${teacherTag}，已自动回退至预设评语:`, e);
          commentText = pickNextPresetPraise(cfg.presets, usedInPage, item.maxLength);
          setStatusDetail('AI 请求异常，已用预设兜底');
        } else {
          console.warn(`[AutoEval] AI 教师评语生成失败${teacherTag}且已关闭预设兜底，保持留空:`, e);
          setStatusDetail('AI 请求异常，已按设置留空');
          keepAlive();
          continue;
        }
      }
      keepAlive();
    } else if (presetsEnabled) {
      commentText = pickNextPresetPraise(cfg.presets, usedInPage, item.maxLength);
      setStatusDetail(`已填入预设教师评语 (${teacherDone}/${teacherTotal})`);
    } else {
      continue;
    }

    setNativeTextareaValue(item.textarea, commentText);
    if (item.resolvedTeacherName) {
      recordSeenTeacherName(item.resolvedTeacherName);
    }
    usedInPage.add(commentText);
    recentComments.push(commentText);
    recordRecentComment(commentText);
    count++;
  }

  return count;
}

/**
 * 异步轮询点击“提交”按钮并确认弹窗
 */
async function submitAndConfirm() {
  const doc = getPageDocument();
  const win = getPageWindow();

  // 查找“提交”按钮
  const submitBtn = (() => {
    const btns = Array.from(doc.querySelectorAll('button, a, .ivu-btn'));
    for (const btn of btns) {
      if (!isElementVisible(btn)) continue;
      const text = btn.textContent.trim();
      if (text === '提交' || text === 'Submit') {
        return btn;
      }
    }
    return null;
  })();

  if (!submitBtn) {
    console.error("[AutoEval] 未找到提交按钮");
    return false;
  }

  submitBtn.click();
  keepAlive();
  await sleep(CONFIG.delay);

  // 轮询查找并点击“确定”/“确认”确认按钮（由于 iview 弹窗有渐变动画延迟）
  for (let i = 0; i < 10; i++) {
    const confirmBtn = (() => {
      const elList = Array.from(doc.querySelectorAll('button, a, .ivu-btn, span'));
      for (const el of elList) {
        if (!isElementVisible(el)) continue;
        const text = el.textContent.trim();
        if (text === '确定' || text === 'OK' || text === '确认' || text === 'ok') {
          return el;
        }
      }
      return null;
    })();

    if (confirmBtn) {
      // 更新完成计数并立即清空当前课程缓存，防止串入下一门课/下一位老师
      let completedCount = parseInt(getShareData(COMPLETED_COUNT_KEY) || '0', 10);
      setShareData(COMPLETED_COUNT_KEY, (completedCount + 1).toString());
      clearCurrentCourseInfo();

      confirmBtn.click();
      keepAlive();
      await sleep(CONFIG.pageLoadDelay); // 等待跳转返回
      return true;
    }
    await sleep(300); // 每 300ms 检查一次
  }

  console.error("[AutoEval] 未找到弹出的确定按钮，提交可能失败。");
  return false;
}

/**
 * 寻找“返回”按钮
 */
function findBackButton() {
  const doc = getPageDocument();
  const btns = Array.from(doc.querySelectorAll('button, a, .ivu-btn'));
  for (const btn of btns) {
    if (!isElementVisible(btn)) continue;
    const text = btn.textContent.trim();
    if (text === '返回' || text === '返回列表' || text === 'Back') {
      return btn;
    }
  }
  return null;
}

/**
 * 页面判断辅助函数：彻底去除 URL 绑定，纯依靠当前屏幕可见的 DOM 特征来进行判断
 */
function isParentListPage() {
  const doc = getPageDocument();
  // 一级任务分类列表页包含“任务名称”、“总评数”、“已评数”等可见列头
  const hasTaskHeaders = Array.from(doc.querySelectorAll('th')).some(th => {
    if (!isElementVisible(th)) return false;
    const text = th.textContent.trim();
    return text.includes('任务名称') || text.includes('总评数') || text.includes('已评数');
  });
  return hasTaskHeaders;
}

function isChildListPage() {
  const doc = getPageDocument();
  // 二级具体课程列表页包含“教师姓名”、“课程代码”或“课程名称”等可见列头
  const hasCourseHeaders = Array.from(doc.querySelectorAll('th')).some(th => {
    if (!isElementVisible(th)) return false;
    const text = th.textContent.trim();
    return text.includes('教师姓名') || text.includes('课程代码') || text.includes('课程名称');
  });
  return hasCourseHeaders;
}

function isAnswerPage() {
  const doc = getPageDocument();
  // 必须是当前屏幕真正可见的滑动条或单选组，防止 SPA 框架隐藏缓存干扰
  const hasVisibleSlider = Array.from(doc.querySelectorAll('.ivu-slider')).some(isElementVisible);
  if (hasVisibleSlider) return true;
  return Array.from(doc.querySelectorAll('.ivu-radio-group')).some(isElementVisible);
}

/**
 * 评教页面 (学生答题页) 的自动化执行流
 */
async function handleAnswerPage() {
  console.log("[AutoEval] 进入评教表单填写流程...");
  await sleep(CONFIG.pageLoadDelay);

  // 1. 处理选择题 (Radio)
  processRadioButtons();
  keepAlive();
  await sleep(CONFIG.delay);

  // 2. 处理滑动条 (Slider)
  processSliders();
  keepAlive();
  await sleep(CONFIG.delay);

  // 3. 处理主观题 (Textarea：支持预设好评轮换或大模型生成独特简短评语)
  await processTextareas();
  keepAlive();
  if (getShareData(STATE_KEY) !== 'running') return;
  await sleep(CONFIG.delay);

  // 4. 提交表单
  if (getShareData(STATE_KEY) !== 'running') return;
  await submitAndConfirm();
  setStatusDetail('');
}

/**
 * 二级列表页面 (具体课程选择页) 的自动化执行流
 */
async function handleListPage() {
  console.log("[AutoEval] 进入二级课程列表页，正在寻找可评教课程...");
  clearCurrentCourseInfo();
  await sleep(CONFIG.pageLoadDelay);
  const doc = getPageDocument();

  // 精准寻找表格内的 "去评价" 按钮，且排除已评价行与页面上无关的标题文字
  const evalBtn = (() => {
    const btns = Array.from(doc.querySelectorAll('button, a, .ivu-btn'));
    for (const btn of btns) {
      if (!isElementVisible(btn)) continue;
      const text = btn.textContent.trim();
      if (text === '去评价') {
        const row = btn.closest('tr');
        if (row && isElementVisible(row)) {
          // 确认这行课程状态不是“已评价”
          if (!row.textContent.includes('已评价')) {
            if (!btn.disabled && !btn.classList.contains('ivu-btn-disabled')) {
              return btn;
            }
          }
        }
      }
    }
    return null;
  })();

  if (evalBtn) {
    console.log("[AutoEval] 找到待评教课程按钮，点击进入...");
    saveCurrentCourseInfoFromRow(evalBtn.closest('tr'), doc);
    evalBtn.click();
    keepAlive();
  } else {
    // 当前类别的所有课程已评教完成，点击“返回”按钮回到一级分类列表
    console.log("[AutoEval] 当前类别的课程均已评完，尝试返回上一级类别列表...");
    backAttempts++;
    
    const win = getPageWindow();
    let navigated = false;
    
    if (backAttempts === 1) {
      // 第一次尝试：优先调用页面原生 Vue 实例上的 returnLastPage 方法
      if (win.myVue && typeof win.myVue.returnLastPage === 'function') {
        try {
          console.log("[AutoEval] 第一次尝试：直接调用 myVue.returnLastPage()...");
          win.myVue.returnLastPage();
          navigated = true;
        } catch (e) {
          console.error("[AutoEval] 调用 myVue.returnLastPage 失败:", e);
        }
      }
      
      // 兜底 1：点击物理返回按钮
      if (!navigated) {
        const backBtn = findBackButton();
        if (backBtn) {
          console.log("[AutoEval] 第一次尝试：未找到或调用 Vue 方法失败，点击返回按钮...");
          backBtn.click();
          navigated = true;
        }
      }
    } else if (backAttempts === 2) {
      // 第二次尝试：派发完整的 MouseEvent 模拟点击返回按钮
      const backBtn = findBackButton();
      if (backBtn) {
        console.log("[AutoEval] 第二次尝试：模拟完整 MouseEvent 点击返回按钮...");
        try {
          const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: win });
          const mouseup = new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: win });
          const click = new MouseEvent('click', { bubbles: true, cancelable: true, view: win });
          backBtn.dispatchEvent(mousedown);
          backBtn.dispatchEvent(mouseup);
          backBtn.dispatchEvent(click);
          navigated = true;
        } catch (e) {
          console.error("[AutoEval] 模拟派发 MouseEvent 失败:", e);
          backBtn.click();
          navigated = true;
        }
      }
    } else {
      // 第三次及以后尝试：强制改变 Location 进行硬重定向兜底
      try {
        const baseUrl = win.baseUrl || '/jwxt/mk/evaluation/';
        const targetUrl = baseUrl + "studentAssess/studentEvaluationTaskPage";
        console.log("[AutoEval] 第三次及后续尝试：强制修改 URL 重定向到一级列表页 ->", targetUrl);
        win.location.href = targetUrl;
        navigated = true;
      } catch (e) {
        console.error("[AutoEval] 强制重定向失败:", e);
      }
    }
    
    // 如果没有任何方法可以发起返回操作，直接结束
    if (!navigated && backAttempts > 3) {
      console.log("[AutoEval] 尝试多次均无法返回，且无法重定向，直接结束。");
      setShareData(STATE_KEY, 'completed');
    }
  }
}

/**
 * 一级列表页面 (任务分类页) 的自动化执行流
 */
async function handleParentListPage() {
  console.log("[AutoEval] 进入一级任务列表页，正在寻找未完成的评教类别...");
  clearCurrentCourseInfo();
  await sleep(CONFIG.pageLoadDelay);
  const doc = getPageDocument();

  // 动态获取“总评数”和“已评数”的列索引，防止表格列发生变动
  let totalIndex = 5;
  let completedIndex = 6;
  
  const headers = Array.from(doc.querySelectorAll('th')).map(th => th.textContent.trim());
  const foundTotalIdx = headers.findIndex(h => h.includes('总评') || h.includes('总数'));
  const foundCompletedIdx = headers.findIndex(h => h.includes('已评') || h.includes('已完成'));
  
  if (foundTotalIdx !== -1) totalIndex = foundTotalIdx;
  if (foundCompletedIdx !== -1) completedIndex = foundCompletedIdx;

  // 解析表格，对比已评数与总评数，寻找未完成的行
  const evalBtn = (() => {
    const rows = Array.from(doc.querySelectorAll('tr'));
    for (const row of rows) {
      if (!isElementVisible(row)) continue;
      const tds = row.querySelectorAll('td');
      const minLength = Math.max(totalIndex, completedIndex) + 1;
      if (tds.length >= minLength) {
        const total = parseInt(tds[totalIndex].textContent.trim(), 10);
        const completed = parseInt(tds[completedIndex].textContent.trim(), 10);
        if (!isNaN(total) && !isNaN(completed) && completed < total) {
          const btn = row.querySelector('button, a, .ivu-btn');
          if (btn && isElementVisible(btn) && !btn.disabled && !btn.classList.contains('ivu-btn-disabled')) {
            const text = btn.textContent.trim();
            if (text === '去评价') {
              return btn;
            }
          }
        }
      }
    }
    return null;
  })();

  if (evalBtn) {
    console.log("[AutoEval] 找到未完成类别，正在点击进入中...");
    evalBtn.click();
    keepAlive();
  } else {
    console.log("[AutoEval] 所有评教任务全部完成！");
    setShareData(STATE_KEY, 'completed');
  }
}

/**
 * iframe 执行主入口（轮询检测）
 */
let iframeLogicExecuted = false;
let lastActionTime = 0;
const ACTION_COOLDOWN = 3000; // 动作冷却，单位毫秒。防止 SPA 框架因 DOM 刷新不及时产生多次重复点击

async function runIframeLogic() {
  if (iframeLogicExecuted) return;

  // 判断冷却时间
  const now = Date.now();
  if (now - lastActionTime < ACTION_COOLDOWN) return;

  const state = getShareData(STATE_KEY);
  if (state !== 'running') return;

  iframeLogicExecuted = true;
  try {
    if (isAnswerPage()) {
      lastActionTime = Date.now();
      await handleAnswerPage();
    } else if (isParentListPage()) {
      lastActionTime = Date.now();
      await handleParentListPage();
    } else if (isChildListPage()) {
      lastActionTime = Date.now();
      await handleListPage();
    }
  } catch (e) {
    console.error("[AutoEval] 自动评教流程异常:", e);
  } finally {
    iframeLogicExecuted = false;
  }
}

/**
 * 创建主窗口悬浮窗 UI（包含评语预设与可选大模型配置）
 */
function createFloatingPanel() {
  const doc = getPageDocument();

  const old = doc.getElementById('auto-eval-panel');
  if (old) old.remove();

  const cfg = getCommentConfig();
  const providerOptionsHtml = Object.keys(LLM_PROVIDERS).map(key => {
    const selected = cfg.provider === key ? ' selected' : '';
    return `<option value="${key}"${selected}>${LLM_PROVIDERS[key].name}</option>`;
  }).join('');
  const thinkingOptionsHtml = Object.keys(THINKING_LEVELS).map(key => {
    const selected = cfg.thinkingLevel === key ? ' selected' : '';
    return `<option value="${key}"${selected}>${THINKING_LEVELS[key].label}</option>`;
  }).join('');

  const panel = doc.createElement('div');
  panel.id = 'auto-eval-panel';
  panel.innerHTML = `
    <div id="eval-panel-card" style="
      position: fixed;
      top: 20px;
      right: 20px;
      z-index: 99999;
      background: #ffffff;
      border: 1px solid #d5e2dc;
      border-radius: 12px;
      box-shadow: 0 8px 28px rgba(15, 35, 25, 0.12);
      padding: 14px 16px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
      width: 248px;
      max-height: calc(100vh - 40px);
      overflow-y: auto;
      box-sizing: border-box;
      color: #1f2937;
      transition: width 0.2s ease;
    ">
      <div id="eval-panel-header" style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px;">
        <div id="eval-drag-handle" style="
          font-size: 15px;
          font-weight: 600;
          color: #1a7f5a;
          cursor: move;
          user-select: none;
          display: flex;
          align-items: center;
          gap: 6px;
          flex: 1;
        ">
          <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#1a7f5a;"></span>
          <span>中大自动评教</span>
        </div>
        <button id="eval-minimize-btn" type="button" title="最小化" style="
          background: transparent;
          border: none;
          font-size: 16px;
          line-height: 1;
          padding: 2px 6px;
          cursor: pointer;
          color: #8c9993;
          user-select: none;
          border-radius: 4px;
        ">−</button>
      </div>

      <div id="eval-main-body">
        <div id="eval-status" style="
          font-size: 13px;
          color: #4b5563;
          text-align: center;
          margin-bottom: 4px;
          line-height: 1.4;
        ">等待开始...</div>

        <div id="eval-mode-hint" style="
          font-size: 11px;
          color: #6b7280;
          text-align: center;
          margin-bottom: 12px;
          line-height: 1.4;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        "></div>

        <button id="eval-start-btn" type="button" style="
          width: 100%;
          padding: 9px 0;
          background: #1a7f5a;
          color: #ffffff;
          border: none;
          border-radius: 8px;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          user-select: none;
          transition: background 0.15s ease;
        ">开始评教</button>

        <button id="eval-settings-toggle" type="button" style="
          width: 100%;
          margin-top: 8px;
          padding: 6px 8px;
          background: #f6f9f7;
          color: #374151;
          border: 1px solid #e2ebe6;
          border-radius: 7px;
          font-size: 12px;
          cursor: pointer;
          user-select: none;
        ">评语与 AI 设置 ▾</button>

        <div id="eval-settings-drawer" style="
          display: none;
          margin-top: 12px;
          padding-top: 12px;
          border-top: 1px solid #e7eeea;
          font-size: 12px;
          color: #374151;
        ">
          <label style="
            display: flex;
            align-items: center;
            gap: 6px;
            font-weight: 600;
            color: #1f2937;
            cursor: pointer;
            margin-bottom: 8px;
            user-select: none;
          ">
            <input id="eval-ai-enabled" type="checkbox" style="margin: 0; accent-color: #1a7f5a; cursor: pointer;" />
            <span>启用大模型生成独特短评（可选）</span>
          </label>

          <div style="margin-bottom: 8px;">
            <div style="color: #6b7280; margin-bottom: 3px;">模型服务商</div>
            <select id="eval-ai-provider" style="
              width: 100%;
              height: 30px;
              margin: 0;
              padding: 4px 8px;
              border: 1px solid #d1ddd7;
              border-radius: 6px;
              font-size: 12px;
              background: #fff;
              color: #1f2937;
              box-sizing: border-box;
              font-family: inherit;
            ">${providerOptionsHtml}</select>
          </div>

          <div style="margin-bottom: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 3px;">
              <span style="color: #6b7280;">API Key（留空则仅用预设）</span>
              <button id="eval-key-visibility" type="button" style="
                background: none;
                border: none;
                color: #1a7f5a;
                font-size: 11px;
                padding: 0;
                margin: 0;
                cursor: pointer;
                user-select: none;
              ">显示</button>
            </div>
            <input id="eval-ai-key" type="password" autocomplete="off" placeholder="sk-...（可选）" style="
              width: 100%;
              height: 30px;
              margin: 0;
              padding: 4px 8px;
              border: 1px solid #d1ddd7;
              border-radius: 6px;
              font-size: 12px;
              box-sizing: border-box;
              color: #1f2937;
              background: #fff;
              font-family: inherit;
            " />
          </div>

          <div style="margin-bottom: 7px;">
            <div style="color: #6b7280; margin-bottom: 3px;">模型名称</div>
            <input id="eval-ai-model" type="text" placeholder="例如 deepseek-flash / claude-sonnet-5-5" style="
              width: 100%;
              height: 30px;
              margin: 0;
              padding: 4px 8px;
              border: 1px solid #d1ddd7;
              border-radius: 6px;
              font-size: 12px;
              box-sizing: border-box;
              color: #1f2937;
              background: #fff;
              font-family: inherit;
            " />
          </div>

          <div style="margin-bottom: 7px;">
            <div style="color: #6b7280; margin-bottom: 3px;">思考强度（更高可降低幻觉与串名）</div>
            <select id="eval-ai-thinking" style="
              width: 100%;
              height: 30px;
              margin: 0;
              padding: 4px 8px;
              border: 1px solid #d1ddd7;
              border-radius: 6px;
              font-size: 12px;
              background: #fff;
              color: #1f2937;
              box-sizing: border-box;
              font-family: inherit;
            ">${thinkingOptionsHtml}</select>
          </div>

          <div style="margin-bottom: 8px;">
            <div style="color: #6b7280; margin-bottom: 3px;">接口地址 (Base URL)</div>
            <input id="eval-ai-baseurl" type="text" placeholder="https://api.deepseek.com/v1" style="
              width: 100%;
              height: 30px;
              margin: 0;
              padding: 4px 8px;
              border: 1px solid #d1ddd7;
              border-radius: 6px;
              font-size: 12px;
              box-sizing: border-box;
              color: #1f2937;
              background: #fff;
              font-family: inherit;
            " />
          </div>

          <div style="border-top: 1px solid #eef3f0; padding-top: 9px; margin-bottom: 8px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
              <label style="display: flex; align-items: center; gap: 6px; font-weight: 600; color: #1f2937; cursor: pointer; user-select: none;">
                <input id="eval-presets-enabled" type="checkbox" style="margin: 0; accent-color: #1a7f5a; cursor: pointer;" />
                <span>启用预设好评（关则留空）</span>
              </label>
              <button id="eval-reset-presets" type="button" style="
                background: none;
                border: none;
                color: #1a7f5a;
                font-size: 11px;
                padding: 0;
                cursor: pointer;
                user-select: none;
              ">恢复默认</button>
            </div>
            <div id="eval-presets-box">
              <textarea id="eval-presets-input" rows="3" style="
                width: 100%;
                padding: 6px 8px;
                border: 1px solid #d1ddd7;
                border-radius: 6px;
                font-size: 11px;
                line-height: 1.5;
                box-sizing: border-box;
                color: #1f2937;
                resize: vertical;
                font-family: inherit;
              "></textarea>
              <div style="font-size: 11px; color: #6b7280; margin-top: 3px; line-height: 1.45;">
                每行一条；关闭此项且未启用 AI 时，全部简答题留空；开启 AI 时关闭此项则异常不填预设。
              </div>
            </div>
          </div>

          <div style="display: flex; gap: 8px; margin-top: 10px;">
            <button id="eval-test-ai-btn" type="button" style="
              flex: 1;
              padding: 6px 0;
              background: #ffffff;
              color: #1a7f5a;
              border: 1px solid #1a7f5a;
              border-radius: 6px;
              font-size: 12px;
              cursor: pointer;
              user-select: none;
            ">测试生成</button>
            <button id="eval-save-cfg-btn" type="button" style="
              flex: 1;
              padding: 6px 0;
              background: #1a7f5a;
              color: #ffffff;
              border: 1px solid #1a7f5a;
              border-radius: 6px;
              font-size: 12px;
              font-weight: 500;
              cursor: pointer;
              user-select: none;
            ">保存设置</button>
          </div>

          <div id="eval-cfg-feedback" style="
            display: none;
            margin-top: 8px;
            padding: 7px 8px;
            border-radius: 6px;
            font-size: 11px;
            line-height: 1.45;
            word-break: break-word;
            background: #f6f9f7;
            color: #374151;
            border: 1px solid #e2ebe6;
          "></div>
        </div>
      </div>
    </div>
  `;

  doc.body.appendChild(panel);

  const inner = doc.getElementById('eval-panel-card');
  const headerBar = doc.getElementById('eval-panel-header');
  const mainBody = doc.getElementById('eval-main-body');
  const startBtn = doc.getElementById('eval-start-btn');
  const statusEl = doc.getElementById('eval-status');
  const modeHintEl = doc.getElementById('eval-mode-hint');
  const minimizeBtn = doc.getElementById('eval-minimize-btn');
  const dragHandle = doc.getElementById('eval-drag-handle');

  const settingsToggleBtn = doc.getElementById('eval-settings-toggle');
  const settingsDrawer = doc.getElementById('eval-settings-drawer');
  const aiEnabledInput = doc.getElementById('eval-ai-enabled');
  const aiProviderSelect = doc.getElementById('eval-ai-provider');
  const aiKeyInput = doc.getElementById('eval-ai-key');
  const keyVisibilityBtn = doc.getElementById('eval-key-visibility');
  const aiModelInput = doc.getElementById('eval-ai-model');
  const aiThinkingSelect = doc.getElementById('eval-ai-thinking');
  const aiBaseUrlInput = doc.getElementById('eval-ai-baseurl');
  const presetsEnabledInput = doc.getElementById('eval-presets-enabled');
  const presetsBox = doc.getElementById('eval-presets-box');
  const presetsInput = doc.getElementById('eval-presets-input');
  const resetPresetsBtn = doc.getElementById('eval-reset-presets');
  const testAiBtn = doc.getElementById('eval-test-ai-btn');
  const saveCfgBtn = doc.getElementById('eval-save-cfg-btn');
  const feedbackEl = doc.getElementById('eval-cfg-feedback');

  function syncPresetsBoxVisual() {
    const enabled = presetsEnabledInput.checked;
    presetsBox.style.opacity = enabled ? '1' : '0.5';
  }

  // 初始化表单值
  function populateSettingsForm(c) {
    aiEnabledInput.checked = Boolean(c.useAI);
    presetsEnabledInput.checked = Boolean(c.usePresets);
    aiProviderSelect.value = LLM_PROVIDERS[c.provider] ? c.provider : 'custom';
    aiKeyInput.value = c.apiKey || '';
    aiModelInput.value = c.model || '';
    aiThinkingSelect.value = resolveThinkingLevel(c);
    aiBaseUrlInput.value = c.baseUrl || '';
    presetsInput.value = (c.presets || DEFAULT_PRESET_PRAISES).join('\n');
    syncPresetsBoxVisual();
  }

  function showFeedback(message, isError) {
    feedbackEl.style.display = 'block';
    feedbackEl.textContent = message;
    if (isError) {
      feedbackEl.style.background = '#fdf3f2';
      feedbackEl.style.borderColor = '#f2c8c5';
      feedbackEl.style.color = '#9f2c24';
    } else {
      feedbackEl.style.background = '#f4f8f6';
      feedbackEl.style.borderColor = '#d7e7df';
      feedbackEl.style.color = '#1f513d';
    }
    inner.scrollTop = inner.scrollHeight;
  }

  function readAndSaveSettings() {
    const saved = saveCommentConfig({
      useAI: aiEnabledInput.checked,
      usePresets: presetsEnabledInput.checked,
      provider: aiProviderSelect.value,
      apiKey: aiKeyInput.value.trim(),
      model: aiModelInput.value.trim(),
      thinkingLevel: aiThinkingSelect.value,
      baseUrl: aiBaseUrlInput.value.trim(),
      presets: parsePresetLines(presetsInput.value),
    });
    // 重置预设洗牌袋以便立即生效
    setShareJSON(PRESET_BAG_KEY, []);
    updateModeHint(getShareData(STATE_KEY));
    return saved;
  }

  function updateModeHint(state) {
    const detail = state === 'running' ? getStatusDetail() : '';
    if (detail) {
      modeHintEl.textContent = detail;
      modeHintEl.style.color = '#1a7f5a';
      return;
    }
    const c = getCommentConfig();
    if (isAIReady(c)) {
      const tShort = THINKING_LEVELS[resolveThinkingLevel(c)].shortLabel;
      const prefix = c.usePresets ? 'AI' : '仅 AI';
      modeHintEl.textContent = `评语：${prefix} · ${c.model}（${tShort}）`;
      modeHintEl.style.color = '#1a7f5a';
    } else if (!c.usePresets) {
      modeHintEl.textContent = '评语：主观题全部留空';
      modeHintEl.style.color = '#6b7280';
    } else if (c.useAI && !c.apiKey) {
      modeHintEl.textContent = `评语：未填 Key，自动用预设 (${c.presets.length} 条)`;
      modeHintEl.style.color = '#9a6700';
    } else {
      modeHintEl.textContent = `评语：预设好评轮换 (${c.presets.length} 条)`;
      modeHintEl.style.color = '#6b7280';
    }
  }

  populateSettingsForm(cfg);

  // 折叠/展开设置抽屉
  let settingsOpen = false;
  settingsToggleBtn.addEventListener('click', () => {
    settingsOpen = !settingsOpen;
    settingsDrawer.style.display = settingsOpen ? 'block' : 'none';
    settingsToggleBtn.textContent = settingsOpen ? '收起评语设置 ▴' : '评语与 AI 设置 ▾';
    inner.style.width = settingsOpen ? '312px' : '248px';
  });

  // 切换服务商时自动填充推荐接口与模型
  aiProviderSelect.addEventListener('change', () => {
    const preset = LLM_PROVIDERS[aiProviderSelect.value];
    if (preset && aiProviderSelect.value !== 'custom') {
      aiBaseUrlInput.value = preset.baseUrl;
      aiModelInput.value = preset.model;
    } else {
      aiBaseUrlInput.focus();
    }
  });

  // 首次填入 API Key 时自动勾选启用 AI，减少漏勾操作
  let hadApiKey = Boolean(cfg.apiKey);
  aiKeyInput.addEventListener('input', () => {
    const val = aiKeyInput.value.trim();
    if (val && !hadApiKey) {
      aiEnabledInput.checked = true;
      hadApiKey = true;
    } else if (!val) {
      hadApiKey = false;
    }
  });

  // 切换 API Key 明文/密文显示
  keyVisibilityBtn.addEventListener('click', () => {
    const isPassword = aiKeyInput.type === 'password';
    aiKeyInput.type = isPassword ? 'text' : 'password';
    keyVisibilityBtn.textContent = isPassword ? '隐藏' : '显示';
  });

  presetsEnabledInput.addEventListener('change', syncPresetsBoxVisual);

  // 恢复默认预设
  resetPresetsBtn.addEventListener('click', () => {
    presetsInput.value = DEFAULT_PRESET_PRAISES.join('\n');
    showFeedback(`已恢复 ${DEFAULT_PRESET_PRAISES.length} 条默认好评（点击“保存设置”生效）。`, false);
  });

  // 保存设置
  saveCfgBtn.addEventListener('click', () => {
    const saved = readAndSaveSettings();
    if (isAIReady(saved)) {
      const tShort = THINKING_LEVELS[resolveThinkingLevel(saved)].shortLabel;
      const fallbackDesc = saved.usePresets ? `异常时回退 ${saved.presets.length} 条预设` : '异常时保持留空';
      showFeedback(`已保存：将使用 ${saved.model}（${tShort}）生成独特短评，${fallbackDesc}。`, false);
    } else if (!saved.usePresets) {
      showFeedback('已保存：已关闭 AI 与预设好评，所有主观简答题将全部留空。', false);
    } else if (saved.useAI && !saved.apiKey) {
      showFeedback(`已保存：暂未填写 API Key，将自动使用 ${saved.presets.length} 条预设好评轮换。`, false);
    } else {
      showFeedback(`已保存：将随机轮换 ${saved.presets.length} 条预设好评。`, false);
    }
  });

  // 测试大模型评语生成
  testAiBtn.addEventListener('click', async () => {
    const saved = readAndSaveSettings();
    if (!saved.apiKey) {
      showFeedback('请先填写 API Key 再测试大模型生成；不填 Key 时将直接使用预设好评。', true);
      return;
    }
    if (!saved.baseUrl || !saved.model) {
      showFeedback('请填写完整的模型名称与接口地址 (Base URL)。', true);
      return;
    }
    testAiBtn.disabled = true;
    testAiBtn.textContent = '生成中...';
    showFeedback('正在请求模型生成试写评语...', false);

    try {
      const sample = await generateLLMComment(
        saved,
        {
          courseName: '高等数学',
          teacherName: '陈老师',
          questionPrompt: '请对本课程教学或任课教师提出评价与建议',
        },
        [],
        120
      );
      showFeedback(`生成成功：${sample}`, false);
    } catch (e) {
      showFeedback(`测试失败：${e && e.message ? e.message : String(e)}`, true);
    } finally {
      testAiBtn.disabled = false;
      testAiBtn.textContent = '测试生成';
    }
  });

  // 最小化 / 展开悬浮窗
  let minimized = false;
  minimizeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    minimized = !minimized;
    mainBody.style.display = minimized ? 'none' : 'block';
    headerBar.style.marginBottom = minimized ? '0' : '10px';
    inner.style.width = minimized ? '168px' : (settingsOpen ? '312px' : '248px');
    minimizeBtn.textContent = minimized ? '+' : '−';
  });

  // 拖动功能
  let isDragging = false;
  let startX, startY, startLeft, startTop;

  dragHandle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    isDragging = true;
    const rect = inner.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    startLeft = rect.left;
    startTop = rect.top;
  });

  doc.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    inner.style.left = (startLeft + dx) + 'px';
    inner.style.top = (startTop + dy) + 'px';
    inner.style.right = 'auto';
  });

  doc.addEventListener('mouseup', () => {
    isDragging = false;
  });

  // 绑定主控制按钮事件
  startBtn.addEventListener('click', () => {
    const currentState = getShareData(STATE_KEY);
    if (currentState === 'running') {
      setShareData(STATE_KEY, 'idle');
      setStatusDetail('');
      clearCurrentCourseInfo();
      updateUI('idle');
    } else {
      // 启动前自动保存面板里可能未保存的设置修改，并清理上一轮残留的课程/评语缓存
      const activeCfg = readAndSaveSettings();
      const tShort = THINKING_LEVELS[resolveThinkingLevel(activeCfg)].shortLabel;
      const modeDesc = isAIReady(activeCfg)
        ? `大模型生成（${activeCfg.model} · ${tShort}，${activeCfg.usePresets ? '失败回退预设' : '失败保持留空'}）`
        : (activeCfg.usePresets
          ? `预设好评随机轮换（共 ${activeCfg.presets.length} 条，课程建议留空）`
          : '主观题全部留空（不填写任何评价文本框）');
      const confirmed = confirm(`请确保已切换到评教首页（任务分类列表页）！\n当前评语模式：${modeDesc}\n\n点击“确定”开始自动评教。`);
      if (confirmed) {
        clearRunCaches();
        setShareData(STATE_KEY, 'running');
        setShareData(COMPLETED_COUNT_KEY, '0');
        setStatusDetail('');
        keepAlive();
        updateUI('running');
      }
    }
  });

  // 根据当前状态更新 UI 显示
  function updateUI(state) {
    if (state === 'running') {
      startBtn.textContent = '停止评教';
      startBtn.style.background = '#c93b32';
      const count = getShareData(COMPLETED_COUNT_KEY) || '0';
      statusEl.textContent = `自动评教进行中... (已完成: ${count})`;
      statusEl.style.color = '#1a7f5a';
    } else if (state === 'completed') {
      startBtn.textContent = '开始评教';
      startBtn.style.background = '#1a7f5a';
      const count = getShareData(COMPLETED_COUNT_KEY) || '0';
      statusEl.textContent = `评教已完成！共 ${count} 门。`;
      statusEl.style.color = '#1a7f5a';
    } else {
      startBtn.textContent = '开始评教';
      startBtn.style.background = '#1a7f5a';
      statusEl.textContent = '等待开始...';
      statusEl.style.color = '#4b5563';
    }
    updateModeHint(state);
  }

  // 轮询监听共享存储状态变化以更新主悬浮窗
  setInterval(() => {
    const state = getShareData(STATE_KEY);
    updateUI(state);

    if (state === 'completed') {
      const count = getShareData(COMPLETED_COUNT_KEY) || '0';
      setShareData(STATE_KEY, 'idle');
      setStatusDetail('');
      if (typeof sweetAlert !== 'undefined') {
        sweetAlert(`评教已完成！\n共完成 ${count} 门课程的自动评教。`, { icon: 'success' });
      } else {
        alert(`评教已完成！\n共完成 ${count} 门课程的自动评教。`);
      }
      return;
    }

    // 检查超时限制
    if (state === 'running') {
      const lastAction = parseInt(getShareData(LAST_ACTION_TIME_KEY) || '0', 10);
      if (lastAction > 0 && Date.now() - lastAction > CONFIG.timeoutLimit) {
        // 超时直接停止脚本并提示用户，避免无限空转
        setShareData(STATE_KEY, 'idle');
        setStatusDetail('');
        updateUI('idle');
        if (typeof sweetAlert !== 'undefined') {
          sweetAlert("自动评教已自动停止。\n原因：脚本检测到评教逻辑未响应超过 30 秒（可能已全部评完，或网页加载超时）。", { icon: "warning" });
        } else {
          alert("自动评教已自动停止。原因：脚本检测到评教逻辑未响应超过 30 秒。");
        }
      }
    }
  }, CONFIG.checkInterval);

  updateUI(getShareData(STATE_KEY));
}

// 统一入口点
(function() {
  const win = getPageWindow();
  if (win.self === win.top) {
    // 顶级窗口：负责创建悬浮窗控制面板，不执行填表
    const doc = getPageDocument();
    if (!doc.documentElement.dataset.autoEvalLoaded) {
      doc.documentElement.dataset.autoEvalLoaded = 'true';
      createFloatingPanel();
    }
  } else {
    // 子 iframe：轮询执行自动评教
    setInterval(runIframeLogic, CONFIG.checkInterval);
  }
})();
