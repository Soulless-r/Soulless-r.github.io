// 站点唯一配置源：改这里，再 npm run build 即可。
export const site = {
  // 部署在域名根目录时保持 "/"；若部署到子路径（如 GitHub Pages 的 /repo/），改成 "/repo/"。
  base: "/",
  name: "幺然",
  title: "幺然 — 漏洞、航拍与笔记",
  description: "幺然（王一然）的个人站点：网络安全笔记、无人机航拍、AI 创作与高中学习记录。深色、克制、有质感。",
  author: "王一然",
  email: "hi@yaoran.example",
  url: "https://yaoran.example",
  // 后端 API 的地址。站点在 GitHub Pages 上是纯静态，留言板/后台要走跨域的 Worker。
  // 留空 = 同源 /api（本地 wrangler pages dev 时用这个）。
  apiBase: "https://yaoran-api.yaoran.workers.dev",
  // Cloudflare Turnstile 的站点密钥（公开的，可以写在这里）。留空则留言板不显示人机校验，
  // 上线前到 Cloudflare Dashboard → Turnstile 建一个站点，把 Site Key 填这里、Secret Key 配成 TURNSTILE_SECRET。
  turnstileSiteKey: "",
  links: {
    github: "https://github.com/",
    x: "https://x.com/",
    rss: "/rss.xml",
  },
};
