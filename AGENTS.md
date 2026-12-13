# AGENTS.md

## 1. 这是什么

blog.yang181969.com 的源码：Ethan Xu 的博客站「Notes & Essays」（博客 + 日记）。手写 HTML、SCSS、JS，
加一个自己写的构建脚本 `scripts/build.mjs`（Markdown → 静态网页，公式由 KaTeX 在构建时渲染）。
不使用任何静态站点生成器框架，也不要引入。

部署：Cloudflare Workers 静态资源（配置在 `wrangler.jsonc`），连接 GitHub 仓库 `yang181969-ship-it/Blog`，
推送 `main` 后自动运行 `npm run build` 并发布 `dist/`。已上线：blog.yang181969.com。缓存规则在 `src/static/_headers`。

## 2. 它在整个网站家族里的位置

yang181969.com 正在拆成一组「数字人生」网站，全部署名 **Ethan Xu**：

| 网站 | 状态 | 说明 |
| --- | --- | --- |
| yang181969.com | 计划中 | 主站入口：一个大的动态视觉 + 各站入口卡片；全家族的关于、统计、更新日志；日历、音乐 |
| blog.yang181969.com | 本仓库 | 博客、日记。「数字纸张」风格：棉纸 / 坐标纸，明亮 / 黑暗 |
| ledger.yang181969.com | 已上线（独立仓库） | 记账，私人，需要登录。主站只放链接，不读任何数据 |
| 收藏 / 图鉴 | 暂缓 | |
| 健康、生活 | 以后 | |

- 每个站**故意用各自的风格**，不要把设计系统统一到别的站。
- 主站会读取本站的 `/meta.json`（统计、最近更新）和 `/redirects.json`（旧站笔记地址 → 新地址）。
  改这两个文件的结构时要考虑主站。
- localStorage 不跨子域名共享（外观设置每个站单独保存）。
- 旧站的专注计时器已决定删除，不要搬过来。

## 3. 规则

1. 改动多个文件前，先说明打算怎么改。
2. 改完后，逐个列出改了哪些文件、改了什么。
3. 优先小而安全的改动；不做大规模重写，除非明确要求。
4. 不删除已有功能；不改无关文件。
5. 不扫描、不修改 `node_modules/`；`dist/` 是生成的，不手改、不提交。
6. 只有用户要求时才提交 / 推送。
7. 笔记的 `slug` 发布后不能改（会让已有链接失效）。

## 4. 目录与约定

```
content/notes/<学科>/<分类>/*.md   博客，YAML 文件头：title / slug / date / updated / summary / related / written / place
content/notes/_categories.json    文件夹 → 中文分类名
content/diary/*.md                日记（同样的文件头；_示例.md 是模板）
src/templates/                    页面模板：{{ x }} 转义、{{{ x }}} 原样、{{> partial }}
src/scss/                         样式，入口 main.scss
src/js/                           prefs.js（阅读设置，构建时内联进 <head>）、app.js（浮层、筛选、目录、搜索）
src/assets/  src/static/          图片 / 原样复制到根目录的文件
scripts/build.mjs  scripts/dev.mjs
scripts/admin.mjs  scripts/admin-store.mjs  admin/   写作后台（npm run admin，只在本机运行）
```

- 写作后台的预览必须复用 build.mjs 导出的 `parsePost` / `postPage` / `createMarkdown`，不要另写一套渲染，
  否则预览和线上会不一致。`createMarkdown({ lines: true })` 只给预览加 data-line，正式构建的 HTML 不能变。
- 后台所有地址从 `ADMIN_BASE`（默认 `/`）出发，以后可能挂到 `admin.yang181969.com/blog/`；
  读写文件和 git 只放在 `admin-store.mjs` 里。发布只提交 `content/` 和 `src/assets/`。
- 文件头 `draft: true` = 草稿：正式构建跳过。

- 网址：`/`、`/notes/`、`/notes/<slug>/`、`/category/<文件夹>/`、`/archive/`、`/diary/`、`/diary/<slug>/`。
  `/`、`/notes/`、`/archive/` 是同一个文章索引（canonical 指向 `/`）；分类和排序写在地址里（`/category/math/?sort=old`）。
- 页面整体滚动（不再像旧站那样套内部滚动容器）。
- 外观：纸张（棉纸 / 坐标纸）、明暗（默认跟随系统）、字号、阅读宽度，保存在 localStorage「blog-prefs」。不再有主题色。
- 断点：手机 ≤ 699px（工具并入纸张顶部一行，浮层变成底部抽屉）；双栏 ≥ 1360px。
- 字体只复制本站用到的 @fontsource 切片；纸纹 PNG 由构建脚本生成。
- 验证改动：`npm run build` 无警告，`npm run dev` 在桌面和手机宽度下都看一遍。

## 5. 版本号

- 本站当前版本在根目录 `version.json` 的 `version` 字段（大版本.小版本，例如 2.8）。
  小版本 = 本大版本以来改动网站本身的提交数；只改 `ignore` 里路径的提交（文章和文章图片）不算，合并提交不算。
- **不要手改 version.json。** 每次 `git commit` 时 `.githooks/pre-commit` 会自动算好并一起提交
  （`npm install` 时会设置 `core.hooksPath`；新克隆没装依赖时手动运行 `node scripts/version.mjs --install`）。
  所以不要用 `--no-verify` 跳过钩子。
- 开新大版本由用户决定；用户说开时运行 `npm run release:major`，下一次提交就是 N.0。
- 合并冲突或 `--amend` 之后版本可能差 1：运行 `node scripts/version.mjs --sync` 重算（不管它，下次提交也会自动纠正）。
- 页面上的版本：首页落款（「Blog 2.9 · 日期 更新 · 网站动态」）和阅读设置面板底部，都由 `build.mjs` 读 `version.json`；
  构建时还输出 `dist/version.json`，供主站动态页的「各站版本」跨域读取（`src/static/_headers` 允许跨域）。
- `package.json` 里的 `version` 不是网站版本，不用管。
- `scripts/version.mjs` 在 Home、Blog、X-UI 三个仓库里是同一份，改的时候三处一起改。

## 6. 待办

1. 关于页
2. 第二阶段：反馈、搜索 LaTeX、修订历史、定理 / 证明的 Markdown 写法、音乐播放器（音源须有合法授权）
3. 分页浏览（暂时只做连续滚动）
4. 之后做主站
