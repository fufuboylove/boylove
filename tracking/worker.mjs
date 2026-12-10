/**
 * Rewrites chapter HTML on boylove.cc so start_reading can run.
 * Passes every other request through. Does not add a gtag config or GTM.
 * Deploy separately; this repository's GitHub Pages site is only the anti-lost page.
 */
import scriptSource from "./start-reading.js";
import { handleChapterRequest } from "./chapter-analytics.mjs";

export default {
  async fetch(request) {
    return handleChapterRequest(request, globalThis.fetch.bind(globalThis), scriptSource);
  },
};
