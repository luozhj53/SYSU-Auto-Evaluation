专为 <a href="https://pjxt.sysu.edu.cn/" target="_blank" rel="noopener noreferrer"><strong>中山大学评教系统</strong></a> 打造的全自动学生评教脚本（GitHub 开源仓库：<a href="https://github.com/luozhj53/SYSU-Auto-Evaluation" target="_blank" rel="noopener noreferrer">luozhj53/SYSU-Auto-Evaluation</a>）。

### **默认为全好评**

> 客观题默认全部非常满意+100分，主观题默认留空；如需自动填充教师评价和课程建议，在面板中配置 API Key 即可启用大模型生成。

## 💡 使用方法

1. 登录 <a href="https://pjxt.sysu.edu.cn/" target="_blank" rel="noopener noreferrer">中山大学评教系统</a> 并停留在**一级评教任务分类页**，右上角将显示控制面板。
2. *（可选）* 如需自动填写主观题，展开 **“AI 评语设置”**，选择服务商、按需调节思考强度并填入 `API Key`（可先点 **“测试生成”** 预览，首次跨域请求在油猴弹窗中选择允许即可）；未配置时所有主观题保持留空。
3. 点击 **“开始评教”**，脚本将自动完成全部课程评教并弹出完成提示。

<img width="2559" height="1459" alt="Screenshot" src="https://github.com/user-attachments/assets/00f7823c-0997-492c-a2b1-64798567283c" />

## 🤝 鸣谢

由 <a href="https://github.com/luozhj53" target="_blank" rel="noopener noreferrer">@luozhj53</a> 维护并完成新版评教系统重构，特别鸣谢原版作者 <a href="https://github.com/KumaTea" target="_blank" rel="noopener noreferrer">KumaTea</a>（<a href="https://greasyfork.org/zh-CN/scripts/417056" target="_blank" rel="noopener noreferrer">原脚本</a>）。

## ⚠️ 免责声明

- 本项目基于 MIT License 开源，仅供个人学习交流与提升日常教务操作效率使用，严禁用于任何商业用途、恶意刷评或违反学校相关管理规定的场景。
- 本脚本客观题默认按最高评价（全部非常满意+100分）自动填写，主观题默认留空。由于学校评教结果一经提交即不可修改，如您希望针对具体课程或教师给出差异化客观反馈，请手动完成评价或在提交前仔细核对。
- 开启大模型自动生成评语功能后，您填写的 API Key 仅存储在本地浏览器的油猴脚本存储中，仅用于直接请求您所配置的模型接口，绝不会上传至作者或任何无关第三方服务器；由此产生的接口调用费用、网络合规性及生成文本的内容责任均由使用者自行承担。
- 本项目为开源个人工具，与中山大学及校内教务部门无任何隶属、授权或合作关系。因评教系统改版、网络波动、账号状态异常或使用者不当操作导致的任何直接或间接后果（包括但不限于误提交、数据遗漏或服务异常），均由使用者自行承担，作者不承担任何法律与连带责任。
