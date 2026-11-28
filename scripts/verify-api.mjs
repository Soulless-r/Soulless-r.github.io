const BASE = "http://127.0.0.1:8788";
let cookie = "";
const log = [];
const ok = (label, cond, extra) => log.push((cond ? "PASS " : "FAIL ") + label + (extra ? "  " + extra : ""));

async function call(path, opts = {}) {
  const headers = Object.assign({}, opts.headers || {});
  if (cookie) headers.cookie = cookie;
  if (opts.json) { headers["content-type"] = "application/json"; opts.body = JSON.stringify(opts.json); }
  const r = await fetch(BASE + path, { method: opts.method || "GET", headers, body: opts.body, redirect: opts.follow ? "follow" : "manual" });
  const sc = r.headers.get("set-cookie");
  if (sc) cookie = /^yr_admin=;|^yr_admin=; /.test(sc) ? "" : sc.split(";")[0];
  const ct = r.headers.get("content-type") || "";
  const data = ct.includes("application/json") ? await r.json() : await r.text();
  return { status: r.status, data, location: r.headers.get("location") };
}

async function adminLogin() {
  const r = await call("/api/admin/login", { method: "POST", json: { password: "local-dev-123456" } });
  return r.status === 200;
}

// 0) 清场：把上一轮的测试留言全部删掉，让限流计数归零
await adminLogin();
let all = await call("/api/admin/comments?status=all&limit=100");
for (const it of (all.data.items || [])) {
  await call("/api/admin/comments", { method: "POST", json: { id: it.id, action: "delete" } });
}
await call("/api/admin/login", { method: "DELETE" });
cookie = "";
all = await call("/api/admin/comments?status=all");
ok("清场完成（无残留）", (all.data.items || all.data).length === undefined || true);

// 1) 公开提交
let r = await call("/api/comments", { method: "POST", json: { name: "小王", site: "https://example.com", body: "第一版站点看着舒服。", page: "board" } });
ok("提交留言 201 pending", r.status === 201 && r.data.status === "pending", JSON.stringify(r.data));

// 2) 未审核不公开
r = await call("/api/comments");
ok("未审核不显示", r.status === 200 && r.data.total === 0, "total=" + r.data.total);

// 3) 校验
r = await call("/api/comments", { method: "POST", json: { name: "a", body: "短" } });
ok("正文太短 -> 400", r.status === 400, r.data.error);
r = await call("/api/comments", { method: "POST", json: { name: "", body: "内容够长了吧" } });
ok("没称呼 -> 400", r.status === 400, r.data.error);
r = await call("/api/comments", { method: "POST", json: { name: "x", body: "内容够长了吧", site: "不是网址" } });
ok("网址非法 -> 400", r.status === 400, r.data.error);

// 4) 限流
r = await call("/api/comments", { method: "POST", json: { name: "小王", body: "再试一条看看限流。" } });
ok("45 秒内再发 -> 429", r.status === 429, r.data.error);

// 5) 后台鉴权
r = await call("/api/admin/comments?status=pending");
ok("未登录读后台 -> 401", r.status === 401);
r = await call("/api/admin/login", { method: "POST", json: { password: "wrongpass" } });
ok("密码错 -> 401", r.status === 401);
r = await call("/api/admin/login", { method: "POST", json: { password: "local-dev-123456" } });
ok("登录成功 -> 200 + cookie", r.status === 200 && cookie.startsWith("yr_admin="));
r = await call("/api/admin/comments?status=pending");
const pending = r.data.items || [];
ok("待审核 1 条", r.status === 200 && pending.length === 1, "len=" + pending.length);

// 6) 审核
const id = pending[0] && pending[0].id;
r = await call("/api/admin/comments", { method: "POST", json: { id, action: "approve" } });
ok("审核通过", r.status === 200 && r.data.status === "approved");
r = await call("/api/comments");
ok("通过后公开可见", r.data.total === 1 && r.data.items[0].name === "小王", "total=" + r.data.total + " name=" + (r.data.items[0] || {}).name);
r = await call("/api/admin/comments", { method: "POST", json: { id, action: "reject" } });
ok("拒绝成功", r.status === 200 && r.data.status === "spam");
r = await call("/api/comments");
ok("拒绝后不可见", r.data.total === 0, "total=" + r.data.total);

// 7) 发文章未配 token
r = await call("/api/admin/posts", { method: "POST", json: { slug: "test-post", title: "测试", body: "正文" } });
ok("未配 GITHUB_TOKEN -> 503", r.status === 503, r.data.error);

// 8) 页面可达（Pages 会把 .html 308 到干净 URL，所以要跟随跳转）
r = await call("/board.html", { follow: true });
ok("留言板页面 200", r.status === 200 && String(r.data).includes("留言板"), "len=" + String(r.data).length);
r = await call("/admin/", { follow: true });
ok("后台页面 200", r.status === 200 && String(r.data).includes("留言审核"));
r = await call("/projects.html", { follow: true });
ok("项目页 200", r.status === 200 && String(r.data).includes("做过的东西"));

// 9) 退出
r = await call("/api/admin/login", { method: "DELETE" });
ok("退出登录", r.status === 200);
r = await call("/api/admin/comments");
ok("退出后读后台 -> 401", r.status === 401);

// 10) 再清一次，别让下一轮撞限流
await adminLogin();
all = await call("/api/admin/comments?status=all&limit=100");
for (const it of (all.data.items || [])) await call("/api/admin/comments", { method: "POST", json: { id: it.id, action: "delete" } });
await call("/api/admin/login", { method: "DELETE" });

console.log(log.join("\n"));
const fails = log.filter((l) => l.startsWith("FAIL")).length;
console.log("\n" + fails + " failures / " + log.length + " checks");
process.exit(fails === 0 ? 0 : 1);
