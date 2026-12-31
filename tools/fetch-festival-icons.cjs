"use strict";

// 下载并本地化节日/节气信息面板所用的网络图标。
// 来源：jdecked/twemoji（Twitter Twemoji 的社区分支）assets/72x72 PNG，图形部分按 CC-BY 4.0 授权。
// 本机只有 api.github.com 可达，因此走 GitHub Contents API 返回的 base64 内容，
// 落地为 web/assets/festival-icon-<key>.png，运行时完全离线可用。
//   node tools/fetch-festival-icons.cjs           下载缺失图标并写报告
//   node tools/fetch-festival-icons.cjs --verify  只校验本地图标完整性
const fs = require("node:fs");
const https = require("node:https");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const assets = path.join(root, "web", "assets");
const reportPath = path.join(root, "dist", "festival-icons.json");
const REPO = "jdecked/twemoji";
const REF = "main";
const SOURCE = "https://github.com/jdecked/twemoji/tree/main/assets/72x72";
const LICENSE = "CC-BY 4.0 (graphics), Copyright 2018 Twitter, Inc. and other contributors";

// 每个主题对应一枚语义贴切的表情图标；同一天的清明/冬至在节日与节气族里
// 复用同一枚图标，其余尽量不重复。
const ICONS = Object.freeze({
  spring: "1f9e7",            // 红包
  chuxi: "1f386",             // 烟火
  lantern: "1f3ee",           // 红灯笼
  longtaitou: "1f409",        // 龙
  shangsi: "1f338",           // 樱花
  qingming: "1f33f",          // 草本
  duanwu: "1f6f6",            // 龙舟（独木舟）
  qixi: "1f30c",              // 银河
  zhongyuan: "1f56f",         // 烛火
  midautumn: "1f96e",         // 月饼
  chongyang: "1f33c",         // 菊
  laba: "1f963",              // 粥
  xiaonian: "1f36c",          // 糖瓜
  dongzhi: "1f95f",           // 饺子
  newyear: "1f389",           // 礼花
  labour: "1f477",            // 建设者
  nationalday: "1f387",       // 烟花
  "term-lichun": "1f331",     // 幼苗
  "term-yushui": "2614",      // 雨伞
  "term-jingzhe": "1f41b",    // 蛰虫
  "term-chunfen": "1f337",    // 郁金香
  "term-qingming": "1f33f",   // 草本
  "term-guyu": "1f4a7",       // 水滴
  "term-lixia": "1f31e",      // 太阳
  "term-xiaoman": "1f33e",    // 稻穗
  "term-mangzhong": "1f9d1-200d-1f33e", // 农人
  "term-xiazhi": "2600",      // 烈日
  "term-xiaoshu": "1f525",    // 火
  "term-dashu": "1f975",      // 暑热
  "term-liqiu": "1f342",      // 落叶
  "term-chushu": "1f343",     // 风中叶
  "term-bailu": "1f4a6",      // 露珠
  "term-qiufen": "1f341",     // 枫叶
  "term-hanlu": "1f32b",      // 雾
  "term-shuangjiang": "2744", // 霜雪
  "term-lidong": "1f9e5",     // 冬衣
  "term-xiaoxue": "1f328",    // 雪云
  "term-daxue": "2603",       // 雪人
  "term-dongzhi": "1f95f",    // 饺子
  "term-xiaohan": "1f9ca",    // 冰
  "term-dahan": "26c4",       // 雪人
});

const fileName = (key) => "festival-icon-" + key + ".png";

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": "tangli-festival-icons", Accept: "application/vnd.github+json" } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(new Error("HTTP " + res.statusCode + " for " + url + ": " + body.slice(0, 160)));
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.on("error", reject);
    req.setTimeout(30000, () => req.destroy(new Error("timeout")));
  });
}

async function main() {
  const verify = process.argv.includes("--verify");
  const keys = Object.keys(ICONS);
  const report = [];
  let downloaded = 0;
  for (const key of keys) {
    const code = ICONS[key];
    const file = fileName(key);
    const dest = path.join(assets, file);
    const exists = fs.existsSync(dest) && fs.statSync(dest).size > 100;
    if (verify) {
      if (!exists) throw new Error("missing icon: " + file);
      report.push({ key, code, file, bytes: fs.statSync(dest).size });
      continue;
    }
    if (exists) {
      report.push({ key, code, file, bytes: fs.statSync(dest).size, cached: true });
      continue;
    }
    const url = "https://api.github.com/repos/" + REPO + "/contents/assets/72x72/" + code + ".png?ref=" + REF;
    const data = await getJson(url);
    if (data.encoding !== "base64" || !data.content) throw new Error("unexpected API payload for " + code);
    const buf = Buffer.from(String(data.content).replace(/\s/g, ""), "base64");
    if (buf.length < 100 || buf[0] !== 0x89 || buf[1] !== 0x50) throw new Error("not a PNG: " + code);
    fs.writeFileSync(dest, buf);
    downloaded++;
    report.push({ key, code, file, bytes: buf.length, sha: data.sha, cached: false });
    console.log("icon", key, code, buf.length);
  }
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify({ source: SOURCE, license: LICENSE, count: report.length,
    downloaded, icons: report }, null, 2));
  console.log(JSON.stringify({ ok: true, mode: verify ? "verify" : "fetch", count: report.length, downloaded }, null, 2));
}
main().catch((e) => { console.error("fetch-festival-icons failed:", e.message); process.exit(1); });
