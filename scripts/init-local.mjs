const BASE = "http://127.0.0.1:8788";
const r = await fetch(BASE + "/api/_init", { method: "POST", headers: { "x-init-key": "local-init" } });
console.log("init:", r.status, (await r.text()).slice(0, 300));
const g = await fetch(BASE + "/api/comments");
console.log("list:", g.status, (await g.text()).slice(0, 300));
