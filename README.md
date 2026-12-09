# 🎓 SYSU Auto Evaluation | 中山大学自动评教脚本

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Tampermonkey](https://img.shields.io/badge/Tampermonkey-Supported-green.svg)](#)

这是一个专为 **中山大学评教系统** 打造的高效、全自动学生评教脚本。基于最新的 Vue + iView 框架进行了全面重构，完美兼容当前评教系统环境。

**默认为全好评**

---

## ✨ 核心特性

- **📂 跨类别全自动遍历**：
  脚本支持从“一级任务分类页”开始，逐个点击未完成的类别，进入“二级课程列表页”，对所有未评教的老师进行填答。单类别评教结束后，自动点击“返回”退回上一级，并继续评教下一个类别，直至全校所有评教任务完全结束。
- **📊 动态表头数据比对**：
  自动扫描表格列头以定位“总评数”与“已评数”的位置，智能判断该分类或课程是否已完成评教，避免重复评教或死循环。
- **📝 iView 单选框与矩阵行自动填答**：
  支持单选框组（Radio Group）与表格矩阵单选行的自动定位，默认勾选最右侧最优秀的选项。
- **🎚️ Vue Slider 滑动题完美解决**：
  针对 iView 自定义滑动条（Slider）组件进行了深度穿透。优先通过 `unsafeWindow` 直接修改 Vue 内部状态（currentValue），并派发 input 和 change 事件，备用方案则模拟鼠标按下和抬起事件拉满滑块，确保表单顺利提交。
- **✍️ 主观题多模式自动填充（多教师适配 + 课程建议区分 + 可选大模型生成）**：
  - **多条通用好评预设轮换**：内置 10 条风格自然、适用于各类课程的正向评语，采用洗牌袋策略自动不重复轮换，并支持在悬浮窗中自由增删改或一键恢复默认。
  - **智能区分“评价老师”与“对课程的希望与建议”**：支持**多名任课教师**的合班/协同授课课程，自动识别每位老师的评价区块并分别生成不重复的独立评语；同时识别每门课唯一的“对课程的希望与建议”填空——已配置并启用 API Key 时由 AI 生成积极正面、无批评意味的课程寄语，未配置 API Key 时该项自动保持留空。
  - **可选填入 API Key 由大模型生成独特短评**：支持 **DeepSeek、Anthropic (Claude)、Google Gemini、OpenAI、小米 MiMo、阿里云百炼（通义千问）、智谱 GLM、Moonshot（Kimi）、硅基流动** 及任意 OpenAI / Anthropic 兼容接口，默认预设各家**高性价比、响应快的主力模型**；自动读取当前课程名、各任课教师及主观题题干生成 18～50 字的自然短评，并结合近期评语历史避免句式重复。
  - **多协议与思考强度自适应**：同时原生兼容 OpenAI Chat Completions 与 Anthropic Messages API（`/v1/messages`），并针对短评场景自动关闭思考或降至最低档（如 DeepSeek/MiMo `thinking.type="disabled"`、GPT-6 Luna `reasoning_effort="none"`、Claude 5 `effort="low"`、Gemini 4 / GLM-5.3 `reasoning_effort="low"`、Qwen/硅基流动 `enable_thinking=false`），兼顾速度与极低 token 消耗；通过 `GM_xmlhttpRequest` 绕过跨域限制，AI 异常时教师评语平滑回退预设好评、课程建议保持留空。
- **🖥️ 独立悬浮控制面板**：
  在顶级窗口中渲染一个精致克制的控制面板，支持自由拖拽、最小化、展开“评语与 AI 设置”抽屉（含一键“测试生成”），并实时显示当前评语模式与已评教的课程门数。
- **🛡️ 30秒无响应超时防死锁**：
  基于 Tampermonkey 全局共享存储（GM API）监控活跃时间。一旦检测到卡死或加载超时超过 30 秒，脚本将自动停止运行并向用户发出警报，绝不挂起浏览器。

---

## 🚀 安装指南

目前提供以下两种安装方式：

### 方式一：通过 Greasy Fork 一键安装（推荐）
1. 安装浏览器脚本管理器插件：[Tampermonkey](https://www.tampermonkey.net/) (油猴)。
2. 点击访问 [中大自动评教 - Greasy Fork](https://greasyfork.org/zh-CN/scripts/582072-%E4%B8%AD%E5%A4%A7%E8%87%AA%E5%8A%A8%E8%AF%84%E6%95%99) 页面。
3. 点击 **“安装此脚本”** 按钮即可完成安装。
   *(备注：此方式较为便捷，但可能需要魔法上网；若无法访问该链接，请使用下方的第二种安装方式。)*

### 方式二：手动导入本地代码
1. 安装浏览器脚本管理器插件：[Tampermonkey](https://www.tampermonkey.net/) (油猴)。
2. 打开 Tampermonkey 的控制台，点击“添加新脚本”。
3. 将仓库中的 [SYSU-Auto-Evaluation.js](./SYSU-Auto-Evaluation.js) 的全部内容复制并粘贴覆盖到编辑器中。
4. 点击“保存” (Ctrl+S) 启用脚本。

---

## 💡 使用方法

1. 登录 [中山大学评教系统](https://pjxt.sysu.edu.cn/)，并进入**评教任务**页面。
2. 页面加载完成后，右上角会出现 **中大自动评教** 悬浮控制面板。
3. **（可选）自定义评语或开启大模型生成**：
   - **默认模式（无需配置）**：脚本自动对每位任课教师的评价填空从内置 10 条通用好评中随机不重复轮换填入，“对课程的希望与建议”保持留空；点击 **“评语与 AI 设置”** 还可自行编辑预设列表。
   - **AI 生成独特短评**：展开 **“评语与 AI 设置”**，选择服务商并填入 `API Key`（留空则仅使用预设），可点击 **“测试生成”** 预览效果后保存；开启后不仅会为每位任课教师分别生成独立短评，也会同步为每门课的“对课程的希望与建议”生成一条课程向短建议。各服务商默认预设均选用适合短评场景的**高性价比快模型**（支持在面板中自由改写为更强或更轻量的型号）：

     | 服务商 | 默认高性价比模型 ID | 思考强度优化 | 默认接口地址 (Base URL) |
     | :--- | :--- | :--- | :--- |
     | DeepSeek | `deepseek-flash` *(V4.1-Flash)* | 关闭思考 (`disabled`) | `https://api.deepseek.com/v1` |
     | Anthropic (Claude) | `claude-sonnet-5-5` | 最低档 (`effort: low`) | `https://api.anthropic.com/v1` |
     | Google Gemini | `gemini-4-hydrogen` | 最低档 (`low`) | `https://generativelanguage.googleapis.com/v1beta/openai` |
     | OpenAI | `gpt-6-luna` | 关闭思考 (`none`) | `https://api.openai.com/v1` |
     | 小米 MiMo | `mimo-v2.6-flash` | 关闭思考 (`disabled`) | `https://api.xiaomimimo.com/v1` *(Token Plan 可改 `token-plan-cn.xiaomimimo.com/v1`)* |
     | 阿里云百炼 (通义千问) | `qwen3.8-flash` | 关闭思考 (`enable_thinking: false`) | `https://dashscope.aliyuncs.com/compatible-mode/v1` |
     | 智谱清言 (GLM) | `glm-5.3-flash` | 最低档 (`enabled` + `low`) | `https://open.bigmodel.cn/api/paas/v4` |
     | Moonshot (Kimi) | `kimi-k3.1-pro` | 默认 | `https://api.moonshot.cn/v1` *(海外 Key 可改 `api.moonshot.ai/v1`)* |
     | 硅基流动 (SiliconFlow) | `deepseek-ai/DeepSeek-V4.1-Flash` | 关闭思考 (`enable_thinking: false`) | `https://api.siliconflow.cn/v1` |
     | 自定义 | 手动填写 | 自动兼容 | 支持 OpenAI 或 Anthropic 兼容地址 |

   - *注：首次通过油猴向外部 API 发起请求时，Tampermonkey 可能会弹出跨域授权提示，选择“始终允许该域名”即可。*
4. 确保页面处于“一级评教分类任务页”后，点击悬浮窗中的 **“开始评教”** 按钮。（如下图）
<img width="2559" height="1459" alt="Screenshot" src="https://github.com/user-attachments/assets/00f7823c-0997-492c-a2b1-64798567283c" />
5. 脚本将自动接管浏览器并以秒级速度快速完成全校课程的评教。评教完成后，系统将弹出“评教已完成”的成功提示。

---

## 🤝 鸣谢与声明

- 本项目由 [@luozhj53](https://github.com/luozhj53) 维护并完成了核心的 Vue / iView 重构。
- **特别鸣谢** 原作者 [KumaTea](https://github.com/KumaTea)。本项目的设计核心、异步流程控制和 `sweetalert` 的引入均启发自其原版 React 评教脚本：[中大自动评教](https://greasyfork.org/zh-CN/scripts/417056)。由于学校后续将评教系统升级为了基于 Vue 和 iView 的单页应用（SPA），导致原版 React 脚本无法直接运行，因此本项目在其开创性思路的基础上，完成了面向新系统的彻底重构与性能优化。

---

## 📄 开源许可证

本项目基于 [MIT License](./LICENSE) 开源。请仅用于个人学术教务便利，切勿用于商业用途。
