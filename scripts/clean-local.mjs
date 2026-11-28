const BASE = "http://127.0.0.1:8788";
const pw = "local-dev-123456";
const login = await fetch(BASE + "/api/admin/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
const list = await (await fetch(BASE + "/api/admin/comments?status=all", { headers: { cookie } })).json();
let n = 0;
for (const c of list.items) {
  await fetch(BASE + "/api/admin/comments", { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ id: c.id, action: "delete" }) });
  n++;
}
const after = await (await fetch(BASE + "/api/comments")).json();
console.log("deleted " + n + " test rows; public total now " + after.total);
