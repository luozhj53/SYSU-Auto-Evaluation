# 🎓 SYSU Auto Evaluation | 中山大学自动评教脚本

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Tampermonkey](https://img.shields.io/badge/Tampermonkey-Supported-green.svg)](#)

专为 **中山大学评教系统** 打造的全自动学生评教脚本，适配当前 Vue + iView + TinyMCE 评教页面。

**默认为全好评**

## ✨ 核心特性

- **全自动遍历**：从一级任务分类页自动进入二级课程列表并逐门填答、提交与返回，直至全部任务完成。
- **客观题满分填答**：自动勾选 iView 单选框 / 矩阵行最右侧最高评价项，穿透拉满 Vue Slider 滑动条。
- **主观题与富文本适配**：同时兼容普通文本框与 TinyMCE 富文本编辑器（如“我对该课程的希望和建议”），支持多教师独立评价；**默认全部留空**，可在面板中按需开启：
  - **预设好评轮换**：内置 10 条可编辑通用好评，采用不重复洗牌轮换（仅填教师评价，课程建议留空）。
  - **大模型生成短评（可选）**：填入 API Key 即可为每位教师及课程寄语分别生成自然正向的独特短评，内置主流服务商预设并兼容任意 OpenAI / Anthropic 接口，支持思考强度调节与防串名校验。
- **悬浮控制与超时保护**：右上角可拖拽/最小化控制面板，支持一键“测试生成”；内置 30 秒无响应自动停止防死锁。

## 🚀 安装

1. 安装浏览器扩展 [Tampermonkey](https://www.tampermonkey.net/)（油猴）。
2. 任选一种方式安装脚本：
   - **Greasy Fork（推荐，自动更新）**：访问 [中大自动评教](https://greasyfork.org/zh-CN/scripts/582072-%E4%B8%AD%E5%A4%A7%E8%87%AA%E5%8A%A8%E8%AF%84%E6%95%99) 点击安装。
   - **手动导入**：在油猴中新建脚本，复制 [SYSU-Auto-Evaluation.js](./SYSU-Auto-Evaluation.js) 全部内容并保存。

## 💡 使用方法

1. 登录 [中山大学评教系统](https://pjxt.sysu.edu.cn/) 并停留在**一级评教任务分类页**，右上角将显示控制面板。
2. *（可选）* 展开 **“评语与 AI 设置”**：按需勾选 **启用预设好评**，或选择服务商、思考强度并填入 `API Key`（可先点 **“测试生成”** 预览，首次跨域请求在油猴弹窗中选择允许即可）。
3. 点击 **“开始评教”**，脚本将自动完成全部课程评教并弹出完成提示。

<img width="2559" height="1459" alt="Screenshot" src="https://github.com/user-attachments/assets/00f7823c-0997-492c-a2b1-64798567283c" />

## 🤝 鸣谢与许可

- 由 [@luozhj53](https://github.com/luozhj53) 维护并完成 Vue / iView 重构，特别鸣谢原版作者 [KumaTea](https://github.com/KumaTea)（[原脚本](https://greasyfork.org/zh-CN/scripts/417056)）。
- 基于 [MIT License](./LICENSE) 开源，仅供个人教务便利使用。
