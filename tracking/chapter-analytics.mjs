/**
 * Injects the chapter-reading snippet into boylove chapter HTML.
 * The snippet calls the page's existing gtag; this module never adds a tag config.
 */

const CHAPTER_PATH = /\/home\/book\/capter\/id\/(\d+)(?:\.html)?\/?$/;
const MARKER = "data-boylove-start-reading";

export function chapterIdFromPath(pathname) {
  const match = CHAPTER_PATH.exec(String(pathname || ""));
  return match ? match[1] : "";
}

export function isChapterPath(pathname) {
  return chapterIdFromPath(pathname) !== "";
}

export function injectIntoHtml(html, scriptSource) {
  const source = String(html || "");
  if (source.includes(MARKER)) return source;
  const tag = `<script ${MARKER}>${scriptSource}</script>`;
  if (/<\/body>/i.test(source)) {
    return source.replace(/<\/body>/i, `${tag}</body>`);
  }
  return source + tag;
}

export async function handleChapterRequest(request, fetchImpl, scriptSource) {
  const method = request.method || "GET";
  if (method !== "GET" && method !== "HEAD") {
    return fetchImpl(request);
  }
  const url = new URL(request.url);
  if (!isChapterPath(url.pathname)) {
    return fetchImpl(request);
  }
  const response = await fetchImpl(request);
  if (method === "HEAD" || response.status !== 200) {
    return response;
  }
  const type = response.headers.get("content-type") || "";
  if (!/text\/html/i.test(type)) {
    return response;
  }
  const html = await response.text();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(injectIntoHtml(html, scriptSource), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
