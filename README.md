<header align="center">
  <a href="https://yul-pio.github.io/course-notice-calendar-app/">
    <img src="favicon.svg" width="76" height="76" alt="课历图标">
  </a>
  <h1>课历 · 大学生学习工具箱</h1>
  <p><strong>把课程通知、课表截图、课件笔记和作业要求，变成拿来就能用的学习计划。</strong></p>
  <p>隐私优先 · 浏览器本地处理 · 无需注册 · 纯静态部署</p>
  <p>
    <a href="https://yul-pio.github.io/course-notice-calendar-app/"><strong>🚀 在线体验</strong></a>
    &nbsp;·&nbsp;
    <a href="https://yul-pio.github.io/course-notice-calendar-app/guide.html"><strong>📖 使用教程</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/yul-pio/course-notice-calendar-app/issues"><strong>💬 问题反馈</strong></a>
    &nbsp;·&nbsp;
    <a href="CHANGELOG.md"><strong>📝 更新日志</strong></a>
  </p>
  <p>
    <a href="https://github.com/yul-pio/course-notice-calendar-app/actions/workflows/pages.yml"><img src="https://github.com/yul-pio/course-notice-calendar-app/actions/workflows/pages.yml/badge.svg?branch=main" alt="Deploy to GitHub Pages"></a>
    <a href="https://github.com/yul-pio/course-notice-calendar-app/actions/workflows/ci.yml"><img src="https://github.com/yul-pio/course-notice-calendar-app/actions/workflows/ci.yml/badge.svg?branch=main" alt="Automated tests"></a>
    <img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="MIT License">
    <img src="https://img.shields.io/badge/JavaScript-ES2022-F7DF1E?logo=javascript&logoColor=black" alt="JavaScript">
    <img src="https://img.shields.io/badge/backend-none-2ea44f" alt="No backend">
  </p>
</header>

![课历首页：把班群通知变成不会错过的日历提醒](docs/screenshots/home-desktop.png)

**课历**是一个隐私优先的静态网页学习工具箱：

- 把班群或教务通知整理成**可校对截止清单**和 `.ics` 日历提醒；
- 把课表截图或表格整理成**整学期日历**；
- 把 PDF、DOCX、词表或课堂笔记变成**可核对、可复习、可导出 Anki 的闪卡**；
- 把老师要求拆成**逐项核对的交作业清单**。

不需要账号、不登录教务、不依赖自有后端。通知、课表图片、课件和作业文件默认只在本机浏览器中处理。

> 学生自制的非官方工具，与学校教务处、学院无关。自动结果都需要人工核对，最终以老师和学校通知为准。

## 四件事，一个工具箱

| 工具 | 输入 | 核心过程 | 输出 |
|---|---|---|---|
| **截止清单与日历** | 班群/教务通知文字 | 识别日期、教学周、相对日期、时间和事项角色；逐项校对 | 可复制文字清单、`.ics` 日历提醒 |
| **课表导入** | 课表截图、CSV、XLSX、HTML 表格 | 本地 OCR/表格解析、作息推断、人工校对、冲突检查 | 周视图、可编辑课程表、整学期 `.ics` |
| **知卡闪卡** | PDF、DOCX、TXT、Markdown、CSV/XLSX、粘贴笔记 | 本地规则生成草稿、原文核对、间隔复习、可选 AI 精制 | 站内复习卡组、Anki ZIP、CSV、备份 JSON |
| **作业体检** | 老师的文字/PDF/DOCX 要求 + 待提交文件 | 拆分要求、提取正文线索、核对格式/字数/命名/引用/附件 | 带原文证据的逐项核对清单 |

## 为什么它不只是一个 Demo

- **本地优先，而不是“先上传再处理”**：通知解析、OCR、PDF/DOCX 提取、`.ics`/Anki 导出都在浏览器内完成。
- **把机器结果当草稿，而不是当结论**：每个截止事项、课程和卡片都能直接修改；不确定字段会标黄，无法判断的作业要求会明确写“需人工确认”。
- **面向真实校园输入打磨**：相对日期、教学周、日期范围、中文时间、不同课表版式、乱码编码、PDF 兼容字符、Anki 填空格式都做了专门处理。
- **有可验证的工程底座**：70 项无依赖 Node 测试、30 条校园通知回归集、站点完整性检查、Node 20/22/24 CI 和部署前测试门禁。
- **极强的部署与成本优势**：纯静态 GitHub Pages，无服务器可维护、无数据库费用、无登录门槛。

## 界面预览

<details>
<summary><strong>展开查看知卡、课表、作业体检和手机端截图</strong></summary>

### 知卡：课件与笔记生成可校对闪卡

![知卡生成 15 张可校对闪卡](docs/screenshots/zhika-desktop.png)

### 课表：截图/表格导入后先校对，再导出日历

![课表导入后显示周视图与可编辑课程表](docs/screenshots/timetable-desktop.png)

### 作业体检：把要求拆成有原文依据的核对项

![作业体检生成逐项核对清单](docs/screenshots/assignment-desktop.png)

### 手机端

<img src="docs/screenshots/home-mobile.png" width="360" alt="课历手机端首页">

</details>

## 核心功能细节

<details>
<summary><strong>首页：通知 → 截止清单 → 手机日历</strong></summary>

- 首屏提供“一键试用完整示例”，无需先准备自己的通知。
- 支持 `2026-06-12`、`6月12日`、`明天`、`下周五`、`23:59`、`下午2点`、`9点半` 等常见中文表达。
- 可设置“通知发布日期”和“第 1 周周一日期”，换算相对日期与“第 16 周周五”等教学周表达。
- 支持同一句多个日期、多个事项、连续日期范围，并区分发布日、截止日、开始日、考试/答辩。
- 自动统计“已过/待核对、本周内、下周、更晚/待定”；每个事项可手动修改、删除、补加。
- 导出 `.ics` 默认写入“提前 1 天 + 1 小时”提醒；全天事项只写入提前 1 天提醒。
- 分享演示可直接使用 `index.html?demo=1`。
- 内置 30 条校园通知回归集，测试输出逐字段统计日期、时间、标题和角色准确率。

</details>

<details>
<summary><strong>知卡：PDF / 词表 / 笔记 → 校对闪卡 → 间隔复习 → Anki</strong></summary>

- 支持单词卡、问答卡、定义卡和填空卡四种类型，生成后均可修改或手动添加。
- 上传 PDF/DOCX/TXT/Markdown/CSV/XLSX 前先显示文本或词表预览，确认后才写入；支持 UTF-8、GBK、GB18030 等编码自动识别。
- 自动识别“英语单词 + 音标 + 词性 + 中文释义”的词表，并保护普通文章不被误判成词表。
- 处理 PDF 提取产生的部首兼容字符和控制分隔符，按“理论/章节/属性”等结构拆分原子问答。
- 卡片、复习记录和来源文字使用 IndexedDB 自动保存在当前浏览器，支持 JSON 备份/恢复。
- 支持“今日到期 / 只复习错题 / 考试突击 / 只复习未掌握”、键盘翻面、手机滑动评分和浏览器语音朗读。
- 可导出 Anki ZIP（问答/单词/定义卡 `Basic` 文本 + 填空卡 `Cloze` 文本 + 字段映射说明）或复制纯文字问答清单。
- 可选 AI 精制提供两种方式：复制提示词到任意 AI 后粘贴 JSON；或填写兼容 Chat Completions 的服务地址、模型和 API Key 直接调用。AI 返回必须通过原文出处、答案和填空还原校验才允许导入。

</details>

<details>
<summary><strong>课表：截图 / 表格 → 可编辑课表 → 学期日历</strong></summary>

- 支持 PNG/JPG/WebP 截图，以及 CSV/XLSX/HTML 表格导入；优先使用表格导入可获得更高识别准确率。
- 本地 Tesseract OCR 支持中英文混合识别，从 `1-16周`、`第3-4节`、括号周次和损坏表头等格式中恢复课程行列。
- 自动生成周视图和单一确认表格，标出重复记录、时间冲突、缺字段和待确认项；确认后才能导出。
- 尝试从课表左侧时间带推断节次时间，并与用户已保存的作息设置协作，不覆盖已有设置。
- 草稿和作息设置保存在当前浏览器，可清除草稿；手机端可横向滑动查看整张表。

</details>

<details>
<summary><strong>作业体检：老师要求 + 提交文件 → 逐项核对清单</strong></summary>

- 支持粘贴文字，或上传 PDF/DOCX 要求文件，拆分为时间节点、提交方式、评分标准、内容结构、格式字数、文件格式、文件命名、附件材料、原创引用等类别。
- 可一次选择多个文件或整个文件夹；本地 PDF.js/DOCX 提取正文，其他文件用于核对文件名和附件格式。
- 自动检查正文估算字数、文件名结构、参考文献数量、附件类型、截止时间和查重率提示，并尽量给出原文依据。
- 无法自动判断的项会明确说明原因，不伪装成“已通过”；扫描版 PDF 暂不做 OCR，复杂排版和表格提取可能不完整。

</details>

## 隐私模型与数据边界

| 能力 | 默认处理位置 | 是否联网 |
|---|---|---|
| 通知解析、截止清单、`.ics` 生成 | 浏览器本地 | 否 |
| 课表截图 OCR、表格解析 | 浏览器本地 | 否 |
| PDF/DOCX/XLSX 提取 | 浏览器本地 | 否 |
| 知卡规则生成、原文校验、复习、备份 | 浏览器本地（IndexedDB/localStorage） | 否 |
| 知卡 AI 精制 | 用户主动填写 API 地址并点击后才发送 | 仅发送到用户配置的第三方服务 |

- 仓库代码中唯一显式外部 `fetch` 是知卡可选的 AI 请求，不经过作者服务器。
- API Key 只保存在当前页面内存，不写入仓库或本地持久存储。
- 可选的“复制提示词”方式不会触发任何网络请求。
- 第三方模型服务的数据处理政策由其提供方负责；不要向不可信接口发送个人隐私资料。

## 技术架构

```mermaid
flowchart LR
    A["通知 / 课表截图 / 表格"] --> P["浏览器本地解析<br/>规则引擎 · Tesseract OCR · XLSX/HTML"]
    B["PDF / DOCX / 词表 / 课堂笔记"] --> Q["浏览器本地提取<br/>PDF.js · DOCX · 编码识别"]
    P --> C["人工校对与修改"]
    Q --> R["可核对闪卡<br/>间隔复习 · Anki 导出"]
    C --> D[".ics 日历 / 文字清单 / 周视图"]
    R -.->|"仅用户主动选择"| AI["用户配置的 AI 服务"]
```

**技术栈：** 原生 HTML / CSS / JavaScript ES Modules、Tesseract.js、PDF.js、IndexedDB、localStorage、Node.js 内置测试运行器、GitHub Pages、GitHub Actions。

**设计取舍：**

- 不引入框架和构建步骤，降低部署与长期维护成本；
- 重型 OCR/PDF 资源只在对应页面按需加载；
- 用户输入优先走 DOM API 和 `textContent`，避免直接拼接 HTML；
- 允许人工核对和修正，是对 OCR/规则不确定性的诚实处理，而不是掩盖误差。

## 项目结构

```text
.
├─ index.html / app.js / notice-parser.js      # 通知 → 截止清单 / ICS
├─ timetable.html / timetable.js               # 课表截图/表格导入
├─ timetable-parser.mjs / timetable-import.mjs
├─ assignment.html / assignment.js             # 作业要求核对
├─ assignment-classifier.mjs
├─ zhika/                                      # 知卡闪卡：生成、复习、Anki、存储
├─ tests/                                      # 70 项无依赖 Node 测试
├─ vendor/                                     # PDF.js、Tesseract 及许可证
├─ docs/                                       # 产品截图与路线图
├─ .github/                                    # CI、Pages 部署、Issue/PR 模板
├─ serve.py                                    # 本地静态服务器
└─ guide.html                                  # 完整使用教程
```

## 本地运行

项目不需要构建，也不需要安装运行时依赖；OCR 和 PDF.js 资源已随仓库提供。

```sh
git clone https://github.com/yul-pio/course-notice-calendar-app.git
cd course-notice-calendar-app
python serve.py
```

访问 `http://127.0.0.1:8000`。请通过本地 HTTP 服务运行，以确保模块脚本、PDF.js Worker 和课表 OCR 的 `.mjs`/`.wasm` MIME 类型正常。

## 自动化测试

```sh
npm test
```

当前包含 **70 项测试**：

- 通知解析、相对日期/教学周、`.ics` 提醒与 30 条校园通知回归集；
- 课表 CSV/XLSX/HTML/OCR 文本解析、作息推断、冲突与质量评分；
- 知卡编码、词表、考点提纲、AI 原文校验、间隔复习、备份和 Anki 导入包；
- 作业要求分类与拆分；
- 站点内部链接、资源、页面元信息和 README 截图完整性。

CI 在 Node 20 / 22 / 24 上运行测试；部署工作流在发布 GitHub Pages 前也会先执行 `npm test`，并只上传站点运行所需文件。

## 已知限制

- OCR 识别效果受截图清晰度、学校版式和中英文混排影响，仍需逐条核对。
- 作业要求与知卡本地生成采用确定性规则，不是语义理解；字数统计是估算，扫描版 PDF 暂不支持 OCR。
- 纯本地模式不提供跨设备同步；清除浏览器数据或更换设备前请导出备份。
- `.ics` 导入步骤和提醒表现会因 iOS、安卓、鸿蒙及具体日历应用不同而变化，建议在目标设备实测。
- 可选 AI 精制依赖用户自己的兼容服务和网络环境，不代表本地规则生成的质量。

## 路线图

课历当前处于“可用 MVP → 真实使用验证”的阶段。下一步重点是收窄核心场景、验证用户留存和付费意愿，而不是继续堆功能。详见 [产品路线图](docs/ROADMAP.md)。

## 参与贡献与安全

- [贡献指南](CONTRIBUTING.md)
- [安全与隐私报告](SECURITY.md)
- [更新日志](CHANGELOG.md)
- [MIT License](LICENSE)

欢迎提交 Bug、真实使用场景和改进建议。请不要在公开 Issue 中粘贴真实姓名、学号、班级名单、未公开课件或 API Key。

## 开源项目调研参考

制作课表导入与校验流程时，调研了以下公开项目，仅借鉴产品交互与校验思路，未复制其代码：

- [CourseForge](https://github.com/kevin0521-wjw/courseforge)：OCR 结果先进入单一确认表格，可逐条修改后再入库；同时参考了作息预设、时间冲突检测等思路。
- [嘎嘎课程表 / shuakami/timetable](https://github.com/shuakami/timetable)：导入后先预览新增、变化和无法解析项，对冲突单独处理，并保留变更记录。
- [Reschedule](https://github.com/miniqlg/Reschedule)：导入前先校对，确认后再替换当前课表。
- [CQUPT-ics](https://github.com/qwqVictor/CQUPT-ics)：显式指定学期第一周日期，并在导出后检查系统日历中的结果。

各项目版权归原作者所有。`vendor/` 中的 PDF.js、Tesseract 及语言/字体资源遵循各自许可证，详见 `vendor/` 目录内的 LICENSE 文件。

## License

本项目代码采用 [MIT License](LICENSE)。第三方依赖保留其原始许可证。
