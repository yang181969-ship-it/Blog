# Ethan Xu 的笔记本

blog.yang181969.com 的源码。手写 HTML / SCSS / JS，外加一个自己写的构建脚本：把 Markdown 笔记生成成静态网页，公式在构建时就由 KaTeX 渲染好。

## 常用命令

```bash
npm install      # 第一次使用前安装依赖（markdown-it、katex、sass）
npm run dev      # 本地预览 http://localhost:4321，改文件自动刷新
npm run build    # 生成 dist/（Cloudflare Pages 也运行这一条）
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

以 `_` 开头的文件不会被收录，可以当草稿或模板。

### 公式

和旧站完全一样：行内 `$...$` 或 `\(...\)`，独占一块用 `$$...$$` 或 `\[...\]`，编号用 `\tag{1}`。
公式写错时构建不会中断，终端里会提示是哪个文件的哪个公式。

## 目录结构

```
content/
  notes/                笔记（按 学科/分类 放文件夹）
    _categories.json    文件夹 → 中文分类名
src/
  templates/            页面模板（base 是外壳，partials/ 是公共片段）
  scss/                 样式（入口 main.scss，里面有每个文件的说明）
  js/                   浏览器脚本（主题、侧栏、目录高亮）
  assets/               图片（插图已压缩到 600px）
  static/               原样复制到网站根目录的文件（favicon、robots.txt）
scripts/
  build.mjs             构建脚本
  dev.mjs               本地预览服务器
dist/                   构建结果（不提交，Cloudflare 构建时生成）
```

## 构建产物里给机器读的文件

| 文件 | 用途 |
| --- | --- |
| `/meta.json` | 主站 yang181969.com 读取它来汇总全系列的统计和更新 |
| `/redirects.json` | 旧站笔记地址 → 新地址，主站用它把旧链接跳转过来 |
| `/search-index.json` | 站内搜索 |
| `/feed.xml` | RSS 订阅 |
| `/sitemap.xml` | 给搜索引擎 |

## 部署（Cloudflare Pages）

在 Cloudflare 控制台新建一个 Pages 项目，连接这个 GitHub 仓库：

- 构建命令：`npm run build`
- 输出目录：`dist`
- 环境变量：`NODE_VERSION` = `22`
- 自定义域名：`blog.yang181969.com`
