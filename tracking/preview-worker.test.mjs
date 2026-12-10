import assert from "node:assert/strict";
import test from "node:test";
import { enableDebugMode, prepareHtml, rewriteAbsoluteUrl, scriptForDebug } from "./preview-worker.mjs";

const PREVIEW = "https://boylove-start-reading-preview.boylove-cc.workers.dev";

test("preview rewrites the site host and leaves the image host alone", () => {
  assert.equal(
    rewriteAbsoluteUrl("https://boylove.cc/home/book/index/id/22957?x=1", PREVIEW),
    `${PREVIEW}/home/book/index/id/22957?x=1`,
  );
  assert.equal(
    rewriteAbsoluteUrl("https://img.boylove.cc/bookimages/a.webp", PREVIEW),
    "https://img.boylove.cc/bookimages/a.webp",
  );
});

const PAGE = `<html><body>
    <a href="https://boylove.cc/home/book/capter/id/1441572">read</a>
    <img src="https://img.boylove.cc/bookimages/a.webp">
    <script>gtag('config', 'UA-159226588-4');</script>
  </body></html>`;

test("preview leaves debug_mode off unless asked, and still injects the chapter script once", () => {
  const chapter = prepareHtml(PAGE, PREVIEW, "/home/book/capter/id/1441572", "console.log('start')");
  assert.equal((chapter.match(/gtag\('config'/g) || []).length, 1);
  assert.equal(chapter.includes("debug_mode"), false);
  assert.equal(chapter.includes("_dbg"), false);
  assert.equal((chapter.match(/data-boylove-start-reading/g) || []).length, 1);
  assert.equal(chapter.includes(`${PREVIEW}/home/book/capter/id/1441572`), true);
  assert.equal(chapter.includes("https://img.boylove.cc/bookimages/a.webp"), true);

  const home = prepareHtml(PAGE, PREVIEW, "/", "console.log('start')");
  assert.equal(home.includes("data-boylove-start-reading"), false);
  assert.equal(home.includes("debug_mode"), false);
});

test("preview_debug=1 rewrites the existing config and the one event", () => {
  const chapter = prepareHtml(PAGE, PREVIEW, "/home/book/capter/id/1441572", "console.log('start')", true);
  assert.equal((chapter.match(/gtag\('config'/g) || []).length, 1);
  assert.equal(chapter.includes("gtag('config', 'UA-159226588-4', { debug_mode: true })"), true);
  assert.equal((chapter.match(/data-boylove-debug-transport/g) || []).length, 1);
  assert.equal(chapter.includes("_dbg=1"), true);
  assert.equal(enableDebugMode("gtag('config', 'UA-159226588-4');").includes("debug_mode: true"), true);
  const plain = `        win.gtag("event", "start_reading", {\n          book_id: ctx.book_id,\n          chapter_id: ctx.chapter_id,\n        });`;
  assert.equal(scriptForDebug(plain, false).includes("debug_mode"), false);
  assert.equal(scriptForDebug(plain, true).includes("debug_mode: true"), true);
});
