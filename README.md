# 🎓 SYSU Auto Evaluation | 中山大学自动评教脚本

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Tampermonkey](https://img.shields.io/badge/Tampermonkey-Supported-green.svg)](#)

专为 <a href="https://pjxt.sysu.edu.cn/" target="_blank" rel="noopener noreferrer"><strong>中山大学评教系统</strong></a> 打造的全自动学生评教脚本。

### **默认为全好评**

## ✨ 核心特性

- **全自动遍历**：从一级任务分类页自动进入二级课程列表并逐门填答、提交与返回，直至全部任务完成。
- **客观题满分填答**：全部非常满意+100分。
- **主观题智能填充**：自动填充教师评价和课程建议；默认全部留空，仅在配置 API Key 后由大模型生成自然正向的独特短评，兼容任意 OpenAI / Anthropic 接口，支持思考强度调节。
- **图形界面一键启动**：内置悬浮控制面板，点击即可一键启动评教。

## 🚀 安装

1. 安装浏览器扩展 [Tampermonkey](https://www.tampermonkey.net/)（油猴）。
2. 任选一种方式安装脚本：
   - **Greasy Fork（推荐，自动更新）**：访问 [中大自动评教](https://greasyfork.org/zh-CN/scripts/582072-%E4%B8%AD%E5%A4%A7%E8%87%AA%E5%8A%A8%E8%AF%84%E6%95%99) 点击安装。
   - **手动导入**：在油猴中新建脚本，复制 [SYSU-Auto-Evaluation.js](./SYSU-Auto-Evaluation.js) 全部内容并保存。

## 💡 使用方法

1. 登录 <a href="https://pjxt.sysu.edu.cn/" target="_blank" rel="noopener noreferrer">中山大学评教系统</a> 并停留在**一级评教任务分类页**，右上角将显示控制面板。
2. *（可选）* 如需自动填写主观题，展开 **“AI 评语设置”**，选择服务商、按需调节思考强度并填入 `API Key`（可先点 **“测试生成”** 预览，首次跨域请求在油猴弹窗中选择允许即可）；未配置时所有主观题保持留空。
3. 点击 **“开始评教”**，脚本将自动完成全部课程评教并弹出完成提示。

<img width="2559" height="1459" alt="Screenshot" src="https://github.com/user-attachments/assets/00f7823c-0997-492c-a2b1-64798567283c" />

## 🤝 鸣谢

由 [@luozhj53](https://github.com/luozhj53) 维护并完成新版评教系统重构，特别鸣谢原版作者 [KumaTea](https://github.com/KumaTea)（[原脚本](https://greasyfork.org/zh-CN/scripts/417056)）。

## ⚠️ 免责声明

- 本项目基于 [MIT License](./LICENSE) 开源，仅供个人学习交流与提升日常教务操作效率使用，严禁用于任何商业用途、恶意刷评或违反学校相关管理规定的场景。
- 本脚本客观题默认按最高评价（全部非常满意+100分）自动填写，主观题默认留空。由于学校评教结果一经提交即不可修改，如您希望针对具体课程或教师给出差异化客观反馈，请手动完成评价或在提交前仔细核对。
- 开启大模型自动生成评语功能后，您填写的 API Key 仅存储在本地浏览器的油猴脚本存储中，仅用于直接请求您所配置的模型接口，绝不会上传至作者或任何无关第三方服务器；由此产生的接口调用费用、网络合规性及生成文本的内容责任均由使用者自行承担。
- 本项目为开源个人工具，与中山大学及校内教务部门无任何隶属、授权或合作关系。因评教系统改版、网络波动、账号状态异常或使用者不当操作导致的任何直接或间接后果（包括但不限于误提交、数据遗漏或服务异常），均由使用者自行承担，作者不承担任何法律与连带责任。
