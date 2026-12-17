# 参与贡献

感谢你愿意改进课历。这个项目优先保证三件事：**隐私透明、结果可核对、核心流程不回归**。

## 本地开发

```sh
git clone https://github.com/yul-pio/course-notice-calendar-app.git
cd course-notice-calendar-app
python serve.py
```

访问 `http://127.0.0.1:8000`。项目是纯静态站点，不需要构建；OCR、PDF.js 和语言资源已放在 `vendor/` 中。

## 提交前检查

```sh
npm test
```

提交或合并前请确保全部测试通过。涉及页面交互、文件导入或 `.ics` 导出的改动，还应在真实浏览器中手动验证 Chrome / Edge、iOS Safari 或安卓浏览器的关键路径。

## 开发约定

- 保持核心工具在浏览器本地处理，不把通知、课表图片、课件或作业文件上传到自有服务器。
- 新增可选联网功能时，必须在界面中明确提示发送到哪里、发送什么，并默认关闭。
- 解析结果优先展示“可核对、可修改”的草稿，不把不确定结果伪装成确定结论。
- 修复解析问题时请补回归测试；不要提交真实姓名、学号、班级、课程通知原文等隐私数据。
- 优先使用 `textContent`、DOM API 和安全模板，避免把用户输入直接拼接进 `innerHTML`。
- 第三方依赖放入 `vendor/` 时请保留其许可证，并在文档中注明来源。

## 提交信息

推荐使用清晰、可搜索的英文提交信息，例如：

- `Fix semester week calculation around year rollover`
- `Add timetable conflict regression tests`
- `Improve mobile review dialog accessibility`
