/**
 * Walk homepage → book detail → chapter on the preview Worker for bn01 and bn02.
 * Records every GA4 collect hit. Sends real debug hits to G-GNEQHC4ZS7.
 */
import { spawn } from "node:child_process";

const CHROME = "/usr/local/bin/google-chrome";
const PREVIEW = "https://boylove-start-reading-preview.boylove-cc.workers.dev";
const DETAIL = `${PREVIEW}/home/book/index/id/22957`;
const CHAPTER = `${PREVIEW}/home/book/capter/id/1441572`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForJson(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
    } catch {
      // Chrome is still booting.
    }
    await sleep(150);
  }
  throw new Error("Chrome DevTools did not start");
}

function paramsOf(query) {
  return Object.fromEntries(new URLSearchParams(query));
}

function parseHits(url, postData) {
  const base = paramsOf(url.includes("?") ? url.slice(url.indexOf("?") + 1) : "");
  const lines = String(postData || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return [base];
  return lines.map((line) => ({ ...base, ...paramsOf(line) }));
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = [];
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result || {});
    } else if (message.method) {
      for (const listener of listeners) listener(message);
    }
  });
  return {
    ready,
    on(listener) {
      listeners.push(listener);
    },
    send(method, params = {}, sessionId) {
      const msgId = ++id;
      return new Promise((resolve, reject) => {
        pending.set(msgId, { resolve, reject });
        ws.send(JSON.stringify({ id: msgId, method, params, sessionId }));
      });
    },
    close() {
      ws.close();
    },
  };
}

function isCollect(url) {
  return /\/g\/collect|\/collect/.test(url);
}

async function runCase(content) {
  const port = 9600 + Math.floor(Math.random() * 300);
  const profile = `/tmp/chrome-preview-${content}-${port}`;
  const chrome = spawn(CHROME, [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--window-size=1280,900",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: "ignore", env: { ...process.env, DISPLAY: process.env.DISPLAY || ":1" } });
  const hits = [];
  let browser;
  try {
    const version = await waitForJson(`http://127.0.0.1:${port}/json/version`, 15000);
    browser = connect(version.webSocketDebuggerUrl);
    await browser.ready;
    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    const requests = new Map();
    const clarity = [];
    browser.on((message) => {
      const params = message.params || {};
      if (message.method === "Network.requestWillBeSent") {
        const request = params.request;
        if (!request) return;
        const id = params.requestId;
        const host = (() => { try { return new URL(request.url).hostname; } catch { return ""; } })();
        const ga4 = /(^|\.)analytics\.google\.com$|(^|\.)google-analytics\.com$/.test(host) && new URL(request.url).pathname === "/g/collect";
        if (ga4) {
          requests.set(id, { method: request.method, status: null, error: "", postData: request.postData || "" });
          for (const hit of parseHits(request.url, request.postData)) {
            hit._raw = `${request.url}\n${request.postData || ""}`;
            hit._id = id;
            hit._method = request.method;
            hits.push(hit);
          }
        } else if (host.endsWith("clarity.ms") && request.url.includes("/collect")) {
          clarity.push(request.url.includes("_dbg="));
        }
        return;
      }
      if (message.method === "Network.responseReceived" && requests.has(params.requestId)) {
        requests.get(params.requestId).status = params.response && params.response.status;
      }
      if (message.method === "Network.loadingFailed" && requests.has(params.requestId)) {
        const row = requests.get(params.requestId);
        row.status = 0;
        row.error = params.errorText || "failed";
      }
    });
    browser._requests = requests;
    browser._clarity = clarity;
    await browser.send("Network.enable", {}, sessionId);
    await browser.send("Page.enable", {}, sessionId);
    const withDebug = (url) => {
      const next = new URL(url);
      next.searchParams.set("preview_debug", "1");
      return next.toString();
    };
    const landing = withDebug(`${PREVIEW}/?utm_source=adu&utm_medium=banner&utm_campaign=xiangxiang_web_cn&utm_content=${content}&visitor_id=verify-${content}-dbgfix`);
    const steps = [
      ["home", landing],
      ["detail", withDebug(DETAIL)],
      ["chapter", withDebug(CHAPTER)],
    ];
    for (const [name, url] of steps) {
      const before = hits.length;
      console.log(content, name, url);
      await browser.send("Page.navigate", { url }, sessionId);
      const start = Date.now();
      while (Date.now() - start < 30000) {
        const fresh = hits.slice(before).filter((hit) => hit.tid === "G-GNEQHC4ZS7" && hit.en === "page_view" && decodeURIComponent(hit.dl || "").includes(new URL(url).pathname === "/" ? "utm_content=" : new URL(url).pathname));
        if (fresh.length) break;
        await sleep(250);
      }
      await sleep(2500);
    }
    const start = Date.now();
    while (Date.now() - start < 10000 && !hits.some((hit) => hit.en === "start_reading" && hit.tid === "G-GNEQHC4ZS7")) {
      await sleep(200);
    }
    const readsBefore = hits.filter((hit) => hit.en === "start_reading" && hit.tid === "G-GNEQHC4ZS7").length;
    const dialog = await browser.send("Runtime.evaluate", {
      expression: `(() => {
        const box = document.getElementById("dialog");
        const style = box ? getComputedStyle(box) : null;
        const text = box ? (box.innerText || "").replace(/\\s+/g, " ").trim() : "";
        return JSON.stringify({
          dialogVisible: !!(box && style && style.display !== "none" && style.visibility !== "hidden" && text.length > 0),
          dialogText: text.slice(0, 60),
          chapterImages: document.querySelectorAll(".reader-cartoon-image img").length,
          clicked: false
        });
      })()`,
      returnByValue: true,
    }, sessionId);
    console.log(content, "dialog", dialog.result && dialog.result.value);
    await browser.send("Runtime.evaluate", {
      expression: "window.scrollTo(0, document.body.scrollHeight); window.BoyloveStartReading && window.BoyloveStartReading.install(window);",
    }, sessionId);
    await sleep(2000);
    for (const hit of hits) {
      const row = requests.get(hit._id);
      if (row) {
        hit._status = row.status;
        hit._error = row.error;
        hit._method = row.method;
      }
    }
    return {
      hits,
      clarityDbg: clarity.filter(Boolean).length,
      clarityTotal: clarity.length,
      readsBefore,
      readsAfter: hits.filter((hit) => hit.en === "start_reading" && hit.tid === "G-GNEQHC4ZS7").length,
    };
  } finally {
    if (browser) browser.close();
    chrome.kill("SIGKILL");
  }
}

function summarize(hit) {
  const keep = ["en", "tid", "sid", "cid", "dl", "_dbg", "ep.book_id", "ep.chapter_id", "ep.debug_mode", "_status", "_method", "_error"];
  const out = {};
  for (const key of keep) if (hit[key] !== undefined) out[key] = hit[key];
  for (const [key, value] of Object.entries(hit)) {
    if (/debug/i.test(key) && out[key] === undefined) out[key] = value;
  }
  return out;
}

function report(content, result) {
  const ga4 = result.hits.filter((hit) => hit.tid === "G-GNEQHC4ZS7");
  console.log(`\n== ${content} ga4 hits ${ga4.length} ==`);
  for (const hit of ga4) {
    console.log(JSON.stringify(summarize(hit)));
    console.log("RAW", hit._raw);
  }
  const views = ga4.filter((hit) => hit.en === "page_view");
  const reads = ga4.filter((hit) => hit.en === "start_reading");
  const byPage = {};
  for (const hit of views) {
    const dl = decodeURIComponent(hit.dl || "");
    const path = new URL(dl).pathname + new URL(dl).search;
    byPage[path] = (byPage[path] || 0) + 1;
  }
  console.log(JSON.stringify({
    content,
    pageViews: byPage,
    startReading: reads.map((hit) => ({ book_id: hit["ep.book_id"], chapter_id: hit["ep.chapter_id"], debug: hit["ep.debug_mode"] || hit["epn.debug_mode"] || null, sid: hit.sid })),
    scrollDuplicated: result.readsAfter !== 1 || result.readsBefore !== 1,
    sameSid: new Set(ga4.filter((hit) => hit.sid).map((hit) => hit.sid)).size === 1,
  }));
}

function stamp(date) {
  const taipei = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
  return { utc: date.toISOString(), taipei: `${taipei} Asia/Taipei` };
}

for (const content of ["bn01", "bn02"]) {
  const started = new Date();
  const result = await runCase(content);
  const finished = new Date();
  console.log(`TIME ${content}`, JSON.stringify({ started: stamp(started), finished: stamp(finished) }));
  report(content, result);
  const tracked = result.hits.filter((hit) => hit.tid === "G-GNEQHC4ZS7" && (hit.en === "page_view" || hit.en === "start_reading"));
  const bad = tracked.filter((hit) => !/[?&]_dbg=1/.test(hit._raw || "") || (hit._status !== 200 && hit._status !== 204));
  const views = tracked.filter((hit) => hit.en === "page_view").length;
  const reads = tracked.filter((hit) => hit.en === "start_reading").length;
  console.log(content, "clarity", result.clarityTotal, "clarityDbg", result.clarityDbg, "views", views, "reads", reads);
  if (bad.length || views !== 3 || reads !== 1 || result.clarityDbg) {
    console.error(`bad collects ${bad.length}`);
    process.exitCode = 1;
  }
}
console.log("\nOK");
