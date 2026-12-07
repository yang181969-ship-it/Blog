# AGENTS.md

## 1. 这是什么

blog.yang181969.com 的源码：Ethan Xu 的笔记 / 博客站。手写 HTML、SCSS、JS，
加一个自己写的构建脚本 `scripts/build.mjs`（Markdown → 静态网页，公式由 KaTeX 在构建时渲染）。
不使用任何静态站点生成器框架，也不要引入。

部署：Cloudflare Pages 连接 GitHub 仓库 `yang181969-ship-it/Blog`，推送 `main` 自动构建。
构建命令 `npm run build`，输出 `dist/`，环境变量 `NODE_VERSION=22`。

## 2. 它在整个网站家族里的位置

yang181969.com 正在拆成一组「数字人生」网站，全部署名 **Ethan Xu**：

| 网站 | 状态 | 说明 |
| --- | --- | --- |
| yang181969.com | 计划中 | 主站入口：一个大的动态视觉 + 各站入口卡片；全家族的关于、统计、更新日志；日历、音乐 |
| blog.yang181969.com | 本仓库 | 笔记、博客、日记。纸张 + 坐标纸风格，保留动漫插图 |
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
content/notes/<学科>/<分类>/*.md   笔记，YAML 文件头：title / slug / date / updated / summary
content/notes/_categories.json    文件夹 → 中文分类名
src/templates/                    页面模板：{{ x }} 转义、{{{ x }}} 原样、{{> partial }}
src/scss/                         样式，入口 main.scss
src/js/                           浏览器脚本（theme、site-shell、blog、post）
src/assets/  src/static/          图片 / 原样复制到根目录的文件
scripts/build.mjs  scripts/dev.mjs
```

- 网址：`/`、`/notes/`、`/notes/<slug>/`、`/category/<文件夹>/`、`/archive/`。
- 页面整体滚动（不再像旧站那样套内部滚动容器）。
- 默认主题色 hue 330（粉色），坐标纸默认开启。
- 验证改动：`npm run build` 无警告，`npm run dev` 在桌面和手机宽度下都看一遍。

## 5. 待办（按顺序）

1. 日记栏目
2. 关于页
3. 搜索（`search-index.json` 已生成，界面未接）
4. 日历（侧栏 `.rail-tools` 已留位置）
5. Cloudflare Pages 上线并绑定域名
6. 之后做主站
