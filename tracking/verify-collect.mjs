/**
 * Loads the real boylove gtag (no extra config) and records /g/collect hits.
 * This sends real events to G-GNEQHC4ZS7. gtag batches several events in one POST;
 * each `en=` line is a separate event.
 * Chapter pages get tracking/start-reading.js injected at document start, which
 * waits until the reader DOM is parsed. Comic image requests are disabled.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const snippet = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "start-reading.js"), "utf8");
const CHROME = "/usr/local/bin/google-chrome";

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

function launchChrome(port, profile) {
  const child = spawn(CHROME, [
    "--headless=new",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--blink-settings=imagesEnabled=false",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: "ignore" });
  return child;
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

function paramsOf(query) {
  return Object.fromEntries(new URLSearchParams(query));
}

function parseHits(url, postData) {
  const base = paramsOf(url.includes("?") ? url.slice(url.indexOf("?") + 1) : "");
  const lines = String(postData || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return [base];
  return lines.map((line) => ({ ...base, ...paramsOf(line) }));
}

function isCollect(url) {
  return /google-analytics\.com\/g\/collect|analytics\.google\.com\/g\/collect|\/g\/collect/.test(url);
}

async function runCase(name, steps) {
  const port = 9400 + Math.floor(Math.random() * 200);
  const profile = `/tmp/chrome-start-reading-${name}-${port}`;
  const chrome = launchChrome(port, profile);
  const hits = [];
  let pageSocket;
  try {
    const version = await waitForJson(`http://127.0.0.1:${port}/json/version`, 15000);
    const browser = connect(version.webSocketDebuggerUrl);
    await browser.ready;
    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    pageSocket = browser;
    browser.on((message) => {
      if (message.method !== "Network.requestWillBeSent") return;
      const request = message.params && message.params.request;
      if (!request || !isCollect(request.url)) return;
      hits.push(...parseHits(request.url, request.postData));
    });
    await browser.send("Network.enable", {}, sessionId);
    await browser.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId);
    await browser.send("Page.enable", {}, sessionId);
    for (const step of steps) {
      console.log(name, "goto", step.url);
      if (step.inject) {
        await browser.send("Page.addScriptToEvaluateOnNewDocument", { source: snippet }, sessionId);
      }
      await browser.send("Page.navigate", { url: step.url }, sessionId);
      await waitFor(step.wait, hits, 25000);
      if (step.after) await step.after(browser, sessionId, hits);
    }
    return hits;
  } finally {
    if (pageSocket) pageSocket.close();
    chrome.kill("SIGKILL");
  }
}

function waitFor(predicate, hits, timeoutMs) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (predicate(hits)) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        const preview = hits.slice(0, 6).map((hit) => `${hit.tid || "?"} ${hit.en || "?"} ${(hit.dl || "").slice(0, 120)}`);
        reject(new Error(`timed out waiting; hits=${hits.length}; ${preview.join(" || ")}`));
      }
    }, 200);
  });
}

function summarize(hit) {
  const params = {};
  for (const [key, value] of Object.entries(hit)) {
    if (key.startsWith("ep.") || key.startsWith("epn.") || ["en", "tid", "sid", "cid", "cc", "cs", "cm", "cn", "dl"].includes(key)) {
      params[key] = value;
    }
  }
  return params;
}

const landing = (content) =>
  `https://fuloveboy2.com/?utm_source=adu&utm_medium=banner&utm_campaign=xiangxiang_web_cn&utm_content=${content}&visitor_id=verify-${content}`;

const chapter = "https://boylove.cc/home/book/capter/id/1441572";
const nextChapter = "https://boylove.cc/home/book/capter/id/1441573";

function reads(hits) {
  return hits.filter((hit) => hit.en === "start_reading" && hit.tid === "G-GNEQHC4ZS7");
}

const bn01 = await runCase("bn01", [
  {
    url: landing("bn01"),
    wait: (hits) => hits.some((hit) => hit.tid === "G-GNEQHC4ZS7" && decodeURIComponent(hit.dl || "").includes("utm_content=bn01")),
  },
  {
    inject: true,
    url: chapter,
    wait: (hits) => reads(hits).length >= 1,
    after: async (browser, sessionId, hits) => {
      const before = reads(hits).length;
      await browser.send("Runtime.evaluate", {
        expression: "window.scrollTo(0, document.body.scrollHeight); window.BoyloveStartReading && window.BoyloveStartReading.install(window);",
      }, sessionId);
      await sleep(1500);
      if (reads(hits).length !== before) {
        throw new Error(`scroll/reinstall duplicated start_reading (${reads(hits).length} vs ${before})`);
      }
    },
  },
  {
    url: nextChapter,
    wait: (hits) => reads(hits).some((hit) => hit["ep.chapter_id"] === "1441573"),
  },
]);

const bn02 = await runCase("bn02", [
  {
    url: landing("bn02"),
    wait: (hits) => hits.some((hit) => hit.tid === "G-GNEQHC4ZS7" && decodeURIComponent(hit.dl || "").includes("utm_content=bn02")),
  },
  {
    inject: true,
    url: chapter,
    wait: (hits) => reads(hits).length >= 1,
  },
]);

function report(label, hits) {
  const landingHit = hits.find((hit) => hit.tid === "G-GNEQHC4ZS7" && /utm_content=/.test(decodeURIComponent(hit.dl || "")));
  const events = reads(hits);
  console.log(`\n== ${label} ==`);
  console.log("landing", JSON.stringify(summarize(landingHit || {})));
  console.log("start_reading count", events.length);
  for (const event of events) console.log("event", JSON.stringify(summarize(event)));
  const sameSession = events.every((event) => event.sid && event.sid === landingHit.sid && event.cid === landingHit.cid);
  const noVisitorParam = events.every((event) => !("ep.visitor_id" in event) && !("visitor_id" in event));
  console.log(JSON.stringify({
    measurementId: events[0] && events[0].tid,
    sameSession,
    landingSid: landingHit && landingHit.sid,
    eventSids: events.map((event) => event.sid),
    noVisitorParam,
    chapters: events.map((event) => event["ep.chapter_id"]),
    books: events.map((event) => event["ep.book_id"]),
  }));
  if (!sameSession || !noVisitorParam || events.length < 1) {
    throw new Error(`${label} did not meet session/param checks`);
  }
}

report("bn01", bn01);
report("bn02", bn02);
console.log("\nOK");
