#!/usr/bin/env node
// 为 wyr.is-a.dev 准备 is-a.dev 的注册 PR：fork → 建分支 → 提交 domains/wyr.json → 打印开 PR 的链接。
// 用法：node scripts/open-domain-pr.mjs           （token 同 deploy-github.mjs）
//       node scripts/open-domain-pr.mjs --dry    只看要提交的 JSON
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UPSTREAM = "is-a-dev/register";
const SUBDOMAIN = process.env.DOMAIN_SUB || "wyr";
const SITE = process.env.DOMAIN_TARGET || "https://" + SUBDOMAIN + ".is-a.dev";
const BRANCH = "add-" + SUBDOMAIN;
const DRY = process.argv.includes("--dry");

const token = () => {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  const p = path.join(ROOT, ".gh-token");
  if (fs.existsSync(p)) return fs.readFileSync(p, "utf8").trim();
  console.error("没有 token：设置 GH_TOKEN，或写进 " + p);
  process.exit(1);
};

// is-a.dev 的 schema 只认 owner / records（多余字段会被 CI 判失败）
const payload = {
  owner: { username: "", email: "" },
  records: { CNAME: "soulless-r.github.io" }
};
let fileBody = "";

if (DRY) {
  payload.owner.username = "<你的 GitHub 用户名>";
  payload.owner.email = "<你的邮箱>";
  console.log("domains/" + SUBDOMAIN + ".json 内容：");
  console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

const TOKEN = token();
const api = async (method, url, body) => {
  const res = await fetch("https://api.github.com" + url, {
    method,
    headers: {
      authorization: "Bearer " + TOKEN,
      accept: "application/vnd.github+json",
      "user-agent": "wyr-domain",
      "x-github-api-version": "2022-11-28",
      ...(body ? { "content-type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 300) }; }
  if (!res.ok) throw new Error(method + " " + url + " → " + res.status + " " + ((data && data.message) || res.statusText));
  return data;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const main = async () => {
  const me = await api("GET", "/user");
  payload.owner.username = me.login;
  payload.owner.email = me.email || me.login + "@users.noreply.github.com";
  fileBody = JSON.stringify(payload, null, 2) + "\n";
  console.log("账号 " + me.login);
  console.log("要提交的文件：\n" + fileBody);

  try {
    await api("GET", "/repos/" + UPSTREAM + "/contents/domains/" + SUBDOMAIN + ".json");
    console.log("domains/" + SUBDOMAIN + ".json 已存在，先确认是不是自己的，否则换个子域。");
    process.exit(2);
  } catch (e) {
    if (!/404/.test(e.message)) throw e;
    console.log("domains/" + SUBDOMAIN + ".json 还没人占，可以提。");
  }

  let forkSha;
  try {
    forkSha = (await api("GET", "/repos/" + me.login + "/register/git/ref/heads/main")).object.sha;
    console.log("已有 fork，复用。");
  } catch {
    console.log("正在 fork " + UPSTREAM + " …");
    await api("POST", "/repos/" + UPSTREAM + "/forks", {});
    for (let i = 0; i < 20 && !forkSha; i++) {
      await sleep(3000);
      try { forkSha = (await api("GET", "/repos/" + me.login + "/register/git/ref/heads/main")).object.sha; } catch {}
    }
    if (!forkSha) throw new Error("fork 还没准备好，等一分钟再跑一次");
  }

  try {
    await api("POST", "/repos/" + me.login + "/register/git/refs", { ref: "refs/heads/" + BRANCH, sha: forkSha });
  } catch (e) {
    if (!/Reference already exists/i.test(e.message)) throw e;
  }

  let existingSha = null;
  try {
    existingSha = (await api("GET", "/repos/" + me.login + "/register/contents/domains/" + SUBDOMAIN + ".json?ref=" + BRANCH)).sha;
  } catch {}

  await api("PUT", "/repos/" + me.login + "/register/contents/domains/" + SUBDOMAIN + ".json", {
    message: "Add " + SUBDOMAIN + ".is-a.dev",
    content: Buffer.from(fileBody, "utf8").toString("base64"),
    branch: BRANCH,
    ...(existingSha ? { sha: existingSha } : {})
  });

  const url = "https://github.com/" + UPSTREAM + "/compare/main..." + me.login + ":" + BRANCH + "?expand=1";
  console.log("\n已经提交到你的 fork 分支 " + BRANCH + "。");
  console.log("打开下面链接，点 Create pull request 就提交了：");
  console.log(url);
};

main().catch((e) => { console.error("失败：" + e.message); process.exit(1); });
