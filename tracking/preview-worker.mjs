/**
 * Preview-only reverse proxy. Serves on a workers.dev hostname and fetches
 * https://boylove.cc. It must not be given a route on boylove.cc.
 *
 * Chapter HTML gets the start_reading snippet. debug_mode is off unless the
 * request has preview_debug=1, or a earlier response set boylove_preview_debug=1.
 * That flag rewrites the existing gtag config and the one event. It does not
 * add a second config.
 */
import { injectIntoHtml, isChapterPath } from "./chapter-analytics.mjs";
import { PREVIEW_SCRIPT } from "./preview-script.mjs";

const ORIGIN_HOSTS = new Set(["boylove.cc", "www.boylove.cc", "fuloveboy2.com", "www.fuloveboy2.com"]);

export function rewriteAbsoluteUrl(value, previewOrigin) {
  if (!value) return value;
  let url;
  try {
    url = new URL(value, previewOrigin);
  } catch {
    return value;
  }
  if (!ORIGIN_HOSTS.has(url.hostname)) return value;
  const next = new URL(previewOrigin);
  next.pathname = url.pathname;
  next.search = url.search;
  next.hash = url.hash;
  return next.toString();
}

export function rewriteHtmlHosts(html, previewOrigin) {
  return String(html || "")
    .replaceAll("https://www.boylove.cc", previewOrigin)
    .replaceAll("http://www.boylove.cc", previewOrigin)
    .replaceAll("https://boylove.cc", previewOrigin)
    .replaceAll("http://boylove.cc", previewOrigin)
    .replaceAll("https://www.fuloveboy2.com", previewOrigin)
    .replaceAll("https://fuloveboy2.com", previewOrigin)
    .replaceAll("//www.boylove.cc", previewOrigin.replace(/^https?:/, ""))
    .replaceAll("//boylove.cc", previewOrigin.replace(/^https?:/, ""));
}

export function isGa4Collect(url, base) {
  try {
    const parsed = new URL(String(url), base || "https://preview.example/");
    const host = parsed.hostname.toLowerCase();
    const gaHost = host === "analytics.google.com" || host.endsWith(".analytics.google.com")
      || host === "google-analytics.com" || host.endsWith(".google-analytics.com");
    return gaHost && parsed.pathname === "/g/collect";
  } catch {
    return false;
  }
}

export function tagGa4Collect(url, base) {
  const value = String(url || "");
  if (!isGa4Collect(value, base)) return value;
  if (/[?&]_dbg=/.test(value)) return value;
  return `${value}${value.includes("?") ? "&" : "?"}_dbg=1`;
}

const DEBUG_TRANSPORT = `<script data-boylove-debug-transport>(function(){
  function isGa4(url){
    try {
      var parsed = new URL(String(url), location.href);
      var host = parsed.hostname.toLowerCase();
      var ga = host === "analytics.google.com" || host.endsWith(".analytics.google.com") || host === "google-analytics.com" || host.endsWith(".google-analytics.com");
      return ga && parsed.pathname === "/g/collect";
    } catch (e) { return false; }
  }
  function tag(url){
    var value = String(url || "");
    if (!isGa4(value) || /[?&]_dbg=/.test(value)) return value;
    return value + (value.indexOf("?") >= 0 ? "&" : "?") + "_dbg=1";
  }
  var originalFetch = window.fetch;
  if (originalFetch) window.fetch = function(input, init){
    try {
      if (typeof input === "string" && isGa4(input)) return originalFetch.call(this, tag(input), init);
    } catch (e) {}
    return originalFetch.call(this, input, init);
  };
  if (navigator.sendBeacon) {
    var originalBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function(url, data){
      try { if (isGa4(url)) return originalBeacon(tag(url), data); } catch (e) {}
      return originalBeacon(url, data);
    };
  }
  var originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url){
    var args = Array.prototype.slice.call(arguments);
    try { if (typeof args[1] === "string" && isGa4(args[1])) args[1] = tag(args[1]); } catch (e) {}
    return originalOpen.apply(this, args);
  };
})();</script>`;

export function enableDebugMode(html) {
  let next = String(html || "").replace(
    /gtag\(\s*(['"])config\1\s*,\s*(['"])UA-159226588-4\2\s*\)/g,
    "gtag('config', 'UA-159226588-4', { debug_mode: true })",
  );
  if (next.includes("data-boylove-debug-transport")) return next;
  const anchor = /<script\b[^>]*src=["']https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=UA-159226588-4["'][^>]*>\s*<\/script>/i;
  if (anchor.test(next)) return next.replace(anchor, `${DEBUG_TRANSPORT}$&`);
  return `${DEBUG_TRANSPORT}${next}`;
}

const DEBUG_EVENT = `        win.gtag("event", "start_reading", {
          book_id: ctx.book_id,
          chapter_id: ctx.chapter_id,
        });`;

export function scriptForDebug(source, debug) {
  if (!debug) return source;
  return String(source).replace(
    DEBUG_EVENT,
    `        win.gtag("event", "start_reading", {
          book_id: ctx.book_id,
          chapter_id: ctx.chapter_id,
          debug_mode: true,
        });`,
  );
}

export function debugFromRequest(url, cookieHeader) {
  const flag = url.searchParams.get("preview_debug");
  if (flag === "1" || flag === "true") return true;
  if (flag === "0" || flag === "false") return false;
  return /(?:^|;\s*)boylove_preview_debug=1(?:;|$)/.test(cookieHeader || "");
}

export function prepareHtml(html, previewOrigin, pathname, scriptSource, debug = false) {
  let next = rewriteHtmlHosts(html, previewOrigin);
  if (debug) next = enableDebugMode(next);
  if (isChapterPath(pathname)) next = injectIntoHtml(next, scriptForDebug(scriptSource, debug));
  return next;
}

function requestHeaders(request) {
  const headers = new Headers();
  for (const name of ["accept", "accept-language", "user-agent", "cookie", "content-type", "range"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

function responseHeaders(response, previewOrigin) {
  const headers = new Headers();
  const type = response.headers.get("content-type");
  if (type) headers.set("content-type", type);
  const cache = response.headers.get("cache-control");
  if (cache) headers.set("cache-control", cache);
  for (const cookie of response.headers.getSetCookie?.() || []) {
    headers.append("set-cookie", cookie.replace(/;\s*domain=[^;]*/i, ""));
  }
  const location = response.headers.get("location");
  if (location) headers.set("location", rewriteAbsoluteUrl(location, previewOrigin));
  headers.set("x-boylove-preview", "start-reading");
  return headers;
}

export async function handlePreview(request, fetchImpl, scriptSource = PREVIEW_SCRIPT) {
  const incoming = new URL(request.url);
  const originUrl = new URL(incoming.pathname + incoming.search, "https://boylove.cc");
  const init = {
    method: request.method,
    headers: requestHeaders(request),
    redirect: "manual",
  };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
  const response = await fetchImpl(originUrl, init);
  const headers = responseHeaders(response, incoming.origin);
  const debug = debugFromRequest(incoming, request.headers.get("cookie"));
  const flag = incoming.searchParams.get("preview_debug");
  if (flag === "1" || flag === "true") {
    headers.append("set-cookie", "boylove_preview_debug=1; Path=/; Max-Age=86400; Secure; SameSite=Lax");
  } else if (flag === "0" || flag === "false") {
    headers.append("set-cookie", "boylove_preview_debug=; Path=/; Max-Age=0; Secure; SameSite=Lax");
  }
  headers.set("x-boylove-preview", debug ? "start-reading-debug" : "start-reading");
  if (request.method === "HEAD" || response.status !== 200) {
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  const type = response.headers.get("content-type") || "";
  if (!/text\/html/i.test(type)) {
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  const html = prepareHtml(await response.text(), incoming.origin, incoming.pathname, scriptSource, debug);
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request) {
    return handlePreview(request, globalThis.fetch.bind(globalThis));
  },
};
