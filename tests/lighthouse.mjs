// Lighthouse mot den lokala testservern, med gränser som får testet att fallera.
//   node lighthouse.mjs [url]
// Prestandapoängen varierar mellan datorer och visas därför bara; layoutskift, blockerad tid,
// tillgänglighet, god praxis och SEO har hårda gränser.
import lighthouse from "lighthouse";
import * as chromeLauncher from "chrome-launcher";
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import fs from "node:fs";

const url = process.argv[2] || "http://localhost:8791/";
let server;
if (!process.argv[2]) {
  server = spawn(process.execPath, [new URL("./serve.mjs", import.meta.url).pathname, "8791"], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
}
const LIMITS = { accessibility: 1, "best-practices": 0.9, seo: 1, cls: 0.1, tbt: 600 };
const fails = [], rows = [];
const chrome = await chromeLauncher.launch({ chromePath: process.env.CHROME_PATH || chromium.executablePath(), chromeFlags: ["--headless=new", "--no-sandbox"] });
try {
  for (const preset of ["mobile", "desktop"]) {
    const cfg = preset === "desktop" ? (await import("lighthouse/core/config/desktop-config.js")).default : undefined;
    const { lhr } = await lighthouse(url, { port: chrome.port, output: "json", logLevel: "error",
      blockedUrlPatterns: ["*wikimedia.org*", "*open-meteo.com*"] }, cfg);
    const s = Object.fromEntries(Object.entries(lhr.categories).map(([k, v]) => [k, v.score]));
    const cls = lhr.audits["cumulative-layout-shift"].numericValue, tbt = lhr.audits["total-blocking-time"].numericValue;
    rows.push(`| ${preset} | ${Math.round(s.performance * 100)} | ${Math.round(s.accessibility * 100)} | ${Math.round(s["best-practices"] * 100)} | ${Math.round(s.seo * 100)} | ${cls.toFixed(3)} | ${Math.round(tbt)} ms | ${lhr.audits["largest-contentful-paint"].displayValue} |`);
    for (const k of ["accessibility", "best-practices", "seo"]) if (s[k] < LIMITS[k]) fails.push(`${preset}: ${k} ${s[k]} < ${LIMITS[k]}`);
    if (cls > LIMITS.cls) fails.push(`${preset}: layoutskift ${cls.toFixed(3)} > ${LIMITS.cls}`);
    if (tbt > LIMITS.tbt) fails.push(`${preset}: blockerad tid ${Math.round(tbt)} ms > ${LIMITS.tbt} ms`);
  }
} finally { await chrome.kill(); server?.kill(); }
const md = ["### Lighthouse", "", "| Profil | Prestanda | Tillgänglighet | God praxis | SEO | Layoutskift | Blockerad tid | Största innehåll |",
  "|---|---|---|---|---|---|---|---|", ...rows, "", fails.length ? "**Över gränsen:**\n- " + fails.join("\n- ") : "Alla gränser hålls."].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
process.exit(fails.length ? 1 : 0);
