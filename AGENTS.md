# AGENTS.md

## 1. 这是什么

blog.yang181969.com 的源码：Ethan Xu 的博客站「Notes & Essays」。手写 HTML、SCSS、JS，
加一个自己写的构建脚本 `scripts/build.mjs`（Markdown → 静态网页，公式由 KaTeX 在构建时渲染）。
不使用任何静态站点生成器框架，也不要引入。

部署：Cloudflare Workers 静态资源（配置在 `wrangler.jsonc`），连接 GitHub 仓库 `yang181969-ship-it/Blog`，
推送 `main` 后自动运行 `npm run build` 并发布 `dist/`。已上线：blog.yang181969.com。缓存规则在 `src/static/_headers`。

## 2. 它在整个网站家族里的位置

yang181969.com 正在拆成一组「数字人生」网站，全部署名 **Ethan Xu**：

| 网站 | 状态 | 说明 |
| --- | --- | --- |
| yang181969.com | 计划中 | 主站入口：一个大的动态视觉 + 各站入口卡片；全家族的关于、统计、更新日志；日历、音乐 |
| blog.yang181969.com | 本仓库 | 博客、杂题。「数字纸张」风格：棉纸 / 坐标纸，明亮 / 黑暗 |
| ledger.yang181969.com | 已上线（独立仓库） | 记账，私人，需要登录。主站只放链接，不读任何数据 |
| 收藏 / 图鉴 | 暂缓 | |
| 健康、生活 | 以后 | |

- 每个站**故意用各自的风格**，不要把设计系统统一到别的站。
- 主站会读取本站的 `/meta.json`（统计页的文章数和字数）、`/activity.json`（每天更新几次，见「版本号」）和 `/redirects.json`（旧站笔记地址 → 新地址）。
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
   四位数字、「杂题3」这类写法留给杂题，博客不能用（引用只靠 slug 找文章）；后台保存新稿、改 slug 时查重（`admin-store.mjs` 的 `assertFreeSlug`），测试 `scripts/slug.test.mjs`（test:kb）。

## 4. 目录与约定

```
content/_taxonomy.json            学科（disciplines）和类型（types）：英文键 → 中文名，顺序就是网页上的顺序
content/notes/<学科>/*.md          博客，只有一层文件夹，文件夹名就是学科。YAML 文件头：
                                  title / slug / date / revisions / type（必填）/ tags / summary / related / written / place
content/notes/_legacy.json        旧站笔记路径 → slug，用来生成 redirects.json（主站读）
content/problems/0001.md          杂题，文件名是 4 位编号（就是网址）。文件头：date / discipline / status（solved | unsolved）
                                  / title（可以不写，有名字的题才写，如「巴塞尔问题」）
                                  / tags / source / sourceVerified: false（待核实）/ difficulty（1–5）/ time / article（成文的 slug）
                                  正文从「## 题目」开始（新建时只带这一个），后面的小标题自己定。
                                  列表不显示标题，直接显示编号和「## 题目」的内容（最多约四行，再长渐隐）；没写标题时，
                                  搜索、浏览器标签用「杂题 1：」加题目第一句（scripts/problem.mjs；公式能写成一行文字才写出来，scripts/tex-text.mjs）。
                                  页面上的编号不补零（`problemNo`：0004 显示 4），文件名、网址、`[[0004#id]]` 仍是四位
                                  详情页（`postPage`）：顶部小字是状态和日期；题目写成「5.解方程……」（`splitStatement`，「题目」两个字不显示、
                                  不进目录，锚点还在）；下面一行是难度、用时、来源（写「杂题 3」自动变链接）、成文；再是解答等；最后「用到的知识」=
                                  文中引用过的条目 + tags，自动生成。都直接放在 #prose 里，不要加包裹层（后台预览只比较它的子元素）；不用横线
src/templates/                    页面模板：{{ x }} 转义、{{{ x }}} 原样、{{> partial }}
src/scss/                         样式，入口 main.scss
src/js/                           prefs.js（阅读设置，构建时内联进 <head>）、app.js（浮层、筛选、目录、搜索）
src/assets/  src/static/          图片 / 原样复制到根目录的文件
scripts/build.mjs  scripts/dev.mjs
scripts/figure.mjs                插图：```figure 代码 → SVG（构建时；测试 scripts/figure.test.mjs）
scripts/word-count.mjs            字数（网页、后台、meta.json 共用）：数渲染后的文字，公式只数个数，插图里的字不算；后台另外显示源码字符数
scripts/search-text.mjs           搜索用的文字（search-index.json 的 blocks：[[小标题序号, 一段文字], …]）和摘要的纯文字
scripts/html-tree.mjs  scripts/tex-html.mjs  scripts/dates.mjs   共用：读渲染后的 HTML、公式渲染、日期是否真实存在
scripts/music.mjs                 从主站复制音乐播放器（npm run music:sync）
scripts/admin.mjs  scripts/admin-store.mjs  admin/   写作后台（npm run admin，只在本机运行）
```

- 写作后台的预览必须复用 build.mjs 导出的 `parsePost` / `finalizePost` / `postPage` / `createMarkdown`，不要另写一套渲染，
  否则预览和线上会不一致。`createMarkdown({ lines: true })` 只给预览加 data-line，正式构建的 HTML 不能变。
  字数、摘要、搜索文字都在 `finalizePost` 里算（引用解析完以后才知道显示出来是什么字），`parsePost` 不给这些。
- 后台所有地址从 `ADMIN_BASE`（默认 `/`）出发，以后可能挂到 `admin.yang181969.com/blog/`；
  读写文件和 git 只放在 `admin-store.mjs` 里。发布只提交 `content/` 和 `src/assets/`。
  发布时由作者勾选文章，默认只勾正在写的那篇（`admin.js` 的 `openPublish`）。`tryPublish` 把 HEAD 加上勾选的文章放进 `.admin/publish/`，
  用那里面的 `build.mjs` 完整构建一遍（`publish-build.mjs`），通过了 `publish` 才提交、推送。所以没勾的文章写坏了不挡别的，
  只有它引用的知识库条目也不会进快照（不能改回直接拿工作区构建，会提前公开）。用到的图片、学科表、写作偏好自动带上；换学科（一删一增）算一条。
  本地的 `content/_kb.json` 可能比已提交的多出没勾的文章引用的条目，是正常的。改了跑 `npm run test:publish`（临时的 Git 仓库，真的提交、推送）。
  日记是私人的（2026-12-24 起不公开）：只存在本机、Blog 旁边的 `日记/` 文件夹（`DIARY_DIR` 可以换），一天一个文件，读写只在
  `scripts/admin-diary.mjs`。不进任何仓库，网站不读；粘贴的图片存 `日记/图片/`，不能进 `src/assets/`。没有备份，删除找不回来。
  AI 不主动打开日记的内容；测试用临时文件夹。
- 后台保存（`admin.js` 的 `save`、`saveDiary`、`saveEntry`）等服务器回应时，作者可能已经换到别的文章：回来先判断 `doc !== current`，换了就不动
  编辑器、`doc`、`saved` 和地址栏，否则后一篇（包括日记）会存进前一篇的文件。改保存、切换跑 `npm run test:switch`（无头浏览器里跑真的 admin.js，服务器是假的，不碰文件）。
- 删除文章、条目、日记前用 `file-guard.mjs` 的 `checkDelete` 比对版本：打开以后被别处改过就不删，页面列出差别，再点「仍然删除」才删。
  删图片前先查清谁还在用，冲突备份（`.admin/conflicts/`、`日记/冲突备份/`）也算。测试 `scripts/admin-delete.test.mjs`（test:kb）和 `test:switch`；
  要读写文件的测试用 `scripts/test-site.mjs` 在临时目录里放一份网站。
- 条目新建、改 id、换学科前看硬盘上有没有同 id 的文件（`admin-kb.mjs` 的 `assertFreeId`）：写坏的条目不在列表里，但文件还在，不能盖掉。测试 `scripts/admin-kb-save.test.mjs`（test:kb）。
- 后台和本地预览的请求地址都用 `scripts/request-url.mjs` 解析，写坏的（`/%`、`//`）回 400：在请求处理里抛错会让整个服务器退出，别的网页一张图片就能触发。
  改了服务器入口跑 `npm run test:server`（在临时目录里真的启动两个服务器）。
- 后台预览里别的文章的块（`[[slug#id]]`）由 `scripts/admin-ext.mjs` 每次预览前照硬盘核对，只重新解析变了的文章；保存、删除、改 slug、转草稿、在别处改过都不用另外通知它。
  测试 `scripts/admin-ext.test.mjs`（test:server，真的启动后台走接口）。
- 文件头 `draft: true` = 草稿：正式构建跳过。
- 写作偏好（首选符号、检查开关）存在 `content/_writing.json`，随发布提交；缩写在 `admin/snippets.json`。
  写作检查的规则在 `admin/writing.js`，改了以后跑 `npm run test:writing`（`admin/writing.test.mjs`：修复结果、只提示、不误报、幂等）。
  编辑器的公式语法在 `admin/tex-markdown.js`，编辑器和测试共用。
  输入时的自动纠正（公式里 `<=` → `\leqslant`、全角符号转半角；正文里按上下文转全角标点）在 `admin/autocorrect.js`，
  每次纠正单独进撤销记录，紧接着按退格恢复原样；改了以后跑 `npm run test:autocorrect`（无头浏览器里真实输入）。
  保存时自动规范（偏好 `normalize`，默认开）：用 `normalizeText` 把「一键修复」反复做到没有可改的，正文合成一步可撤销的修改，
  标题、摘要、来源、用时也处理；只做 `batchFixable` 的修改，可能改变含义的（batch: false）永远不自动做。
  公式里的全角括号、标点：表在 `scripts/tex-chars.mjs`，检查、打字纠正、渲染共用；渲染前 `halfWidthTex` 当半角处理（`\text{…}` 里的不动），漏改也不报错。
  括号大小（`writing.js` 的 `bracketSizes`）：括号里没有分数、求和、矩阵这类高的式子就用普通括号（`\left` 遇到上标会把括号撑大，前后还多一个细空格），
  行间公式里普通括号包着它们时建议 `\left`；`\sqrt` 两头都不提示。这两条只逐条确认，不自动改。
  `\begin…\end`：`\begin`、`\end` 和 `$$` 对齐，里面每层缩进两格，可以自动规范。
  大括号（`cases`、`rcases`、`dcases`、`drcases`）里的换行统一写 `\\[4pt]`，不空一行：检查、保存时规范（`writing.js` 的 `casesSpacing`）和输入时补全
  （打 `\\` 就补，紧接着打 `[` 可以自己写间距）用同一个 `CASES_ROW`；已经写了别的间距的、里面嵌套的矩阵和 aligned、最后一行末尾的 `\\` 不动。`\le`、`\ge` 也按首选写法换掉。
  矩阵（`matrixBrackets`、`boldScope`）：括号按偏好 `brackets`（默认 `bmatrix`），`pmatrix` 自动换；行列式不动，置换的两行记号只提示。粗体只套字母
  （`\boldsymbol{I_2}` → `\boldsymbol{I}_2`）、转置写 `^{\mathrm{T}}`、`\mathrm{det}` → `\det` 自动改；同一个大写字母时粗时细、运算符之间的 `\ldots` 只提示。
  编号 `$(\mathrm{i})$`、`$(\mathrm{d})$` 不是虚数单位、微分，不改（`ROMAN_LABEL`）。
  块标题、插图文字（`"…"`、`step` 说明）里的式子要写在 `$…$` 里才渲染，没写时检查器提示，点「确认修复」加上，不自动改。
  标点约定：只有紧跟中文的半角标点才改成中文标点；字母、数字、行内公式后面用英文标点（「则有 $OB=a+b$.」），检查、输入、规范都不改。
  自动保存：已经有文件的文章 / 条目停笔 3 秒就存（一直写最多 30 秒存一次），只写本地文件，不做自动规范、不改条目 id；
  写文件前检查（`scripts/file-guard.mjs`）：打开时记下文件的版本（`rev`），保存时文件已被别处改过就不写，弹窗显示差别（`admin/line-diff.js`），由用户选「先不处理 / 用我的版本 / 用别处的版本」；
  没被选中的那份备份到 `.admin/conflicts/`（只在本机）。文章和知识库条目都检查。
  手动保存（Ctrl S）和发布前的保存才做自动规范。新文章要先手动保存一次。
  刷新（顶栏「刷新」、F5、Ctrl R）：先保存，再 `api/restart`——`admin.mjs` 是守护进程，真正的服务器是它拉起的子进程（`ADMIN_CHILD`），
  子进程以退出码 75 退出时守护进程重新拉起（重新读代码、完整构建），页面等新的 `boot` 出现后重新载入，回到同一篇、同一个光标位置。
  改了 build.mjs、figure.mjs、样式、代码表后点刷新就行，不用手动重启（只改 admin/ 里的页面文件时，浏览器刷新也够）。
  同步滚动：编辑器自己滚（滚轮、滚动条）时预览对齐顶端那一行，滚到底时预览也到底；打字、移动光标时预览跟着光标
  （`revealCursor` → preview.js 的 `reveal`：光标那段在视野里就不动，不在就滚到和编辑器里差不多的高度；预览整页重载后也接着跟）。
  浏览模式（顶栏「浏览」、Ctrl E；`admin.js` 的 `setBrowse`、`preview.js` 的 `previewBrowse`）：收起编辑板，预览铺满窗口、按原大显示，和网站上一样
  （补充收起来，双击、拖插图不改编辑器）。编辑板只是 `visibility: hidden`，滚动照常同步；进出时按屏幕最上面那一小段对齐。记在 sessionStorage，刷新后还在。
  焦点在预览里时，Ctrl S / O / E / R、F5 由 preview.js 转给后台。改了跑 `npm run test:server`（`scripts/admin-browse.test.mjs`，真的启动后台、在无头浏览器里操作）。
  双文章（顶栏「对比」；`admin/compare.js`，admin.js 的 `setCompare`）：左右各选一篇，都看效果或都看源码，只能看、不能改。读的是硬盘上的文件，所以进去前先自动保存；
  效果走 `compare/?path=…`（`renderPreview`，不动 `latestPreview`），源码是只读的 CodeMirror；换着看时停在同一行。编辑器和预览只是 `visibility: hidden`，退出后原样。
  选了哪两篇记在 sessionStorage。Ctrl E 退出，Ctrl S / O 这时不起作用。测试 `scripts/admin-compare.test.mjs`（test:server）。
  Tab 跳出括号（`admin/jump-out.js`）：光标右边这一行有没配对的 `}` `)` `]` `\right…` `]]` 或行内公式收尾的 `$` 时跳到它后面（跳出 `}` 紧跟 `{` 就进下一个参数）；
  片段空位优先，行首和找不到时照常缩进。
  补全列表里看得见的前 9 项标 1–9，按数字直接补全（只在 `\` 命令里；`[[` 里数字照常输入）。
  工具栏（`admin/toolbar.js`，菜单内容在 `toolbar-items.js`）：字号、字体、颜色、快捷方式作用于选中的内容，没选中就放空壳。
  改什么由 `admin/style-tools.js` 算（不碰编辑器）：已有的样式先剥下来再换，不会一层套一层；整个公式的字号写在最前面（`\large …`），
  跨了 `&`、`\\` 的一格一格改。改了跑 `npm run test:writing`。
  常用命令（补全时排前面）在 `admin/latex-commands.js`，KaTeX 认识的全部命令和中文说明在 `admin/latex-catalog.js`（格式写在文件开头；`npm run test:writing` 会和 KaTeX 源码对照，漏了就报错）；代码表页面 `/cheatsheet/` 由 `scripts/admin-cheatsheet.mjs` 生成，改了要重启后台。

- 导出 PDF（后台「导出」，`scripts/admin-pdf.mjs`）：用本机 Chrome / Edge 无头打印 `postPage` 的页面，A4 白底。样式 `admin/export.css`，
  页面脚本 `admin/export.js` 代替 `app.js`：先把 `@media print` 当屏幕样式用（量到的就是纸上的尺寸），再把作图动画展开成一步一格、
  按行裁掉上下空白、推开压住的标签，把放不下的公式和表格缩小；站内链接补全域名。选项：动图展开 / 只要成图，引用的条目只留名称 / 附在文末。
  导出的是编辑器里的内容，不写文件；附录会带上还没公开的条目，只在本机生成。改了以后把有动图、长公式的几篇各导一份看看。
- 导出 Markdown（同一个「导出」，`scripts/admin-md.mjs`）：原文和文章文件一字不差（`store.sourceOf`）；通用版给 Typora、Obsidian 看，
  语义块换成引用块、`[[引用]]` 换成文字、公式统一成 `$`，插图用无头浏览器截成 PNG（`shootPage`），有图片时打成 zip。
  哪里是代码、公式、块，都看 `createMarkdown` 的 tokens；新加一种本站写法时，这里也要跟着换，并在 `admin-md.test.mjs` 加一项。
  下载：接口只发不带文件名和类型的数据，由 `admin.js` 存成文件。别改回直接的下载链接，zip 会被迅雷截走，网页收到空的 204。
- 修订记录（`scripts/revisions.mjs`）：文件头的 `revisions:` 下面一行一条 `  - 2026-12-21 改了什么`，`更正：` 开头的标出「更正」；说明里可以写公式和 `[[引用]]`。
  「修订于」取最新一条的日期（只有旧写法 `updated` 时用它，但不能点），点开在右侧栏看（`#rev-tpl`）；没有修订的文章不显示。
  说明由用户写，不从 Git 生成；只记内容上的改动，排版和加链接不记。后台点「＋ 修订说明」加一行今天的。
- 分类：一级是学科（文件夹），二级是类型（文件头 type），用到的知识写成标签（tags）。
  学科和类型只在 `_taxonomy.json` 里登记一次，写作后台可以新增；没有文章的学科、类型不在前台显示。
  杂题是独立的档案，不属于博客的学科 / 类型；一道题整理成文章后，杂题写 `article`，两边互相显示链接。
- 网址：`/`、`/notes/`、`/notes/<slug>/`、`/category/<学科>/`、`/problems/`、`/problems/<编号>/`、`/archive/`。
  `/`、`/notes/`、`/archive/` 是同一个文章索引（canonical 指向 `/`）；类型、标签、排序写在地址里
  （`/category/math/?type=topic&tags=数论,高斯和&sort=old`，多个标签是「同时包含」；杂题用 `?status=`）。
  旧的二级分类地址在 `src/static/_redirects` 里 301 到学科页。
- 写作后台换学科只挪文件夹，网址不变，已发布的也可以；已发布的不能改 slug。
- 正文的颜色和字号：`[文字]{red}`、`[文字]{large}`、`[文字]{red large}`，名字和 LaTeX 一样（颜色 7 种、字号 5 种，见 `scripts/text-style.mjs`），
  别的 `[…]{…}` 原样显示。公式里的 `\textcolor{red}` 也换成网站的颜色（`--tx-red` 等，深色模式跟着换）。
- 语义块（定义、引理、定理、证明、图、结论、补充），写在正文里，可选：
  ```
  ::: theorem 名称 {#id}
  正文（普通 Markdown）
  :::
  ```
  类型用英文：definition / lemma / theorem / proof / figure / result / note；每种类型各自编号（引理 1、定义 1、定理 1、引理 2），证明、结论、补充不编号。
  结论（result）：强调色细框、不写标题（写了名称就只显示名称），引用时显示名称或「结论」；
  块里的行间公式放不下时由 `app.js` 缩小到放得下（最小 70%，再长照常横向滚动），其他地方的公式不缩。
  补充（note）：写在正文相关的位置，网站上只显示入口「补充：名称」，点开在右侧栏看（手机从底部弹出），`[[#id]]` 也能打开；不点开正文也要读得通。
  没有 JS、打印、后台预览（`.is-preview`）时内容直接展开；站内搜索搜得到；杂题列表和摘要里不出现（`problem.mjs`、`firstParagraph`）。
  编号不写进源文件：写作后台在 `:::` 行末尾显示灰色的编号（来自渲染结果，和预览一致）。
  证明结尾自动加 □；`::: proof {status=sketch | attempt | heuristic}` 是「证明概要 / 证明尝试 / 直觉解释」，不加 □。
  块不能嵌套。
- 插图（`scripts/figure.mjs`，样式 `_figure.scss`，播放器在 `app.js` 的「插图」一节）：
  ````
  ::: figure 名称 {#id}
  ```figure
  view -2 2 -1.5 1.5            # 画面范围 xmin xmax ymin ymax；不写就自动框住（又高又窄的图自动缩窄）
                                # 写在某个 step 后面：从这一步起换镜头（.fig-scene，播放时拉远／推近过去；各镜头补成同样的长宽比）
  size 60%                      # 图宽占正文的比例
  step 以 $O$ 为圆心作单位圆      # 作图动画：每个 step 是一步，后面是这一步的说明（可以有公式）
  O = (0, 0)                    # 自由点：只有直接写坐标的点；后台预览里可以拖动
  u = circle(O, 1)
  B = intersect(perp(O, line(O, (1, 0))), u, 2) {red}
  P_0 = (1, 0)
  for k in 1..16: P_k = rotate(P_(k-1), O, 2pi/17) {nolabel}
  polygon(P_0..P_16) {thick fill=red/0.1}
  ```
  :::
  ````
  整块和定理块一样铺淡底色，「图 1 · 名称」在左上角，可以 `[[#id]]` 引用（侧栏里的图也能播放）。一行一步，写作法而不是坐标：
  点 `(x, y)`、`polar(r, θ)`、`mid`、`intersect(a, b, 1|2)`（直线和圆按直线方向排、两圆从第一个圆心看左边的是 1）、
  `other(a, b, P)`（不是 P 的那个交点）、`on(c, 40deg)` / `on(l, 0.3)`（圆、线上的点）、`foot`、`rotate(P, O, θ)`、`reflect(P, l)`、`incenter` / `circumcenter` / `orthocenter` / `centroid`；
  线 `line` / `seg` / `ray`、`perp(P, l)`、`parallel`、`bisector(A, B, C)`（∠ABC）、`perpbisector`；
  圆 `circle(O, P | r)`、`circle(A, B, C)`、`arc(O, A, B)`、`mark(O, P)`（圆规截取留下的一小段弧）；
  `polygon`、`lsystem(公理, "F=…", 角, 次数)`（分形）、`text(P, "$…$")`、坐标轴 `axes {ticks=1}`；
  函数 `f(x) = x^2 - a x, 0 <= x <= 2`（画出图像，`f(2)` 是函数值，范围可不写）、`plot(式子, a, b)`（只画不起名）、参数 `a = 1 {min=0 max=3}`（画板里是滑块）；
  方程 `c: x^2/4 + y^2 = 1`（`c:` 是名字；直线、圆的方程作出来就是真正的直线、圆）。行首的 `x = …`、`y = …` 是方程，**`x`、`y` 不能当变量名**；
  `root(f, 1)` / `extremum(f, 1)`（离 x=1 最近的零点、极值点）、`intersect(f, g, (1, 2))`（离 (1,2) 最近的交点，曲线只能这样选）、`on(f, 1.5)`、`near(c, (1, 2))`（方程曲线上最近的点）、`tangent(P, f)`。
  数值算法在 `scripts/figure-curves.mjs`：曲线存的是函数，画的时候按画面取样；交点、极值用函数本身算，和画面无关；
  尺寸线 `dim(A, B, d, "$a$")`（标 AB 的长度：平移 d，正数在 A→B 左边、负数在右边，两端短竖线，标签在外侧）。
  空间图形：点写三个坐标 `(x, y, z)`，平行投影到纸面（`pt` 上的 `p3` 是真正的坐标）；视角 `space 30deg 25deg`（不写就是它，要写在空间点前面）。
  能用 `seg`、`ray`、`line`、`arc`（OAB 平面内）、`polygon`、`text`、`mid`、`on`、`centroid`、`dist` 和点的加减数乘；圆、垂线、旋转等在投影上不对，会报错（`SPACE_OK`）。
  遮挡不自动算，被挡住的线自己写 `dashed`。画板没有三维工具，用户决定不升级，三维图由 AI 写代码。例子在 `协作记录/试样/三维插图试样/插图.md`。
  箭头：`{arrow}` 加在线段、射线、弧、曲线的末端，向量写 `seg(A, B) {arrow}`；箭头大小按屏幕像素算（`--fig-k`）。
  角用弧度（`2pi/17`、`60deg`），数字后面紧跟名字是乘法。名字大写开头或是希腊字母（`eta_0`）自动加标签，小写的（辅助对象）不加。
  样式写在行末 `{…}`：颜色 red / blue / green / orange / purple / yellow / gray，dashed、dotted、thin、thick、faint（辅助线）、
  `fill=green/0.2`、hide（只计算不画）、nolabel、`label="$\zeta^{k}$"`（循环里 `{k}` 换成当前值）、`pos=ne|n|e|…`、`away=O`（标签朝远离 O 的方向）。
  标签位置默认在 8 个方向里自动挑离线最远的。线宽按屏幕像素（`--fig-k`），颜色、明暗跟着纸张走；
  标签字号按整栏宽度算（`size` 写小了字不变小，`--fig-s`）。同一篇里的图尽量同一个比例（每单位约 150px：size ≈ 宽度单位数 × 150 ÷ 694）。
  手机上标签最小 11px；缩窄后有 3 对以上标签互相压住的静态图，`app.js` 的 `fitFigure` 加 `.fig-wide`，保持 480px 宽、左右滑动看。
  代码写错：那一行进构建警告，后台问题栏和编辑器里标出是第几行，其余照常画。
  后台预览里拖动自由点会改写编辑器里的坐标（一次拖动是一步撤销）；图没写 view 时第一次拖动先加一行 view，免得画面跟着缩放。
  作图按钮（`admin/figure-tools.js`，只算加什么、加在哪；界面在 admin.js 的「作图按钮」）：光标在插图代码里时编辑器下面出现一排按钮，
  点一下在光标那行后面加一行，参数自动填最近作出来的点、线、圆，不够就先补自由点，新名字避开用过的。
  作图速查页 `/figures/`（`scripts/admin-figsheet.mjs`，内容在 `admin/figure-docs.js`）：每种写法配一张图。加了新函数、新样式，速查里也要补一条，测试会检查有没有漏。
  画板 `/board/`（`admin/board.html` + `board.js` 界面，`board-core.js` 逻辑）：后台用 iframe 打开，也能单独打开。**插图代码就是画板的文件**：
  每画一笔在末尾加一行，拖动、改样式是改写那一行，删除会连带删掉依赖它的行；代码编辑器是唯一的数据源，撤销也用它的。
  加工具：在 board-core.js 的 `TOOLS` 写参数和生成的代码，在 board.js 的 `GROUPS` 加按钮。草图存在 `.admin/figures/`（不进仓库）。
  函数列表（`board-formula.js`）：输入框里的式子整理成插图代码（`ax` → `a x`、没定义的字母补一行 `a = 1`、和圆重名时给圆改名），以及公式排版。
  拖参数时 `follow()` 把零点、交点里「离哪儿最近」的位置跟着改，免得两个零点跑成同一个。没写范围的曲线放进文章、导出时自动写上 `view`。
  第 1 步几何、第 2 步函数和方程已做；第 3 步（动点、轨迹、编排动画步骤、给读者用的滑块）还没做。
  改了跑 `npm run test:figure`（语法、作图按钮、速查、画板核心一起测）。试样在 `协作记录/试样/插图试样/`（旧的独立副本，以 Blog 里的为准）。
- 引用 `[[…]]`（`build.mjs` 的 `crossRefs`；需求见 `协作记录/需求/知识库与右侧栏需求.md`）：
  `[[#id]]` 本文的块（显示「定理 1」）或标题；`[[#id|文字]]` 自定义文字（表格里写 `\|`）；
  `[[名称]]` / `[[名称|文字]]` 是知识库条目（按 id、名称、英文名、别名查找；没写的显示「条目整理中」并出构建警告，不挡发布）；
  没有这个条目时，`[[名称]]` 找写了这个名称的定义、引理、定理：先本文、再已发布文章（`postIndex().names`；草稿和 `notes/tools/` 不算），侧栏显示原文那一块，
  不用写 `{#id}`；重名时出警告，要写 `[[slug#id|名称]]`；新建同名条目后以条目为准。
  `[[杂题 3]]`（或 `[[0003]]`）、`[[文章slug]]` 整道杂题、整篇文章：普通链接，显示「杂题 3」《标题》（`kb.posts`，由 `postIndex` 扫文件头得到；和条目重名时条目优先）；
  `[[slug#id]]` 别的文章（杂题写编号 `0001#id`）里写了 `{#id}` 的块，编号在全部文章读完后由 `linkExternal` 补上。
  引用前后不打空格。每篇文章页面末尾有一段 `#rn-data` JSON（`panelData`）：侧栏要用的条目和别的文章的块，只放这一页点得到的。
- 知识库（`scripts/kb.mjs`）：条目在单独的**私有**仓库 Knowledge（本机 `../Knowledge`，或 `KB_DIR`），
  `entries/<学科>/<id>.md`，文件头 title、kind（definition / theorem / formula / notation）必填，en、aliases、tags、see、links 可选。
  Blog 是公开仓库，只放快照 `content/_kb.json`：已发布文章引用的条目 + 它们正文里链到的（`see` 不算）。
  本机有 Knowledge 时构建读原文并自动更新快照（内容没变不写）；Cloudflare 上没有 Knowledge，读快照，输出相同。
  快照不要手改；没被引用的条目内容**不能**出现在 Blog 仓库里。改了跑 `npm run test:kb`。
- 后台知识库区：抽屉分「文章 / 知识库」两页；知识库页有待补清单（文章引用了、还没有条目的名称）、按学科和类型筛选、被引用次数、
  「文章中的定义、定理」（只读，点了打开原文；有同名条目的不列）、
  「同步」（只提交、推送 Knowledge）。条目和文章用同一个编辑器，文件头是表单（名称、学科、类型、id、英文名、别名、相关、延伸阅读、标签），
  预览是侧栏里的样子（`kbPreviewPage` + `kbPanelHtml`，和网站共用）。读写条目、在 Knowledge 里跑 git 只在 `scripts/admin-kb.mjs`。
  标签、相关、延伸阅读、成文这几个输入框点进去就列出已有的内容，可以多选（`admin/picker.js`，选项在 admin.js 的 `attachPicker`）；
  文件里存的仍是逗号分开的文字。条目的 links 可以写站内文章 `/notes/<slug>/`，侧栏里显示标题；外部链接显示「页面名（网站）」（`scripts/link-label.mjs`）。
  改条目 id 会同时改掉文章和条目里所有 `[[旧 id]]`、`[[旧 id|…]]` 和 see；被引用的条目不能删。
  写文章时：打 `[[` 列出能引用的全部内容；打 `【】` 时里面的字对上了才弹出列表，选中换成 `[[…]]`，不选就是普通括号（`admin/xref-complete.js`，测试在 test:kb）。
  能引用的：条目名称 / 别名 / id、整篇文章、整道杂题、本文和别的文章的块、本文标题。没写 `{#id}` 的块也列，选中时自动补上 id（`thm-2` 这样，
  本文的和引用同一步写入，别的文章的由 `api/block-id` 只改那一行）；没名称的结论、证明不列。块的解析在 `scripts/blocks.mjs`，构建和后台共用。
  `[[…]]` 后面灰色显示「→ 定理 1」「→ 条目整理中」；
  问题栏里「新建「名称」」打开新条目，保存后回到文章原来的位置。「发布」先提交推送 Knowledge，再提交推送 Blog（构建时已更新快照）。
  h1–h3 的锚点也在 `crossRefs` 的核心规则里生成（引用要用到标题），不在渲染时生成。
- 右侧栏（`app.js` 的「右侧栏」一节 + `_rnote.scss`）：点了引用，内容显示在右边，正文不跳走。
  版面「让位」：侧栏 360–460px 放在纸张右边的空白里，空白不够时纸张整体左移（正文宽度不变），
  左边放不下完整目录时目录收成竖线（一级 = 带序号的圆点，二级 = 小点，悬停显示标题）；
  窗口放不下时改成右侧抽屉，手机是底部卡片。只有正文里有引用时才生成侧栏。
  `with-margin-toc` 按纸张居中时的位置判断（纸左移时不能用实际位置）。
  样式：定义、引理、定理是浅底色块，标题「定理 3 · 名称」；证明是左边一条细线（概要等是虚线）；结论是蓝灰细框。
  正文加粗（`**…**`）：中文用思源黑体 600、西文仍是 Source Serif 600，比宋体加粗醒目。
  解析在 `build.mjs` 的 `semanticBlocks`，加新类型改 `BLOCK_TYPES`；样式在 `_reader.scss`。
  不认识的类型、没有结尾、多余的 `:::`、嵌套都会进构建警告（后台问题栏里也能看到）。后台工具栏「插入块」可以插入或把选中的行包成块。
- 页面整体滚动（不再像旧站那样套内部滚动容器）。滚动条样式集中在 `_base.scss`，别处不要写 `scrollbar-width: thin`（会让它失效）。
- 阅读进度画在左栏目录左边的线上（`app.js` 的 `syncTocFill`，样式 `.toc-fill`），页面右边只有滚动条；窗口窄、没有左栏目录时不显示进度。目录放不下时没有滚动条，上下渐隐。
- 外观：纸张（棉纸 / 坐标纸）、明暗（默认跟随系统）、字号、阅读宽度，保存在 localStorage「blog-prefs」。不再有主题色。
- 写了 `\tag` 的公式外层是 `.formula.numbered`：两边留出编号的位置；差一点放不下时 `fitFormula` 缩小（最多 15%），再长就横向滚动。
- 行内公式和紧贴的标点不分行（`scripts/no-break.mjs`）：公式的最后一段和标点包成 `.nb`，长公式中间照常换行；依赖 KaTeX 的 `.katex-base` 类名，升级 KaTeX 后跑 `npm run test:kb`。
- 公式一律用 `tex-html.mjs` 的 `texToHtml` 渲染：带看不见的 MathML，读屏软件和搜索都从它取文字（`app.js` 的 `mathText` 和 `search-text.mjs` 规则一样，两边一起改）。
  长公式拆成几段时只有第一段带 MathML，后几段是 `.tex-more`。挑字体前用 `withoutMathml` 去掉，不然会多打包字。
- 补充、修订记录要点开看，靠 `app.js`：它准备好了会给 `<html>` 加 `.notes-ready`，没加上（没下载到、出错）时 `prefs.js` 去掉 `.js`，内容直接显示。
- 改了 `app.js`、`prefs.js`、浮层、搜索、侧栏、插图播放器，跑 `npm run test:ui`（假文章临时构建一次，在无头浏览器里真的点、按键盘、看焦点）。
- 音乐：播放器和主站共用一份，**以主站为准**：`src/js/music-player.js`、`_music-player.scss`、`_music-trigger.scss`、`src/static/data/playlist.json`
  不要在这里改，去 `../Home` 改完运行 `npm run music:sync`，复制过来的文件一起提交（不一致时本机构建会警告）。本站自己的只有 `_music-skin.scss`。
  音频只放在主站，歌单里是完整网址。入口是 `[data-music-open]`（右下角图标，手机「⋯」菜单里的文字），`app.js` 在第一次点开或刚才正在听时才加载它。
  面板底部的署名必须保留（CC BY）。进度存在 `.yang181969.com` 的 cookie `y181_music` 里，和主站接着放；账本不放音乐。
- 断点：手机 ≤ 699px（工具并入纸张顶部一行，浮层变成底部抽屉）；双栏 ≥ 1360px。
- 字体由 `scripts/fonts.mjs` 按首页常用字和正文增量分组，标点和缺字沿用 @fontsource 切片。写作后台保留全部切片。纸纹由 `scripts/paper.mjs` 生成无损调色板 PNG。
- 验证改动：`npm run build` 无警告，`npm run dev` 在桌面和手机宽度下都看一遍。

## 5. 版本号

- 本站当前版本在根目录 `version.json` 的 `version` 字段（大版本.小版本，例如 2.8）。
  小版本 = N.0 那天之后改动过网站本身的天数，同一天提交多少次都只加一（2026-12-18 起，以前的号也照此重算）；只改 `ignore` 里路径的提交（文章和文章图片）不算，合并提交不算。
- **不要手改 version.json。** 每次 `git commit` 时 `.githooks/pre-commit` 会自动算好并一起提交
  （`npm install` 时会设置 `core.hooksPath`；新克隆没装依赖时手动运行 `node scripts/version.mjs --install`）。
  所以不要用 `--no-verify` 跳过钩子。
- 开新大版本由用户决定；用户说开时运行 `npm run release:major`，下一次提交就是 N.0。
- 合并冲突、`--amend` 或变基之后版本可能不对：运行 `node scripts/version.mjs --sync` 重算（不管它，下次提交也会自动纠正）。
- 页面上的版本：首页落款（「Blog V2.9 · 日期 更新 · 网站动态」）和阅读设置面板底部，都由 `build.mjs` 读 `version.json`；
  构建时还输出 `dist/version.json`，供主站的更新页和统计页跨域读取（`src/static/_headers` 允许跨域）。
- 同一个钩子还会更新根目录的 `activity.json`（每天提交几次，只有日期和次数），构建时原样输出，供主站统计页读取；不要手改。
- `package.json` 里的 `version` 不是网站版本，不用管。
- `scripts/version.mjs`、`scripts/activity.mjs` 在 Home、Blog、X-UI 三个仓库里各是同一份，改的时候三处一起改。

## 6. 待办

1. 知识库与右侧栏（协作记录/需求/知识库与右侧栏需求.md）：步骤 1–3 已做；步骤 4 暂缓（方案见 协作记录/需求/后台上线需求.md）
2. 第二阶段：反馈、搜索 LaTeX
3. 分页浏览（暂时只做连续滚动）
4. 之后做主站
