# Notes & Essays · Ethan Xu

blog.yang181969.com 的源码。手写 HTML / SCSS / JS，外加一个自己写的构建脚本：把 Markdown 文章生成成静态网页，公式在构建时就由 KaTeX 渲染好。

界面是「数字纸张」：画布上一张纸（棉纸 / 坐标纸，明亮 / 黑暗），宽屏时纸分两栏，左栏是这一页的导航（主页：分类、排序、年份；正文：返回和目录）。

## 常用命令

```bash
npm install      # 第一次使用前安装依赖（markdown-it、katex、sass、@fontsource 字体）
npm run dev      # 本地预览 http://localhost:4321，改文件自动刷新
npm run build    # 生成 dist/（Cloudflare 部署时也运行这一条）
```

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
  build.mjs             构建脚本
  dev.mjs               本地预览服务器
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
