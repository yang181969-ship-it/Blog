# Notes & Essays · Ethan Xu

blog.yang181969.com 的源码。手写 HTML / SCSS / JS，外加一个自己写的构建脚本：把 Markdown 文章生成成静态网页，公式在构建时就由 KaTeX 渲染好。

界面是「数字纸张」：画布上一张纸（棉纸 / 坐标纸，明亮 / 黑暗），宽屏时纸分两栏，左栏是这一页的导航（主页：分类、排序、年份；正文：返回和目录）。

## 常用命令

```bash
npm install      # 第一次使用前安装依赖（markdown-it、katex、sass、@fontsource 字体）
npm run admin    # 写作后台 http://localhost:4322：左边实时预览、右边写，一键发布
npm run admin:shortcut   # 在桌面和开始菜单生成「写作后台」快捷方式（双击直接打开，不用开终端）
npm run dev      # 本地预览 http://localhost:4321，改文件自动刷新
npm run build    # 生成 dist/（Cloudflare 部署时也运行这一条）
```

## 写作后台（npm run admin）

只在自己电脑上运行（只监听本机，不需要登录）。

**快速打开**：双击桌面上的「写作后台」（或者按 Win 键搜「写作后台」；右键快捷方式还可以「固定到任务栏」）。
不弹命令行窗口，在后台启动服务器，用 Chrome 的应用窗口打开；已经在运行时只打开窗口。
后台窗口全部关掉 5 分钟后服务器自动退出。运行记录在 `%TEMP%log-admin.log`。
快捷方式由 `npm run admin:shortcut` 生成，仓库换了位置时重新运行一次。
**刷新**：顶栏「刷新」（或 F5）会先保存，再重新启动服务器、重新载入页面，回到原来的文章和位置。改了网站代码之后点它就行，不用关掉重开。

- **右边的纸**：标题、分类、网址（slug）、日期、草稿开关等文件头字段做成了表单；下面是编辑器，
  Markdown 和公式分别高亮，输入 `\` 会出现 LaTeX 命令补全（`\frac` 这类带参数的命令按 Tab 在空位之间跳）。
- **左边的纸**：真实的文章页面，用的是和构建完全相同的渲染和样式。可以切换纸张、明暗，以及「适应 / 手机 / 桌面」三种宽度。
  两边滚动同步；双击预览里的段落，编辑器跳到那一行。
- **图片**：截图直接 Ctrl V 粘贴，或者把图片文件拖进编辑区，会存到 `src/assets/img/<年份>/`，并在光标处插入 `![](/assets/img/…)`。
  粘贴的截图自动转成 WebP（宽度超过 2000px 的缩小）；拖进来的文件保持原样。文件名带内容指纹，同一张图只存一份。
  在 `![]` 的方括号里写一句图片说明，读屏软件会读它。
- **清理图片**（文章列表顶部）：列出 `src/assets/img/` 里没有被任何文章（含草稿）用到的图片，勾选后删除。
  正在编辑、还没保存的内容里用到的图片不算无用；删除前服务器会再核对一遍。删除会在下次「发布」时一起提交。
- **公式快捷键**：输入 `$` 自动补上另一半，选中文字后输入 `$` 把它包成公式；Ctrl M 行内公式，Ctrl Alt M 块级公式。
- **自定义缩写**：在 `admin/snippets.json` 里定义，比如 `\R` → `\mathbb{R}`，输入 `\R` 从补全里选中就展开。
  写进文章的是展开后的完整命令，网站不需要认识这些缩写。改完刷新后台页面生效。
- **问题列表**（编辑纸底部）：字数、写错的公式（点一下跳到那一行）、文件头的提示。
- **保存**（Ctrl S）：写进 `content/`。新文章按分类放进对应文件夹，文件名用标题；日记没写 slug 时用日期。
- **发布**：先完整构建一遍，有错误就停；然后只提交 `content/` 和 `src/assets/` 下的改动并推送到 GitHub，
  Cloudflare 大约 1 分钟后上线。代码、样式等其他改动留在本地，不会顺带发布。
- 已经发布的文章，slug 和分类会锁住（改了会让已有链接失效）。
- **删除**：只删本地文件（分类文件夹空了一起删）。已发布的文章要再点一次「发布」才会从网站上下线；发布之前都可以用 git 恢复。
- 文章列表：Ctrl O。

## 写一篇新笔记

1. 在 `content/notes/<学科>/<分类>/` 下新建一个 `.md` 文件，文件名随意（中文也可以）。
2. 开头写文件头：

   ```markdown
   ---
   title: Gosper 算法
   slug: gosper-algorithm
   date: 2026-04-19
   ---

   正文从这里开始……
   ```

   | 字段 | 必填 | 说明 |
   | --- | --- | --- |
   | `title` | 是 | 标题 |
   | `slug` | 建议 | 网址里的名字：`/notes/gosper-algorithm/`。只用小写英文、数字和 `-`，**发布后不要再改**，否则别人收藏的链接会失效 |
   | `date` | 是 | 写成 `2026-04-19` |
   | `updated` | 否 | 大幅修订的日期，会显示「修订于」 |
   | `summary` | 否 | 列表里的一句话摘要；不写就取正文第一段 |
   | `draft` | 否 | 写 `draft: true` 是草稿：可以提交备份，但构建时跳过，不会上线 |

3. 如果新建了文件夹（新的分类），在 `content/notes/_categories.json` 里给它补一个中文名。
4. `npm run dev` 看效果，满意后提交推送，Cloudflare 自动发布。

   可选的文件头还有：`related`（延伸阅读，写其他文章的 slug，逗号分隔）、`written` / `place`（文末落款的日期和地点）。

以 `_` 开头的文件不会被收录，可以当草稿或模板。

## 写一篇日记

日记放在 `content/diary/`，不分文件夹，网址是 `/diary/<slug>/`。复制 `content/diary/_示例.md`，去掉文件名开头的 `_`，改好文件头即可。
日记不出现在「全部博客」里，在分类里点「日记」查看。

### 公式

和旧站完全一样：行内 `$...$` 或 `\(...\)`，独占一块用 `$$...$$` 或 `\[...\]`，编号用 `\tag{1}`。
公式写错时构建不会中断，终端里会提示是哪个文件的哪个公式。

## 目录结构

```
content/
  notes/                博客（按 学科/分类 放文件夹）
    _categories.json    文件夹 → 中文分类名（顺序就是导航里的顺序）
  diary/                日记（_示例.md 是模板）
src/
  templates/            页面模板（base 是外壳，partials/ 是公共片段）
  scss/                 样式（入口 main.scss，里面有每个文件的说明）
  js/                   prefs.js 阅读设置（构建时内联进 <head>）；app.js 浮层、筛选、目录、搜索
  assets/               图片
  static/               原样复制到网站根目录的文件（favicon、robots.txt）
scripts/
  build.mjs             构建脚本（写作后台的预览也调用这里的 parsePost / postPage）
  dev.mjs               本地预览服务器
  admin-launch.vbs      快捷方式双击时运行的启动器（不弹命令行窗口）
  admin-shortcut.mjs    生成桌面 / 开始菜单的「写作后台」快捷方式
  admin.mjs             写作后台的服务器
  admin-store.mjs       写作后台的存储层：读写文章、git 提交和推送（以后搬到线上只需换这一个文件）
admin/                  写作后台的页面（不会进 dist/，不会上线）；snippets.json 是自定义的 LaTeX 缩写
src/assets/img/         文章图片（后台粘贴 / 拖入时自动放这里）
dist/                   构建结果（不提交，Cloudflare 构建时生成）
```

## 字体与纸纹

- 字体来自 `@fontsource`（标题 Inter + 思源黑体，正文 Source Serif 4 + 思源宋体）。构建时只复制本站文字实际用到的切片，新文章用到新字会自动带上。
- 纸纹是构建时生成的两张小 PNG（`/assets/paper-grain.png`、`/assets/paper-mottle.png`），不需要手动维护。

## 构建产物里给机器读的文件

| 文件 | 用途 |
| --- | --- |
| `/meta.json` | 主站 yang181969.com 读取它来汇总全系列的统计和更新 |
| `/redirects.json` | 旧站笔记地址 → 新地址，主站用它把旧链接跳转过来 |
| `/search-index.json` | 站内搜索（全站范围） |
| `/feed.xml` | RSS 订阅 |
| `/sitemap.xml` | 给搜索引擎 |

## 部署（Cloudflare Workers）

站点以 Cloudflare Workers 静态资源的方式部署，配置在 `wrangler.jsonc`：

- Cloudflare 连接这个 GitHub 仓库，推送 `main` 后自动运行 `npm run build`，再发布 `dist/`
- 找不到的地址显示 `404.html`；`/notes/xxx` 自动补成 `/notes/xxx/`
- 自定义域名：`blog.yang181969.com`
- 缓存规则在 `src/static/_headers`：带版本号的 CSS / JS 永久缓存，字体、KaTeX、纸纹缓存 30 天，HTML 每次确认
