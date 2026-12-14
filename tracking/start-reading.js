/**
 * Fire GA4 event start_reading once the boylove chapter page has real content.
 *
 * Uses the gtag() already installed for page views (UA-159226588-4, forwarded
 * to G-GNEQHC4ZS7). Does not load gtag, GTM, or a second config.
 *
 * A successful open is a /home/book/capter/id/{chapter} document that includes
 * the book id and either a real chapter image (/bookimages/, not the load.png
 * placeholder) or chapter text. VIP/paywall responses redirect to / before this
 * page exists; 404 and empty shells have no chapter content, so they do not fire.
 * One event per book+chapter for the life of the document (re-render, scroll,
 * lazy-load, script re-entry, bfcache, history back to the same open).
 * A later full page load is a new document and counts as a new open.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.BoyloveStartReading = api;
    if (typeof root.document !== "undefined") {
      api.install(root);
    }
  }
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this, function () {
  var TEXT_MIN = 200;
  var CHAPTER_PATH = /\/home\/book\/capter\/id\/(\d+)(?:\.html)?\/?$/;
  var PAYWALL = /请先登录|請先登入|請先登錄|购买本章|購買本章|書幣不足|书币不足|VIP章节|VIP章節|开通会员|開通會員|无权阅读|無權閱讀/;

  function chapterIdFromPath(pathname) {
    var match = CHAPTER_PATH.exec(String(pathname || "").split("?")[0].split("#")[0]);
    return match ? match[1] : "";
  }

  function isChapterAsset(url) {
    if (!url) return false;
    var value = String(url).replace(/&amp;/g, "&");
    if (/load\.png/i.test(value)) return false;
    return /\/bookimages\//i.test(value);
  }

  function attr(tag, name) {
    var match = new RegExp("\\s" + name + "\\s*=\\s*([\"'])([\\s\\S]*?)\\1", "i").exec(tag);
    return match ? match[2] : "";
  }

  function sectionInner(html) {
    var match = /<section\b[^>]*class\s*=\s*["'][^"']*\breader-cartoon-chapter\b[^"']*["'][^>]*>([\s\S]*?)<\/section>/i.exec(html);
    return match ? match[1] : "";
  }

  function hasChapterImage(sectionHtml) {
    var re = /<img\b[^>]*>/gi;
    var tag;
    while ((tag = re.exec(sectionHtml))) {
      if (isChapterAsset(attr(tag[0], "data-original")) || isChapterAsset(attr(tag[0], "src"))) {
        return true;
      }
    }
    return false;
  }

  function readerText(sectionHtml) {
    return sectionHtml
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<img\b[^>]*>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function contentReady(html) {
    var section = sectionInner(html);
    if (!section) return false;
    if (hasChapterImage(section)) return true;
    var text = readerText(section);
    if (text.length < TEXT_MIN) return false;
    if (PAYWALL.test(text)) return false;
    return true;
  }

  function evaluate(html, pathname) {
    var source = String(html || "");
    var chapterId = chapterIdFromPath(pathname);
    if (!chapterId) return null;
    var bookMatch = /\b(?:const|var|let)\s+manhua_id\s*=\s*["'](\d+)["']/.exec(source);
    if (!bookMatch) return null;
    var inlineIds = [];
    var inlineRe = /\bcapter_id\s*:\s*["'](\d+)["']/g;
    var inline;
    while ((inline = inlineRe.exec(source))) inlineIds.push(inline[1]);
    if (inlineIds.length && inlineIds.indexOf(chapterId) === -1) return null;
    if (!contentReady(source)) return null;
    return { book_id: bookMatch[1], chapter_id: chapterId };
  }

  function install(win) {
    if (!win || !win.document) return;
    var first = !win.__boyloveStartReadingInstalled;
    win.__boyloveStartReadingInstalled = true;
    if (!win.__boyloveStartReadingFired) win.__boyloveStartReadingFired = Object.create(null);

    function attempt() {
      try {
        if (typeof win.gtag !== "function") return false;
        var rootEl = win.document.documentElement;
        var html = rootEl && rootEl.outerHTML ? rootEl.outerHTML : "";
        var path = win.location && win.location.pathname ? win.location.pathname : "";
        var ctx = evaluate(html, path);
        if (!ctx) return false;
        var key = ctx.book_id + ":" + ctx.chapter_id;
        if (win.__boyloveStartReadingFired[key]) return false;
        win.__boyloveStartReadingFired[key] = true;
        win.gtag("event", "start_reading", {
          book_id: ctx.book_id,
          chapter_id: ctx.chapter_id,
        });
        return true;
      } catch (err) {
        return false;
      }
    }

    if (first) {
      if (win.document.readyState === "loading") {
        win.document.addEventListener("DOMContentLoaded", attempt);
      }
      win.addEventListener("pageshow", attempt);
      win.addEventListener("popstate", attempt);
      wrapHistory(win, "pushState", attempt);
      wrapHistory(win, "replaceState", attempt);
    }
    if (!win.document.readyState || win.document.readyState !== "loading") {
      attempt();
    }
    return attempt;
  }

  function wrapHistory(win, name, attempt) {
    var history = win.history;
    if (!history || typeof history[name] !== "function" || history[name].__boyloveWrapped) return;
    var original = history[name];
    function wrapped() {
      var result = original.apply(history, arguments);
      attempt();
      return result;
    }
    wrapped.__boyloveWrapped = true;
    history[name] = wrapped;
  }

  return {
    TEXT_MIN: TEXT_MIN,
    chapterIdFromPath: chapterIdFromPath,
    evaluate: evaluate,
    install: install,
  };
});
