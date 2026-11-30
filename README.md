# R — 个人站点 / 博客

深色、液态玻璃质感的个人主页与博客。**零依赖**：没有框架、没有打包器、没有第三方统计，
所有页面是构建脚本生成的静态 HTML，直接丢到任何静态托管就能跑。

---

## 一、本地预览

```bash
node scripts/serve.mjs        # http://127.0.0.1:4173
node scripts/build.mjs        # 重新生成所有 HTML
```

改完模板或文章后刷新浏览器即可；改的是 `assets/css` 或 `assets/js` 不需要重新构建。

## 二、目录结构

```
personal-site/
├── site.config.mjs          ← 站点唯一配置源（名字、标题、邮箱、链接、域名）
├── content/posts/*.md       ← 文章源文件（frontmatter + Markdown）
├── src/
│   ├── partials/            ← head / nav / footer 公共片段
│   ├── pages/               ← index / blog / about / 404 页面骨架
│   └── post.html            ← 文章页骨架（含目录栏）
├── assets/
│   ├── css/main.css         ← 全部样式（16 节，含调色板与玻璃配方）
│   ├── js/main.js           ← 全部交互（无依赖 IIFE）
│   └── img/                 ← R 标志各变体、favicon
├── scripts/
│   ├── build.mjs            ← Markdown → HTML 构建器（约 300 行）
│   ├── serve.mjs            ← 本地预览服务（带 404 回退）
│   ├── make-assets.py       ← 从四张原图裁出 logo/favicon（Pillow）
│   └── shots.mjs            ← 可选：Playwright 三档截图自查
└── index.html blog.html about.html 404.html posts/ rss.xml   ← 构建产物
```

构建产物就在仓库根目录，**根目录就是发布目录**。

## 三、改成你自己的

打开 `site.config.mjs`，改这几行即可，全站（含 RSS、导航、页脚、meta）会跟着变：

```js
export default {
  base: "/",
  name: "R",
  title: "R — 设计与代码之间",
  author: "R",
  email: "hi@r.example.com",
  url: "https://r.example.com",
  links: { github: "https://github.com/…", x: "https://x.com/…" },
  description: "…"
};
```

配色在 `assets/css/main.css` 第 1 节（`:root`）：
`--bg: #05070f`（页面底色）、`--ink: #eef2ff`（主文字）、`--accent: #e2564b`（砖红强调）、
`--glow: #5468ff`（蓝紫辉光）。改这四个值，整站的氛围就换了。

## 四、写一篇新文章

1. 在 `content/posts/` 新建 `my-post.md`：

```markdown
---
title: 文章标题
date: 2026-12-01
summary: 一句话摘要，会出现在列表和 RSS 里。
tags: [设计, CSS]
---

正文从这里开始。支持标题、列表、引用、表格、行内代码和三反引号代码块。
```

2. `node scripts/build.mjs`
3. 刷新 `/blog.html` 看效果。

日期决定排序，**最新的排最前**；`tags` 自动汇总成列表页的筛选胶囊。
构建器只认 frontmatter 里的 `key: value` 与 `[a, b]` 数组写法。
文章页会自动生成目录、阅读时长、上一篇/下一篇。

## 五、部署（Cloudflare Pages + Functions + D1）

站点是纯静态产物 + 一个 `functions/` 目录（留言板 API 与后台 API），所以必须部署在 **Cloudflare Pages** 上。
静态部分随便哪个托管都能跑，但 `/api/*` 只有 Cloudflare 认得。

```bash
# 0) 一次性准备（本机需要 Node 20+）
npm i -g wrangler
wrangler login

# 1) 建 D1 数据库，把输出的 database_id 填进 wrangler.toml
wrangler d1 create yaoran

# 2) 建表
wrangler d1 execute yaoran --remote --file=./schema.sql

# 3) 配置密钥（在 Cloudflare Dashboard → Pages → 你的项目 → Settings → Variables 里加，或命令行）
wrangler pages secret put ADMIN_PASSWORD --project-name yaoran
wrangler pages secret put ADMIN_SECRET   --project-name yaoran   # 随便一串 32 位以上随机字符
wrangler pages secret put TURNSTILE_SECRET --project-name yaoran # 见下方 Turnstile
wrangler pages secret put GITHUB_TOKEN   --project-name yaoran   # 细粒度 token，仅该仓库 Contents: Read & Write
# 普通变量（非密钥）：GITHUB_REPO=owner/repo、GITHUB_BRANCH=main

# 4) 部署
wrangler pages deploy . --project-name yaoran
```

**推荐的工作流**：把仓库连到 Cloudflare Pages（Build command `node scripts/build.mjs`，Output directory `/`），
这样在后台点「提交到 GitHub」→ Pages 收到 push 自动重建 → 30–60 秒后新文章上线。
纯命令行 `wrangler pages deploy` 也行，但后台发文章就需要自己再跑一次部署。

**域名**：你已有域名但还没接 CF —— 在 Cloudflare 添加站点 → 把域名的 NS 改成 CF 给的两个 →
DNS 里给 Pages 加一条 CNAME（`www` → `yaoran.pages.dev`）→ Pages 项目 Custom domains 里绑定。
**Turnstile**：Dashboard → Turnstile → Add site，域名填你的域名（本地预览可留空，代码会自动跳过校验），
Site Key 写进 `site.config.mjs` 的 `turnstileSiteKey`，Secret Key 存成 `TURNSTILE_SECRET`。

**本地测 Functions**（不需要连到 Cloudflare，wrangler 会起一个本地 workerd）：

```bash
# 1) 起本地 Pages。它会读 .dev.vars 里的 ADMIN_PASSWORD / ADMIN_SECRET。
#    Windows 上 workerd 需要一个可写的临时目录，否则报 CreateDirectory 拒绝访问：
#      PowerShell: $env:TMP="$PWD\.wrangler\tmp"; $env:TEMP=$env:TMP; 先 New-Item 建好这个目录
npx wrangler pages dev . --d1 DB --persist-to .wrangler/state --port 8788

# 2) 另一个终端：首次运行要建表（端点只在 ALLOW_LOCAL_INIT=1 时存在，线上不会有）
node scripts/init-local.mjs

# 3) 验收：21 项接口检查 + 真实浏览器走一遍「提交 → 审核 → 公开」
node scripts/verify-api.mjs
node scripts/verify-ui.mjs
```

注意：`pages dev` 用的本地 D1 与 `wrangler d1 execute --local` 的库标识不是同一个
（都在 `.wrangler/state/v3/d1` 下但文件名不同），所以本地第一次必须跑 `init-local.mjs`，
不要指望 `d1 execute` 建的表会被 `pages dev` 看到。线上则直接用 `d1 execute --remote`。

## 六、品牌资产（R 标志四变体）

四张原图都来自你提供的 1536×1536 版本，`scripts/make-assets.py` 做了
「四角中位数取背景色 → 逐像素色差抠透明 → 方形 bbox 裁剪 → LANCZOS 缩放」：

| 变体 | 产物 | 用在哪 |
|---|---|---|
| ① 深色毛玻璃 | `logo-hero.jpg` 960² | 首页右侧主视觉（`.visual-frame`，带内暗角与浮标）、社交分享图 |
| ② 纯平面矢量 | —（未使用，见下） | — |
| ③ 反白图标 | `logo-mark.png` 512²（透明底）/ `logo-reverse.jpg` | `logo-mark` 抠图后用于导航栏与页脚标志、关于页头像框、深色场景；`logo-reverse` 做备用封面 |
| ④ Favicon | `favicon-512/180/32/16.png` + `favicon.ico` | 浏览器标签页、iOS 主屏图标 |

**为什么第 2 版（纯平面矢量）没用上**：那张图是深蓝 R 压白底，专为白底场景设计。
本站是深色主题，把它放进深色导航栏里会变成一块白色方块，缩小到 28px 也认不出。
所以「功能图标 + 深色场景」两种用途统一交给第 3 版抠图承担——同一套几何，透明底，
在深色里读得更清楚。如果你想要浅色版站点，把 `logo-mark.png` 换回第 2 版的裁切即可。

想切换或替换标志：把新图放进 `assets/img/`，改 `src/partials/nav.html` 与
`src/partials/footer.html` 里的 `img src`，再跑一次构建。

## 七、视觉与交互清单

### 设计方向（写死在这里，改动前先读）

- Product：幺然的技术笔记与航拍记录——一个学生的长期工作台，不是作品集陈列柜。
- Character：exact、安静、略冷。句子短，判断明确，不喊口号。
- World：夜间值班的仪器台 + 高空画面。冷灰蓝黑中性色，唯一强调色是 R 标志上的砖红。
- Signature：一枚 6×6 的方形砖红记号（不是发光圆点）；正文里只在句号、状态点、小节标签上出现。
- 一屏一个亮点：首页的手写签名、相册里的真实照片，其余位置保持安静。
- R 标志不作为大卡片出现：它退到整站背景里，用 42px 高斯模糊 + 0.42 不透明度做环境底色（.backdrop）。

### 变量（assets/css/main.css 顶部）

| 变量 | 值 | 用途 |
| --- | --- | --- |
| --bg / --bg-deep | #07080B / #050609 | 页面底、更深一层 |
| --ink / --ink-2/3/4 | #F3F5F9 / .76 / .54 / .36 | 四级文字，同色系透明度 |
| --line / --line-soft | .11 / .065 | 发丝分隔线 |
| --accent | #D8554A | 砖红，唯一强调色 |
| --r-sm / --r / --r-lg / --r-xl | 8 / 12 / 16 / 22 | 圆角阶梯，按钮只用 8 |
| --dur / --dur-slow | .18s / .34s | 过渡时长 |
| --ease | cubic-bezier(.2,.6,.1,1) | 全站唯一缓动 |

### 明确不做的事

渐变文字、彩色辉光与投影、径向色斑、霓虹描边、循环动画（呼吸/漂浮/旋转）、hover 位移超过 2px、
每个区块都挂一个英文小标签、01/02/03 当架构、图下配说明文字、编造数据与评价。

### 动效

只动 transform 与 opacity 与 stroke-dashoffset，时长走 --dur / --dur-slow；`prefers-reduced-motion` 下全部关闭并保留终态。
滚动揭示用 IntersectionObserver（rootMargin `0px 0px -12% 0px`、threshold .08）。

### 首页签名（行楷手写 + 写字 + 光晕）

1. `scripts/make-signature.py` 用华文行楷（`C:\Windows\Fonts\STXINGKA.TTF`）渲染「幺然」成白字透明底位图
   `assets/img/signature.png`。逐字绘制、按 `advance*GAP`（0.60）重叠，整串 `draw.text` 会把两个字拉成等宽间距。
2. `src/pages/index.html` 里就是一张 `<img class="sig-img">`，没有内联 SVG、没有构建期替换。
3. `.sig-img` 挂两条动画：
   - `sigWrite`（1.05s，延迟 .42s）：`clip-path` 从 `inset(0 100% 0 0)` 推到 `inset(0 0 0 0)`，从左往右「写」出来；
     fill-mode 用 **backwards 而不是 both**——写成 `both` 时终态的 inset 会把 `drop-shadow` 光晕切成一个方块。
   - `sigGlow`（1.7s，延迟 1.45s）：写完那一刻 `drop-shadow` 冲到 30px/66px 双层白光，再落到 15px/38px 的常驻微光。
4. `prefers-reduced-motion` 下两条动画都关掉，直接给终态微光。

**别再试这两条（都实测失败）**：外链 `<img src="…svg">` 里的 CSS 动画一律不跑（Chromium 把 SVG 当静态图）；
把笔顺放进 `<mask>` 里做 `stroke-dashoffset` 动画时 computedStyle 会归零、`getAnimations()` 也在跑，但渲染层从不重绘。

换字或换字体就改 `make-signature.py` 顶部参数（`FONT` / `TEXT` / `GAP` / `BASE`）重跑，再 `node scripts/build.mjs`。
字形压中线（单线条版）这条路走过：`stroke-dashoffset` 沿中线逐笔描，20 条线，字能认但偏印刷体，
连笔和外延两种「更像手写」的改法都在放大后穿帮，最后回到行楷位图。

## 八、已知取舍

- 文章标题在 68ch 栏内会按 `text-wrap: balance` 均分两行，中文偶尔在词中断开——
  这是排版算法的取舍，不是 bug；想改成手动断行就在标题里插 `<br>`。
- 构建器是「够用就好」的 Markdown 实现，不支持脚注、嵌套列表深于两层、HTML 内嵌块。
- 没有搜索与评论：前者等文章过 30 篇再加（客户端索引即可），后者的最优解是 RSS 与邮件。

## 九、留言板与后台

| 地址 | 是什么 |
|---|---|
| `/board.html` | 留言板：读者免登录，提交后 `status=pending` 进队列 |
| `/admin/` | 后台：留言审核 + 写文章（noindex，robots 已禁止抓取） |
| `GET /api/comments` | 公开接口，只返回 `approved`，分页 10 条 |
| `POST /api/comments` | 提交留言：Turnstile 校验 + IP 哈希限流（10 分钟 3 条、45 秒 1 条） |
| `POST /api/admin/login` | 密码换 12 小时 HttpOnly Cookie（HMAC 签名，无状态） |
| `GET/POST /api/admin/comments` | 待审核列表与 通过 / 拒绝 / 删除 |
| `POST /api/admin/posts` | 把 Markdown 提交到 GitHub，触发 Pages 重建 |
| `GET/POST /api/admin/gallery` | 相册管理：列出现有文件（含缩略图、说明）、重命名、删除 |

安全上的取舍，都是刻意的：

- **不存明文 IP**。限流用的是 `SHA-256(IP + 固定盐)` 的前 12 字节，只用于去重和限流，不能反查。
- **留言先审后发**。公开接口永远只读 `approved`，没有「提交即显示」的路径。
- **渲染一律 textContent**。留言正文不做 Markdown、不拼 HTML，XSS 没有落点。
- **每个写接口都重新验 Cookie**。会话是无状态 HMAC，服务端不存 session 表，也撤不掉单个会话——想强制下线就改 `ADMIN_SECRET`。
- **后台页面本身是静态的**。它不含任何数据，数据全在鉴权后的 API 后面，所以别人打开 `/admin/` 只会看到登录框。

## 十、环境变量一览

| 变量 | 作用 | 必需 |
|---|---|---|
| `ADMIN_PASSWORD` | 后台登录密码 | 是 |
| `ADMIN_SECRET` | 会话签名密钥，32+ 随机字符 | 是 |
| `DB` | D1 绑定（wrangler.toml 里配置） | 是 |
| `TURNSTILE_SECRET` | Turnstile 服务端校验；不配则跳过校验 | 上线建议配 |
| `GITHUB_TOKEN` | 细粒度 token，仅目标仓库 Contents: Read & Write | 要后台发文章就必需 |
| `GITHUB_REPO` | `owner/repo` | 同上 |
| `GITHUB_BRANCH` | 默认 `main` | 否 |

## 十一、GitHub Pages 上线 + 自定义域名 wyr.de5.net

GitHub 免费托管、无需 Cloudflare 账号。代价：GitHub Pages 只有静态文件，**没有 Functions**，所以留言板与后台的「上传照片 / 审核留言 / 写文章」HTTP 接口在那个域名上不可用。留言板会自动降级成一句说明，不会报错。

### 1. 推送源码（一次）
需要一枚 **Fine-grained PAT**：Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token
- Repository access：Only select repositories → `Soulless-r/Soulless-r.github.io`
- Permissions → Repository permissions → **Contents: Read and write**（其余保持 No access）
- Expiration 建议 90 天

把 token 存进站点根目录的 `.gh-token`（已 gitignore），或临时用环境变量：

```powershell
$env:GH_TOKEN="github_pat_xxx"; node scripts/deploy-github.mjs --check   # 先只验权限
node scripts/deploy-github.mjs                                           # 真正推送
```

> MCP 里接的那个 GitHub 也能读到仓库，但用 `push_files` / `contents` 写文件会 403 `Resource not accessible by personal access token` —— 那是 token 的 contents 写权限缺失，与本脚本无关。

### 2. 打开 Pages
仓库 → Settings → Pages：
- Source 选 **Deploy from a branch** → Branch 选 `main`、目录 `/(root)` → Save
  （仓库里推的就是构建好的成品；不用 Actions，也就不需要 workflow 权限。改完内容本地跑 `node scripts/build.mjs` 再推即可）
- Custom domain 填 **wyr.de5.net**（仓库根的 `CNAME` 文件已经是这个值）
- **Enforce HTTPS 不要勾**：证书由 Cloudflare 那侧签，GitHub 自己的 ACME 现在是 `bad_authz`（见第十三节），勾了会把人卡住

> 顺序很重要：DNS 没通之前**不要**往仓库放 CNAME 文件，否则 `soulless-r.github.io` 会被 301 到一个还不存在的域名，站点直接打不开。本站踩过这个坑。

### 3. 加照片（不需要后端）
静态托管下也能往相册加图，走命令行：

```powershell
node scripts/add-photos.mjs D:\相片\a.jpg D:\相片\b.jpg --cat 航拍 --caption "傍晚天际线"
node scripts/add-photos.mjs D:\相片\c.jpg --cat 日常 --push   # 加完顺手推上线
```

脚本会：EXIF 转正 → 长边压到 2400px、JPEG q86 → 落到 `content/gallery/<分类>/`，同时出一张长边 720 的 `<名>.thumb.jpg` → 追加一行说明到 `content/gallery/captions.txt` → 重新构建。想保留原图尺寸加 `--keep`。

网格用缩略图、灯箱用大图：`scripts/build.mjs` 里的 `walkImages` 会跳过 `*.thumb.*`（不当成独立照片），每张图除了包出 `<名>.svg` 还会包出 `<名>.thumb.svg`，`<img>` 指向缩略图、`data-full` 指向大图。手放进去、没有缩略图的照片不会报错，网格会退回用大图（只是首屏会重一些）。

分类就是子目录名，直接建目录也认。`captions.txt` 每行格式 `分类/文件名 | 说明`。

相册也放得下动图和视频：`content/gallery/<分类>/` 里的 `.gif` / `.mp4` / `.webm` **原样拷贝**发布（不包 SVG、不转码）；网格里视频停在第 0.1 秒那一帧并盖一个播放徽标，点开是灯箱里的原生 `<video controls>`，左右键与 Esc 行为跟图片一致。JPG / PNG / WebP / AVIF 仍走 `wrapRaster` 包成内嵌 SVG。

### 4. 浏览器里的「上传到 GitHub」那颗按钮
它调用的是 `/api/upload`，现在由 `wyr.de5.net` 上的 Worker 路由接管（第十三节）。只要 Worker 里配了 `GITHUB_TOKEN` 就能用。

上传接受 JPG / PNG / WebP / GIF / MP4 / WebM：图片上限 12MB、视频上限 25MB（`functions/api/upload.js` 里的 `MAX_IMAGE` / `MAX_VIDEO`）。提交后 GitHub Actions 会自动重建，动图与视频直接进 `assets/gallery/`。

## 十二、后端：两个 Worker（当前架构）

静态站留在 GitHub Pages，接口单独打成 Worker。最终形态是**同源**：`wyr.de5.net/api/*` 这条路径的请求在 Cloudflare 边缘就被 Worker 拦下，其它路径照常回源到 GitHub Pages。

```
浏览器  https://wyr.de5.net/api/*      →  Worker yaoran-edge（CORS 层）→ service binding → Worker yaoran-api → D1
浏览器  https://wyr.de5.net/其它       →  GitHub Pages（soulless-r.github.io）
```

同源的好处：没有跨域，Cookie 不再需要 `SameSite=None`，前端也不用注入 `window.SITE_API_BASE`（`site.config.mjs` 里 `apiBase` 留空）。`workers\.dev` 那条老路在国内网络被 DNS 污染，只能当备用，见第 3 小节。

### 1. 打包与本地跑

```powershell
node scripts/build-worker.mjs            # functions/ → dist-worker/worker.mjs（零依赖，自己剥 import/export）
node --check dist-worker/worker.mjs      # 语法自检

# 本地跑（Windows 必须先把 TMP 指到项目内，否则 workerd 报 CreateDirectory 拒绝访问）
New-Item -ItemType Directory -Force .wrangler\tmp
$env:TMP="$PWD\.wrangler\tmp"; $env:TEMP=$env:TMP
& ..\.cf-tools\wrangler\node_modules\.bin\wrangler.cmd dev -c wrangler.worker.toml --port 8787 --local
```

线上验收用 `node scripts/e2e-live.mjs`（真实浏览器打 https://wyr.de5.net：首页/文章/相册/留言投递/后台登录/审核通过/公开可见）与 `node scripts/clean-live.mjs`（删掉验收留言）。本地接口验收见第五节。

### 2. 部署

MCP 的 `mcp__cloudflare-api__execute` 打 `PUT /accounts/{id}/workers/scripts/yaoran-api`（multipart：metadata JSON + worker.mjs，Blob 类型 `application/javascript+module`），metadata 在 `dist-worker/metadata.json` 里，D1 绑定 `f307a008-184b-4938-a81b-f1275387d4f7`。

`workers/edge.mjs` 是 CORS/顺手集散层，部署为 Worker `yaoran-edge`，靠 service binding `API → yaoran-api (production)` 转发。同源之后它其实可以不用了（浏览器不再跨域），保留是因为它还兜着 `soulless-r.github.io` 那种直连老地址。

密钥用 `PUT …/workers/scripts/yaoran-api/secrets`：`ADMIN_PASSWORD`、`ADMIN_SECRET`；普通变量 `GITHUB_REPO`、`GITHUB_BRANCH`、`COOKIE_SAMESITE=None`（同源后可以改回 `Lax`）。**口令只存在 Cloudflare secret 里，不要写进仓库**：改 secret 后立即生效，前端不用动。

### 3. 一个必须知道的事实：workers.dev 在部分网络不可用

在这台机器（国内网络，2026-11-29 实测）：`yaoran-api.yaoran.workers.dev` 与 `*.pages.dev` 的 DNS 被污染（解析到 174.37.154.236 / Facebook 的 IPv6 段，curl 直接 HTTP 000），而 `www.cloudflare.com`、`soulless-r.github.io`、`api.github.com` 都正常 200。这就是后来改走自有域名 + 路径路由的直接原因：**被污染的只有免费子域，Cloudflare 边缘本身是通的**。

顺带一条硬限制：`mcp__cloudflare-api__execute` 的沙箱只放行 `api.cloudflare.com`，拉 raw.githubusercontent.com / cdn.jsdelivr.net 都是 403。所以 Worker 没法「先推 GitHub 再让 Worker 自己拉代码」，只能把代码塞进 execute 的 code 字符串（`async () => { … }` 的函数表达式）。

同一批实测里可达的免费后端：Netlify（`*.netlify.app` 200）、Firebase Hosting（301 → 可达），留作后路。

### 4. 相册上传仍缺一枚 token

`/api/upload` 与后台发文章都用 `GITHUB_TOKEN` 往仓库写 Markdown/图片。没配就返回 503 并提示。配上之后（Fine-grained PAT，Contents: Read and write，仓库 `Soulless-r/Soulless-r.github.io`）这两条链路才真正可用。

## 十三、域名 wyr.de5.net 与 TLS（2026-11-29 打通）

域名来自**免费域名服务 DNSHE**（面板 my.dnshe.com，GitHub 登录），不是买的。它只是一个普通域名，能不能用取决于能否把 NS 交给 Cloudflare —— 这一步已经做完：

1. DNSHE → 「添加 DNS 解析记录」→ 记录类型选 **NS 记录** → 记录名称 `@` → 记录内容填 DNS 服务器地址，两条分别是 `brit.ns.cloudflare.com`、`denver.ns.cloudflare.com`（CF 建 zone 时分配的）。
2. Cloudflare 建 zone `wyr.de5.net`，zone_id `c57554cde019b714df9f319eb8fcc5a0`，账号 `36143b9e1d8196657ad3f81586e12abd`。
3. 等 zone 从 `pending` 变 `active`（本次约几分钟）。

### zone 里现在只有三条记录

| 名称 | 类型 | 内容 | 代理 |
|---|---|---|---|
| `wyr.de5.net` | CNAME | `soulless-r.github.io` | 已代理 |
| `www.wyr.de5.net` | CNAME | `wyr.de5.net` | 已代理 |
| `_acme-challenge.wyr.de5.net` | TXT | 两条 ACME 校验值 | — |

Worker 路由两条：`wyr.de5.net/api/*` 与 `www.wyr.de5.net/api/*` → `yaoran-edge`。其它路径不进 Worker，直接回源 GitHub Pages。

### 几个必须记住的坑

- **不要用子域做 API。** 给主机名绑 Worker 自定义域（`workers/domains`）或子域 route 之后，Cloudflare 只发 `AAAA 100::`、没有 A 记录，本机无 IPv6 就完全打不开；再叠加新子域的通用证书还没签发，TLS 直接失败。改成**路径级 route**（`wyr.de5.net/api/*`）以后，apex 的 A 记录照常解析，一次就通。
- **通用 SSL 卡在 `pending_validation` 时**：CF 要求 `_acme-challenge.wyr.de5.net` 的 TXT，凭据会在 SSL/TLS → Edge Certificates 里显示；手工补上 TXT 后如果还不动，把 Universal SSL 关掉再打开强制重建订单，本次约 1 小时内变 `active`。
- **SSL 模式用 Full，不要 Full (strict)**：源站是 GitHub Pages，它自己的证书对 `wyr.de5.net` 是 `bad_authz`（GitHub 的 ACME 授权坏了，重建订单也没修好），strict 会 526。
- **Always Use HTTPS 打开**，否则 http 与 https 两套缓存并存，容易看到旧样式。
- **GitHub Pages 那边不要勾 Enforce HTTPS**：证书由 Cloudflare 签，GitHub 的证书状态一直 `bad_authz`，勾了只会把自己的访问卡死。

### 站点侧配置

- `site.config.mjs`：`url: "https://wyr.de5.net"`，`apiBase: ""`（留空 = 同源 `/api`，本地 `wrangler dev` 也用同源）。
- `admin/index.html`：`API_BASE = ""`，同样走同源。
### 部署后必须清一次 CDN 缓存

Cloudflare 代理之后 `/assets/` 下的文件会被边缘缓存（实测：推了新占位图，线上仍是旧图，带 `?cb=1` 才是新的）。改完图/样式推送完，顺手清一次：

```js
POST /zones/c57554cde019b714df9f319eb8fcc5a0/purge_cache
{ "files": ["https://wyr.de5.net/assets/gallery/航拍/01-dusk-skyline.svg", "https://wyr.de5.net/", "https://wyr.de5.net/gallery.html"] }
```

（`mcp__cloudflare-api__execute` 里写 `async () => { await fetch(…, {method:"POST", headers:{...}}); }`，返回 `success:true` 即可。）

## 十四、提交即上线（GitHub Actions 自动构建）

问题：后台「写文章」和「上传照片」只把源文件（`content/posts/*.md`、`content/gallery/**`）提交进仓库，而页面是 `node scripts/build.mjs` 生成的静态 HTML。仓库里没有服务端构建，所以新文章不会自己出现在页面上。

解决：`.github/workflows/build.yml`。规则：

| 触发 | 动作 |
|---|---|
| 推送到 `main` 且改动涉及 `content/**`、`src/**`、`assets/css/**`、`assets/js/**`、`scripts/build.mjs`、`scripts/wrap-assets.mjs`、`site.config.mjs` | 跑 `node scripts/build.mjs`，有变化就提交一条 `build: 自动生成页面 [skip ci]` |
| 手动 | Actions 页面点 Run workflow |

- 提交信息里的 `[skip ci]` + Actions 用 `GITHUB_TOKEN` 推送（不会再触发新 workflow），所以不会循环。
- 实测：后台发一篇文章 → 30 秒后 `/posts/<slug>.html` 已经能打开（不需要本地跑任何命令）。
- `build.mjs` 末尾会清掉 `posts/` 里没有对应 `.md` 的孤立 HTML，删文章不会留死链。
- 本地仍然可以随时 `node scripts/build.mjs && node scripts/deploy-github.mjs` 强制重推（改了 CSS/模板想立刻看到效果时用）。

## 十五、相册：照片 / 动图 / 视频

| 类型 | 支持格式 | 单文件上限 | 页面上怎么显示 |
|---|---|---|---|
| 照片 | JPG / PNG / WebP / AVIF | 12MB | 网格用长边 520 的缩略图，点开加载长边 1600 的原图 |
| 动图 | GIF | 12MB | 网格里先是一张写着「动图」的卡，点一下才把 GIF 装进来播放；再点开灯箱也是动的 |
| 视频 | MP4 / WebM | 25MB | 网格只取第一帧（`#t=0.1`）+ 播放徽标，灯箱里是带控制条的 `<video>` |

构建规则（`scripts/build.mjs`）：

- 照片会被 `wrapRaster()` 包成内嵌 base64 的 SVG（网格版 + `.thumb.svg` 缩略版），GIF 和视频按原样复制到 `assets/gallery/`，不改一个字节。
- 有 `<名字>.thumb.jpg` 就用它做网格图，没有就用原图；`content/gallery/captions.txt` 里 `分类/文件名 | 说明` 的说明会挂到灯箱标题上。
- 每次构建会清掉 `assets/gallery/` 下没有来源文件的产物，删照片不会留死链。
- 动图不自动播：网格里先是一张写着「动图」的卡，点一下才把 GIF 插进卡片自己播（有些系统、省电模式或流量节省会把自动播的 GIF 冻在第一帧，点了才动）。再点一次才开灯箱看大图。

后台相册管理（`/admin/` → 相册 → 「管理已有照片」）：

- 下拉可以按分类筛选，每行显示缩略图、文件名、分类 · 大小 · 类型 · 说明。
- **重命名**只改名字、保留原扩展名；缩略图 `*.thumb.jpg` 一起改，`captions.txt` 里指向它的那行也跟着改，说明不会丢。
- **删除**会同时删掉主文件、缩略图和 `captions.txt` 里那一行；同名文件已存在时改名会被拒绝（409），避免互相覆盖。
- 写操作都是「先读 SHA 再写」，一轮只动一个文件；改完等 GitHub Actions 自动构建（约 30 秒）。

## 十六、后台的文章管理

`/admin/` → 文章管理，列出 `content/posts/` 下每一篇（标题、日期、slug、大小、摘要）：

- **编辑**：点「编辑」把整篇（front matter + 正文）载回「写文章」表单，标题、日期、摘要、标签、正文都能改；编辑态下 slug 锁定（要换文件名就新建一篇），保存按钮变成「保存修改」，走的是同一套覆盖逻辑。
- **删除**：确认后删掉仓库里的那个 `.md`，Actions 构建时会把对应的 `posts/<slug>.html` 一起清掉，不留死链。
- 相关接口：`GET /api/admin/posts` 列表（含正文）、`GET /api/admin/posts?slug=x` 单篇、`POST {action:"delete", slug}` 删除。
- 面板里的「看最新相册 / 看最新文章」链接带时间戳，能绕过浏览器缓存，删改后想立刻确认用它们。

### 后台删改之后，本地要先对齐

后台的删改只发生在 GitHub 仓库上，本地 `content/` 还留着旧文件；而 `scripts/deploy-github.mjs` 是「本地镜像到远端」，直接跑就会把刚删掉的照片又推回去。

所以后台动过相册/文章之后，先在本地跑一遍：

```powershell
node scripts\sync-content.mjs   # 删掉本地比远端多的 content/ 文件，并列出反向差异
node scripts\build.mjs
node scripts\deploy-github.mjs
```

`content/brand/` 是本地设计源（`SKIP_DIRS` 里，不推远端），脚本刻意跳过它。

## 十七、说说、时间轴与站内搜索

三样都是从「参考 Kirameku 那类项目」里挑出来、但在零依赖静态架构里也能跑的功能。

### 说说（/moments.html）

一条说说就是一个 Markdown 文件，放在 content/moments/：

```markdown
---
date: 2026-11-30 22:40
tags: 站点, 随手
---

正文随便写，支持普通 Markdown（粗体、行内代码、链接、列表都行）。
```

- `date` 用 `YYYY-MM-DD HH:MM`，缺时间就按 00:00 排；列表按时间倒序，新的在上面。
- `tags` 会渲染成卡片底部的 `#标签`。
- 每条卡片有固定锚点 `/moments.html#m-<文件名>`，可以被别处链接、也会出现在搜索与时间轴里。
- 没有说说时页面显示「还没有说说。」，不会出现空列表。

### 时间轴（/timeline.html）

把文章和说说混在一条时间线上，按年分组：`文章` 是浅黄徽标，`说说` 是蓝色徽标，日期是 `MM.DD`，点标题直接跳过去。数据全部来自 `content/posts/` 和 `content/moments/`，不用额外维护。

### 站内搜索（右上角放大镜 / `/` / `⌘K`）

- 构建时生成 `/search.json`：每篇文章（标题、URL、标签、摘要）+ 每条说说（前 26 字当标题、后面的字当摘要）。
- 打开后输入关键词，纯前端过滤：多个词用空格分开，要求全部命中；标题命中的排在前面；结果里把命中的词标红。
- 键盘：`↑↓` 选择、`Enter` 打开、`Esc` 关闭；索引还没下载完时先显示「正在载入索引…」，到了会自动补上结果。
- 没有后端、没有第三方统计，索引大小就是当前内容量（几十 KB 级别）。

---

## 十八、友链、亮色主题、相关文章、后台发说说

### 友链（/friends.html）

条目写在 `content/links.md`，每行一条 Markdown 列表：

```markdown
- [名字](https://example.com) — 一句描述
```

破折号后的描述可以不写。页面底部有一张「我的站点」卡片（名字 / 地址 / 一句话，取自 `site.config.mjs`），方便别人复制。

### 亮色主题

导航栏右侧的圆按钮切换暗色 / 亮色，选择存 `localStorage.theme`，下次打开不变。**默认是暗色**，不跟随系统——这套视觉身份是深色玻璃，跟着系统走会让第一次访问的人看到另一套东西。

- `<head>` 里有一段内联脚本先决定 `html[data-theme]`，再解析 CSS，所以不会闪一下白。
- 亮色不是简单反色：`html[data-theme="light"]` 重定义了 `--bg / --ink / --line / --glass-bg` 等变量，另外给导航底色、R 标（`filter:invert(1) hue-rotate(180deg)`）、手写签名（白字 PNG 在浅底不可见，改 `filter:invert(1)` 且只保留书写动画）单独写了覆盖。
- 加新组件时如果用了写死的 `rgba(255,255,255,...)` 高光，记得在亮色块里补一条深色高光，否则亮色下看不见。

### 相关文章

文章页底部按标签重合度挑最多 3 篇（同标签越多越靠前，其次按日期倒序）。只有一篇、或没有共同标签时不显示这个区块。

### 首页「最近说说」

取最近 3 条说说的前 72 个字，点进去跳到 `/moments.html#m-<文件名>`。一条说说都没有时整块自动隐藏（构建时输出 `hidden`）。

### 后台发说说（/admin/ → 说说）

- 时间留空就用当前北京时间（文件名是 `m-YYYY-MM-DD-HHMM`，重名自动加 `-2`）；标签用逗号分。
- 直接写进 `content/moments/`，等 GitHub Actions 自动构建（约 1 分钟）后出现在说说页、时间轴和首页。
- 接口：`GET /api/admin/moments`（最近 40 条）、`POST`（发一条）、`POST {action:"delete", slug}`（删一条）。
- 和相册、文章一样：**后台删改过 `content/` 之后，本地要先跑 `node scripts\sync-content.mjs` 再构建部署**，否则下次发布会把删掉的又推回去。

---

## 十九、音乐板块（自建网易云 API）

前台 `/music.html`：圆形封面 + 同心描边环（播放时缓慢旋转）、进度条可拖动、上一首/播放/下一首、三种循环模式（列表循环 / 单曲循环 / 随机，记在 localStorage）、音量与静音、当前歌词高亮、可收起的播放列表。UI 参考 Kirameku 的音乐页，Tailwind 的类名全部翻译成本站的玻璃风。

### 数据从哪来

音乐不经过构建，全部由 Worker 现取：

| 接口 | 作用 | 缓存 |
|---|---|---|
| `GET /api/music?action=playlist[&id=歌单id]` | 歌单信息 + 曲目（≤500 首） | 300s |
| `GET /api/music?action=url&id=歌曲id` | 取播放地址（`level=standard`，失败回退老接口） | 60s |
| `GET /api/music?action=lyric&id=歌曲id` | LRC 歌词 | 3600s |

三个都走 `caches.default`（key 带 `x-music-key` 头），所以同一个歌单不会被反复打上游。

### 需要三个环境变量（都是 yaoran-api 的 secret / 变量）

| 名字 | 必填 | 说明 |
|---|---|---|
| `MUSIC_API` | 是 | 自建网易云 API 的根地址，**不要带结尾斜杠**，建议 https |
| `MUSIC_PLAYLIST` | 是 | 默认歌单 id（前端 `action=playlist` 不传 id 时用它） |
| `MUSIC_COOKIE` | 否 | 有 VIP 歌曲才需要，整段 `MUSIC_U=…; __csrf=…` 原样填 |

没配 `MUSIC_API` 时，`/api/music` 返回 503 + 一句中文提示，页面自动把配置步骤（`#mu-setup`）显示出来，不会白屏。

### 自建上游（NeteaseCloudMusicApi）

Cloudflare Worker 不能直连网易云，必须自己跑一个 [Binaryify/NeteaseCloudMusicApi](https://github.com/Binaryify/NeteaseCloudMusicApi)：

```bash
# 方式一：Docker（最省事）
docker run -d --name netease-api -p 3000:3000 binaryify/netease_cloud_music_api

# 方式二：本机 Node
git clone https://github.com/Binaryify/NeteaseCloudMusicApi
cd NeteaseCloudMusicApi && npm i && node app.js   # 默认 127.0.0.1:3000
```

关键约束：

- 这个服务必须能从公网访问（VPS + 反代、Railway / Render / Zeabur、或本机 `cloudflared tunnel --url http://127.0.0.1:3000`）。localhost 不行，Worker 在 Cloudflare 上。
- 记得给反代配 HTTPS，并把域名填进 `MUSIC_API`，例如 `https://music.example.com`。
- 歌单必须是**公开**歌单（网易云 App → 歌单 → 分享 → 复制链接，`id=` 后面那串数字就是 `MUSIC_PLAYLIST`）。
- 换歌单不需要重新部署 Worker：改 `MUSIC_PLAYLIST` 变量即可（Dashboard → Workers → yaoran-api → Settings → Variables）。

### 本次上线时的状态

页面与路由已经上线（`/music.html`、`/api/music` 已挂到 yaoran-api），环境变量还没配，所以前台显示的是配置指引面板。配好 `MUSIC_API` 与 `MUSIC_PLAYLIST` 后刷新即可听。


## 二十、首页身份卡

首屏不再是居中的头像 + 签名，而是一张玻璃卡（布局参考 Kirameku 的 ProfileCard，配色回本站）：

- 左：暖色环头像（`linear-gradient(150deg,#E87367,#C9622F)`，hover 缩放 + 轻转），点击进 `/about.html`。
- 右：`Hi！我是` + 手写签名位图（`assets/img/signature.png`，仍走 `sigWrite` 写字 + `sigGlow` 光晕两段动画）、`欢迎来到我的个人博客`、`最近更新 {{UPDATED}}`。
- 中间：`读文章 / 关于我 / 看相册` 三个按钮（`.pcard .hero-actions` 强制左对齐，不再居中）。
- 底部：`文章 / 说说 / 照片` 三项计数（数字统一用 `--ink`，只有粗细与字距区分层级）+ 右侧 GitHub / X / 邮箱 / RSS 四个方形图标。

数据来源：`scripts/build.mjs` 的 `common` 里注入 `{{COUNT}}`（文章数）、`{{SAY_COUNT}}`（说说数）、`{{PHOTO_COUNT}}`（相册条目数，含 GIF 与视频）、`{{LINK_GH}}` / `{{LINK_X}}` / `{{LINK_RSS}}`（读 `site.config.mjs` 的 `links`）。

改版时注意两点：

- 亮色主题下主按钮必须单独覆盖成深底白字（`html[data-theme="light"] .btn--primary`），否则白底白按钮几乎看不见。
- 签名在亮色下只保留 `sigWrite`，`sigGlow` 的关键帧会改 `filter`，和 `invert(1)` 打架。

---

## 二十一、视觉改版 v2：暖石墨 + 一张照片条

方向：站点是「台灯下的纸与墨」，不是夜空极光。所有表面用一套偏暖的石墨中性色，颜色只出现在相册照片、手写签名和那一处暖红强调色里。

- **变量**（`assets/css/main.css` 第 1 节）：`--bg #0B0B0C`、`--ink #F2F0EC`、`--ink-2/3/4 = .80/.60/.44`、`--line rgba(242,240,236,.14)`、`--line-soft .085`。亮色是同一套暖阶：`--bg #F7F5F1`、`--ink #15130F`。
- **拿掉的 AI 感**：`.aurora` 的冷蓝径向渐变改成 `#16130F → #0B0B0C` 的暖石墨；`.backdrop` 的模糊 R 标从 `opacity .42` 降到 `.16`、模糊 56px；`.pcard::after` 的红色光斑改成一条上沿高光；头像环从三段彩虹渐变改成两段暖红；统计数字不再三种颜色。
- **节奏**：`.hero--intro` 的 `padding-bottom` 从 48–88px 收到 22–38px，`.section--tight` 从 40–68px 收到 30–54px，`.page-head` 底部与 `.filters` 顶部同步收紧，首页卡片到「最近说说」之间原来约 150px 的空区消失。
- **首页照片条**：新增「最近拍的照片」小节（`src/pages/index.html` 的 `.photo-mini`，CSS 第 21 节）。`scripts/build.mjs` 的 `photoStrip` 按分类各取一张、凑满 6 张，用相册缩略图；`{{PHOTO_HIDDEN}}` 让没有照片时整节隐藏。900px 以下变 3 列。
- 验证：9 个页面 ×（暗/亮）×（1440/390）横向溢出 0、无 pageerror；线上 commit 7b872a1c，CF purge 后 `/assets/css/main.css` 已是新变量。

---

## 二十二、正文排版、分类横滑、首页杂志化与迷你播放器

- **正文排版**（`assets/css/main.css` 第 10 节，亮色补充在第 22 节）：阅读栏宽从 70ch 收到 `38em`（中文一行 34–38 字），字号 `1.05rem` / 行高 `1.95`，正文色改成暖 `--ink-2`；h2 上方加一条 `18×2` 的暖红小节标（`::before`），`h3` 与 `strong` 用 `--ink` 而不是纯白；行内 `code`、引用块、代码块、表头一起换暖色，亮色主题单独给了链接 #A83B2E、行内代码 #8C3A2E、代码块浅底。
- **分类横滑**（`.filters`）：flex-wrap:nowrap + overflow-x:auto + scroll-snap-type:x proximity，隐藏滚动条；≤820px 时左右各负一个 `--gut` 出血到屏幕边，并加了一层 `mask-image` 渐隐，避免两行挤在一起。筛选逻辑没动，仍是 `gallery.js` 给 `.gal-item` 设 `hidden`。
- **首页杂志化**：`.magazine` 两列（`1.3fr` 写 / `1fr` 照），左列是「最近在写」+ 头条卡 `.post-lead`（build.mjs 的 `postLead()` 渲染第一篇，其余进 `.featured-rest` 的行式列表），右列是「最近拍的」3×2 方形缩略图；≤900px 变单列；没有照片时 `.magazine:has(.mag-side[hidden])` 收成单列，不留半截空格。
- **迷你播放器**（`assets/js/player.js`，由 `build.mjs` 的 `page()` 注入到每一页，标记是 `#nowbar`）：
  - 顶部歌词条默认隐藏，点播放才出现（出现时给 `html` 加 `bar-on`，把 `main` 的 `padding-top` 推到 56px，内容随之下移、不和歌词条压在一起；关闭时收回）；显示当前歌词行（`250ms` 一 tick）、曲名 · 歌手，右侧上一首 / 暂停 / 下一首 / 停止。停止会清掉 src 并隐藏整条。
  - 不在音乐页时自己建一个隐藏的 `<audio>`，按需 `GET /api/music?action=url|lyric|playlist`；**在音乐页直接退出**（那一页有完整播放器），避免两个播放器打架。
  - 上一首 / 下一首依赖 `action=playlist`（不传 `id` 时用 Worker 的 `MUSIC_PLAYLIST`）。
  - 首页音乐卡（`src/pages/index.html` 的 `.mcard`）：显示上次听到的曲名 / 封面（`localStorage.music-now`），点「播放」就在本页开始播；`music.js` 播放时会把 `music-now = {id,name,artist,cover}` 写进去，两处共用同一份状态。
- 验证：10 个页面 ×（暗/亮）×（1440/390）横向溢出 0、无 pageerror，`nowbar` 初始都是 `hidden`；用拦截的假歌单验过歌词行切换（第一句→第二句）、下一首、停止；正文页量到阅读栏 608px、字号 16.8px、行高 32.76px、`h2::before` 是 18×2 rgb(216,85,74)；相册页 390px 下分类条单行（`scrollWidth 740 > clientWidth 390`），点「猫」后可见 3 张、点「全部」回到 66 张。



## 二十三、跨页连续播放、灵动岛与音乐页唱片

这一版把「听歌」从音乐页的一件事，变成全站的一件事：首页卡片点播放，翻到任何一页都不断，顶部胶囊（灵动岛）常驻显示当前歌词。

### 为什么是软导航（pjax）

纯静态多页站想让音乐跨页不断，唯一可靠的做法是「不整页重载」：整页重载会销毁 `<audio>`，而浏览器又不允许没有用户手势的自动续播。所以引入了 `assets/js/pjax.js`：

- 只抓目标页 HTML，替换 `<main id="main">` 的内容，导航、页脚、灵动岛、`<audio>` 都留在原地；
- 只接管同源、`.html` 或 `/` 结尾的链接；`/admin`、`/api`、外链、`#`、`mailto:` 一律走普通跳转；
- 请求带 `X-PJAX: 1` 头并校验 `content-type` 含 `text/html`，任何异常都退化成 `location.href` 整页跳转（宁可慢，不要坏）；
- 前进/后退用 `history.pushState` + `popstate` 还原，滚动位置记在 state 里；
- 换页后发 `pjax:load` 事件，页面脚本据此重新认领新 DOM。

### 脚本分工

| 文件 | 角色 |
| --- | --- |
| `assets/js/player.js` | 全局播放引擎，全站唯一的 `<audio id="np-audio">`，对外暴露 `window.NowPlayer` |
| `assets/js/music.js` | 音乐页的薄 UI，所有操作转调 `NowPlayer`，不再自己建 audio |
| `assets/js/pjax.js` | 软导航 |
| `assets/js/main.js` | 交互层；已拆成 `boot()`，监听 `pjax:load` 重跑 reveal / 目录高亮 / 代码复制 / 标签筛选 |

播放器 API（其它页面想控制播放就调这些）：`on/off/get`、`loadPlaylist/playAt/play/toggle/step/next/prev`、`setMode/cycleMode/seek/setVolume/toggleMute/stop`。当前曲目存在 `localStorage.music-now`，换页、刷新后卡片都能接着显示。

### 顶部灵动岛

- 结构在 `scripts/build.mjs` 的 `page()` 里生成：`#np-island` > `.is-cover`（封面或占位点）+ `.is-info`（歌词 / 曲名）+ `.is-acts`（上一首、播放暂停、下一首、停止）+ 底部 2px 进度条；
- 不播放时 `.island` 是 `opacity:0; visibility:hidden; pointer-events:none`，播放时加 `.is-on` 弹出来；同时给 `<html>` 加 `island-on`，由 `html.island-on main{padding-top:58px}` 把正文推下去，避免胶囊压住首屏；
- 想改胶囊宽度/位置，只动第 24 节里的 `.island`；想让它在更多页面常驻，不需要改模板——它本来就在每一页里。

### 音乐页的圆形透明唱片

`.mu-disc` 是半透明玻璃圆盘 + `repeating-conic-gradient` 的细密纹路（黑胶沟槽），中心 `.mu-cover` 是 54% 宽的封面；播放时整块 `animation:muSpin 26s linear infinite` 慢转，封面跟着转（像唱片标签）。

坑：给 `<img>` 写了 `width`/`height` 属性时，只写 `aspect-ratio:1` 不够，必须显式 `height:auto`，否则高度会被属性值锁死（实测 125×232 的怪比例）。

### 排查这类问题的方法

`document.querySelector("#np-island").classList.contains("is-on")` 判断胶囊是否出现；`document.getElementById("np-audio").currentTime` 每次软导航后要继续增长才算「不断歌」；软导航是否生效看挂在 `window` 上的临时标记是否还在。
