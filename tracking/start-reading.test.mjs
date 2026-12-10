import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { handleChapterRequest, injectIntoHtml, isChapterPath } from "./chapter-analytics.mjs";

const require = createRequire(import.meta.url);
const analytics = require("./start-reading.js");
const dir = dirname(fileURLToPath(import.meta.url));
const snippet = readFileSync(join(dir, "start-reading.js"), "utf8");

const CHAPTER = "/home/book/capter/id/1441572";

function comicHtml(options = {}) {
  const bookId = options.bookId || "22957";
  const chapterId = options.chapterId || "1441572";
  const image = options.image === undefined
    ? `<div class="reader-cartoon-image loaded" data-page="1">
        <img id="webp1" src="https://img.boylove.cc/static/images/load.png" data-original="https://img.boylove.cc/bookimages/20240318/${chapterId}-abc.webp" class="lazy" alt="page">
      </div>`
    : options.image;
  const inline = options.omitInline ? "" : `capter_id: '${chapterId}'`;
  return `<!doctype html><html><head></head><body>
    <script>
      const manhua_id = '${bookId}';
      var params = { ${inline} };
    </script>
    <section class="reader-cartoon-chapter ">
      <div class="d_sbfeib"><div class="pop_words">ad</div></div>
      ${image}
    </section>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', 'UA-159226588-4');
    </script>
  </body></html>`;
}

function novelHtml() {
  const body = "正文".repeat(120);
  return `<!doctype html><html><body>
    <script>const manhua_id = '35622'; capter_id: '2820862';</script>
    <section class="reader-cartoon-chapter"><div style="padding:1px">${body}</div></section>
  </body></html>`;
}

function fakeWindow(html, pathname) {
  const gtagCalls = [];
  const listeners = {};
  const win = {
    document: {
      readyState: "complete",
      documentElement: { outerHTML: html },
      addEventListener(name, fn) {
        (listeners[name] = listeners[name] || []).push(fn);
      },
    },
    location: { pathname },
    history: {
      pushState() {},
      replaceState() {},
    },
    gtag() {
      gtagCalls.push(Array.from(arguments));
    },
    addEventListener(name, fn) {
      (listeners[name] = listeners[name] || []).push(fn);
    },
    _listeners: listeners,
    _gtagCalls: gtagCalls,
  };
  return win;
}

test("comic chapter with a real page image is one successful open", () => {
  const ctx = analytics.evaluate(comicHtml(), CHAPTER);
  assert.deepEqual(ctx, { book_id: "22957", chapter_id: "1441572" });
});

test("novel text chapter counts as loaded", () => {
  const ctx = analytics.evaluate(novelHtml(), "/home/book/capter/id/2820862");
  assert.deepEqual(ctx, { book_id: "35622", chapter_id: "2820862" });
});

test("does not fire for the book page, 404, empty shell, paywall copy, or id mismatch", () => {
  const comic = comicHtml();
  assert.equal(analytics.evaluate(comic, "/home/book/index/id/22957"), null);
  assert.equal(analytics.evaluate("<html><title>404</title><body>404，您请求的文件不存在!</body></html>", CHAPTER), null);
  assert.equal(analytics.evaluate(comicHtml({ image: "<p>暂无内容</p>" }), CHAPTER), null);
  const paywall = "请先登录后购买本章才能阅读。".repeat(20);
  assert.equal(analytics.evaluate(comicHtml({ image: `<p>${paywall}</p>` }), CHAPTER), null);
  assert.equal(analytics.evaluate(comicHtml({ chapterId: "999" }), CHAPTER), null);
  assert.equal(analytics.evaluate(comicHtml().replace("manhua_id", "other_id"), CHAPTER), null);
});

test("counts a chapter image after the webp polyfill swaps src and data-original", () => {
  const image = `<img id="webp1" data-original="https://img.boylove.cc/static/images/load.png" src="https://img.boylove.cc/bookimages/20240318/1441572-abc.webp" class="lazy">`;
  assert.deepEqual(analytics.evaluate(comicHtml({ image }), CHAPTER), {
    book_id: "22957",
    chapter_id: "1441572",
  });
});

test("ignores the load.png placeholder and cover images outside the reader", () => {
  const html = comicHtml({ image: `<img data-original="https://img.boylove.cc/static/images/load.png" src="https://img.boylove.cc/static/images/load.png">` })
    + `<img data-original="https://img.boylove.cc/bookimages/cover.webp">`;
  assert.equal(analytics.evaluate(html, CHAPTER), null);
});

test("install fires start_reading once per open and nowhere else", () => {
  const win = fakeWindow(comicHtml(), CHAPTER + "?utm_content=bn01&visitor_id=sub-1");
  analytics.install(win);
  analytics.install(win);
  win.document.documentElement.outerHTML = win.document.documentElement.outerHTML.replace("load.png", "load.png?lazy=1");
  for (const fn of win._listeners.pageshow || []) fn({ persisted: true });
  for (const fn of win._listeners.popstate || []) fn();
  win.history.pushState({}, "", CHAPTER);
  assert.equal(win._gtagCalls.length, 1);
  assert.deepEqual(win._gtagCalls[0], ["event", "start_reading", { book_id: "22957", chapter_id: "1441572" }]);
  assert.equal(JSON.stringify(win._gtagCalls).includes("visitor_id"), false);
  assert.equal(JSON.stringify(win._gtagCalls).includes("config"), false);
});

test("a different chapter in the same document fires again; a new document fires again", () => {
  const win = fakeWindow(comicHtml(), CHAPTER);
  analytics.install(win);
  win.location.pathname = "/home/book/capter/id/1441573";
  win.document.documentElement.outerHTML = comicHtml({ chapterId: "1441573" });
  win.history.pushState({}, "", win.location.pathname);
  assert.equal(win._gtagCalls.length, 2);
  assert.equal(win._gtagCalls[1][2].chapter_id, "1441573");

  const again = fakeWindow(comicHtml(), CHAPTER);
  analytics.install(again);
  assert.equal(again._gtagCalls.length, 1);
});

test("does not call gtag when the reader never loaded or gtag is absent", () => {
  const blocked = fakeWindow("<html><body>home</body></html>", "/");
  analytics.install(blocked);
  assert.equal(blocked._gtagCalls.length, 0);

  const win = fakeWindow(comicHtml(), CHAPTER);
  win.gtag = undefined;
  analytics.install(win);
  assert.equal(win.__boyloveStartReadingFired["22957:1441572"], undefined);
});

test("snippet does not install a second tag or mention visitor_id", () => {
  assert.equal(snippet.includes("gtag('config'"), false);
  assert.equal(snippet.includes('gtag("config"'), false);
  assert.equal(snippet.includes("GTM-"), false);
  assert.equal(snippet.includes("googletagmanager.com"), false);
  assert.equal(snippet.includes("visitor_id"), false);
});

test("chapter routes are the only ones rewritten, and only a successful html document", async () => {
  assert.equal(isChapterPath("/home/book/capter/id/1441572"), true);
  assert.equal(isChapterPath("/home/book/capter/id/1441572/"), true);
  assert.equal(isChapterPath("/home/book/index/id/22957"), false);
  assert.equal(isChapterPath("/"), false);

  const calls = [];
  function fetchImpl(request) {
    calls.push(request.url);
    const url = new URL(request.url);
    if (url.pathname === "/home/book/capter/id/1") {
      return Promise.resolve(new Response(null, { status: 302, headers: { location: "/" } }));
    }
    if (url.searchParams.get("asset") === "1") {
      return Promise.resolve(new Response("console.log(1)", {
        status: 200,
        headers: { "content-type": "application/javascript", "content-encoding": "gzip", "content-length": "9" },
      }));
    }
    return Promise.resolve(new Response(comicHtml(), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-encoding": "gzip",
        "content-length": "10",
        "cache-control": "private, no-store",
        "set-cookie": "lang=CN",
      },
    }));
  }

  const home = await handleChapterRequest(new Request("https://boylove.cc/?utm_content=bn01"), fetchImpl, snippet);
  assert.equal(await home.text(), comicHtml());

  const redirect = await handleChapterRequest(new Request("https://boylove.cc/home/book/capter/id/1"), fetchImpl, snippet);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get("location"), "/");

  const script = await handleChapterRequest(new Request("https://boylove.cc/home/book/capter/id/1441572?asset=1"), fetchImpl, snippet);
  assert.equal(script.headers.get("content-encoding"), "gzip");

  const chapter = await handleChapterRequest(
    new Request("https://boylove.cc/home/book/capter/id/1441572?utm_content=bn02&visitor_id=sub"),
    fetchImpl,
    snippet,
  );
  const body = await chapter.text();
  assert.equal(chapter.headers.get("content-encoding"), null);
  assert.equal(chapter.headers.get("content-length"), null);
  assert.equal(chapter.headers.get("cache-control"), "private, no-store");
  assert.equal(chapter.headers.get("set-cookie"), "lang=CN");
  assert.equal((body.match(/data-boylove-start-reading/g) || []).length, 1);
  assert.equal((body.match(/gtag\('config'/g) || []).length, 1);
  assert.equal(body.includes("GTM-"), false);
  assert.equal(body.includes("</body>"), true);
  assert.equal(injectIntoHtml(body, snippet), body);

  const head = await handleChapterRequest(new Request("https://boylove.cc/home/book/capter/id/1441572", { method: "HEAD" }), fetchImpl, snippet);
  assert.equal(head.status, 200);
  assert.equal(calls.length, 5);
});
