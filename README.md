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
- 一屏一个亮点：首页右侧的 R 玻璃面板、相册里的真实照片，其余位置保持安静。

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

只动 transform 与 opacity，时长走 --dur / --dur-slow；`prefers-reduced-motion` 下全部关闭并保留终态。
滚动揭示用 IntersectionObserver（rootMargin `0px 0px -12% 0px`、threshold .08）。

## 七、视觉与交互清单

- **液态玻璃三件套**：`backdrop-filter: blur(22px) saturate(170%)` + `::before` 用
  `mask-composite: exclude` 做 1px 渐变描边 + `::after` 左上柔光斑。
- **背景**：`.aurora`（4 层径向渐变，26s 缓动漂移）、`.grain`（SVG 噪点 data URI，3.5%）、`.vignette`。
- **动效**：滚动揭示（IntersectionObserver）、指针光斑跟随、英雄区视差、
  阅读进度条、目录随滚动高亮、代码块一键复制；全部在 `prefers-reduced-motion` 下关闭。
- **无障碍**：语义化标签、`aria-current` 标注当前页、可见焦点环、`text-wrap: balance` 标题；
  打印样式单独降级为白底黑字。
- **响应式**：1080 / 820 / 520 三档断点，320px 到 1440px 均无横向溢出（已验证）。
- **性能**：单 CSS 单 JS、无字体请求（系统字体栈）、图片预压缩，首屏基本没有阻塞资源。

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

## 十一、GitHub Pages 上线（当前路线）+ wyr.is-a.dev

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
- Custom domain 填 **wyr.is-a.dev**，等证书签发后勾 **Enforce HTTPS**
- 先不用管 DNS 报错：域名还没注册，等第 3 步把 PR 合了它才会通

### 3. 注册 wyr.is-a.dev
站点能通过 `https://soulless-r.github.io` 访问之后再提（is-a.dev 要求站点已经在线）：

```powershell
node scripts/open-domain-pr.mjs --dry   # 先看要提交的 JSON
node scripts/open-domain-pr.mjs         # fork → 建分支 → 提交 domains/wyr.json → 打印开 PR 的链接
```

打开它打印的链接，点 **Create pull request**（这一步必须人点：fine-grained token 没有你可能没有的 `is-a-dev/register` 仓库的 PR 写权限）。PR 里那几项勾选框要全勾上（TOS / 域名结构 / 站点可访问且完整 / 与软件开发相关 / 非商用）。

合并后等 5-30 分钟 DNS 生效，然后一条命令把域名接上：

```powershell
node scripts/enable-domain.mjs --check   # 只看 DNS 通没通
node scripts/enable-domain.mjs           # 写 CNAME + 设 Pages 自定义域名 + 强制 HTTPS
```

> 顺序很重要：DNS 没通之前**不要**往仓库放 CNAME 文件，否则 `soulless-r.github.io` 会被 301 到一个还不存在的域名，站点直接打不开（本站踩过这个坑，CNAME 已暂存为 `CNAME.pending`）。

### 4. 加照片（不需要后端）
静态托管下也能往相册加图，走命令行：

```powershell
node scripts/add-photos.mjs D:\相片\a.jpg D:\相片\b.jpg --cat 航拍 --caption "燕郊 · 傍晚天际线"
node scripts/add-photos.mjs D:\相片\c.jpg --cat 日常 --push   # 加完顺手推上线
```

脚本会：EXIF 转正 → 长边压到 2400px、JPEG q86 → 落到 `content/gallery/<分类>/` → 追加一行说明到 `content/gallery/captions.txt` → 重新构建。想保留原图尺寸加 `--keep`。

分类就是子目录名，直接建目录也认。`captions.txt` 每行格式 `分类/文件名 | 说明`。

### 5. 浏览器里的「上传到 GitHub」那颗按钮
它调用的是 `/api/upload`，只有 Cloudflare Pages 版本才有。等以后愿意开一个免费 Cloudflare 账号，把同一个仓库连过去，后台的留言审核 + 上传照片就全活了。

## 十二、API 走独立 Worker（2026-11-29 起的实际架构）

静态站留在 GitHub Pages，后端不再依赖 Pages Functions，而是单独打成一个 Worker：

```
浏览器  https://soulless-r.github.io   ─┐
                                       ├─ 跨域（CORS 白名单）→  https://yaoran-api.yaoran.workers.dev  →  D1
前端    window.SITE_API_BASE           ─┘
```

### 1. 打包与本地跑

```powershell
node scripts/build-worker.mjs            # functions/ → dist-worker/worker.mjs（零依赖，自己剥 import/export）
node --check dist-worker/worker.mjs      # 语法自检

# 本地跑（Windows 必须先把 TMP 指到项目内，否则 workerd 报 CreateDirectory 拒绝访问）
New-Item -ItemType Directory -Force .wrangler\tmp
$env:TMP="$PWD\.wrangler\tmp"; $env:TEMP=$env:TMP
& ..\.cf-tools\wrangler\node_modules\.bin\wrangler.cmd dev -c wrangler.worker.toml --port 8787 --local
```

本地那套 18 项接口检查（CORS 反射 / 投递 / 限流 / 登录 / 审核 / 拒绝外域 Origin）写在 `scripts/_verify-worker.mjs` 里，属于临时脚本，命名前缀 `_` 已被 gitignore。

### 2. 部署

MCP 的 `mcp__cloudflare-api__execute` 打 `PUT /accounts/{id}/workers/scripts/yaoran-api`（multipart：metadata JSON + worker.mjs，Blob 类型 `application/javascript+module`），metadata 在 `dist-worker/metadata.json` 里，D1 绑定 `f307a008-184b-4938-a81b-f1275387d4f7`。

密钥用 `PUT …/workers/scripts/yaoran-api/secrets`：`ADMIN_PASSWORD`、`ADMIN_SECRET`；普通变量 `GITHUB_REPO`、`GITHUB_BRANCH`、`COOKIE_SAMESITE=None`（跨域 Cookie 必须 `None; Secure`，本地 wrangler 用 `Lax`）。当前线上后台口令是 `wyr-2fK9-studio-2026`，**建议尽快换掉**：改 secret 之后重新部署即可，前端不用动。

### 3. 一个必须知道的事实：workers.dev 在部分网络不可用

在这台机器（国内网络，2026-11-29 实测）：`yaoran-api.yaoran.workers.dev` 与 `*.pages.dev` 的 DNS 被污染（解析到 174.37.154.236 / Facebook 的 IPv6 段，curl 直接 HTTP 000），而 `www.cloudflare.com`、`soulless-r.github.io`、`api.github.com` 都正常 200。也就是说：

- Worker 本身部署成功、D1 表建好了、接口逻辑本地 18 项全通过，但**在这套网络下从浏览器打不开它**；
- 因此留言板现在会显示「留言板这会儿连不上后台，先给幺然写信吧。」，后台的登录/审核/上传也会连不上；
- 换一个能正常解析 Cloudflare 的网络（手机流量/境外网络/公司网络）就好；也可以给 Worker 绑一个**自己的域名并托管在 Cloudflare**（Cloudflare 的边缘本身可达，被污染的只有免费子域）。

同一批实测里可达的免费后端：Netlify（`*.netlify.app` 200）、Firebase Hosting（301 → 可达）。若一定要换，`functions/` 的代码是标准 Fetch 风格，搬到 Netlify Functions 只需要把 `onRequest` 改成 `export default (req) => …` 的包装层。

### 4. 相册上传仍缺一枚 token

`/api/upload` 与后台发文章都用 `GITHUB_TOKEN` 往仓库写 Markdown/图片。没配就返回 503 并提示。配上之后（Fine-grained PAT，Contents: Read and write，仓库 `Soulless-r/Soulless-r.github.io`）这两条链路才真正可用。

