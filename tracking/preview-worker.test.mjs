import assert from "node:assert/strict";
import test from "node:test";
import { enableDebugMode, prepareHtml, rewriteAbsoluteUrl } from "./preview-worker.mjs";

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

test("preview adds debug_mode to the existing config and injects the chapter script once", () => {
  const html = `<html><body>
    <a href="https://boylove.cc/home/book/capter/id/1441572">read</a>
    <img src="https://img.boylove.cc/bookimages/a.webp">
    <script>gtag('config', 'UA-159226588-4');</script>
  </body></html>`;
  const chapter = prepareHtml(html, PREVIEW, "/home/book/capter/id/1441572", "console.log('start')");
  assert.equal((chapter.match(/gtag\('config'/g) || []).length, 1);
  assert.equal(chapter.includes("debug_mode: true"), true);
  assert.equal((chapter.match(/data-boylove-start-reading/g) || []).length, 1);
  assert.equal(chapter.includes(`${PREVIEW}/home/book/capter/id/1441572`), true);
  assert.equal(chapter.includes("https://img.boylove.cc/bookimages/a.webp"), true);

  const home = prepareHtml(html, PREVIEW, "/", "console.log('start')");
  assert.equal(home.includes("data-boylove-start-reading"), false);
  assert.equal(enableDebugMode("gtag('config', 'UA-159226588-4');").includes("debug_mode: true"), true);
});
