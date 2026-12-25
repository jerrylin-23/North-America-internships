// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { decodeHtml } from './_jobs.mjs';

const BASE = 'https://www.google.com/about/careers/applications';
const RESULTS = `${BASE}/jobs/results`;
const MAX_PAGES = 25; // safety cap

// Google splits early career across two target levels; the crawler's filter
// accepts both interns and new grads, so fetch both.
const TARGET_LEVELS = ['INTERN_AND_APPRENTICE', 'EARLY'];

const LINK_RE = /href="(jobs\/results\/\d+-[^"]*)"[^>]*aria-label="Learn more about ([^"]+)"/g;
const PLACE_RE = /<i[^>]*>place<\/i>((?:<span[^>]*>[^<]*<\/span>)+)/g;
const SPAN_RE = /<span[^>]*class="[^"]*r0wTof[^"]*"[^>]*>([^<]*)<\/span>/g;

// A location block precedes its job link. Search only since the previous link.
function parseLocation(card) {
  let spans = '';
  for (const match of card.matchAll(PLACE_RE)) spans = match[1];
  const parts = [];
  for (const match of spans.matchAll(SPAN_RE)) {
    const value = decodeHtml(match[1]).replace(/^;\s*/, '');
    if (value) parts.push(value);
  }
  return parts.join('; ');
}

function isGoogle(entry) {
  const url = entry.careers_url || '';
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '') === 'google.com' && u.pathname.includes('/careers');
  } catch {
    return false;
  }
}

/** @type {Provider} */
export default {
  id: 'google',

  detect(entry) {
    return isGoogle(entry) ? { url: RESULTS } : null;
  },

  async fetch(entry, ctx) {
    if (!isGoogle(entry)) throw new Error(`google: not a Google careers entry for ${entry.name}`);

    const jobs = [];
    const seen = new Set();

    for (const level of TARGET_LEVELS) {
      for (let page = 1; page <= MAX_PAGES; page++) {
        const html = await ctx.fetchText(`${RESULTS}?target_level=${level}&page=${page}`, {
          headers: { accept: 'text/html', 'accept-language': 'en-US,en;q=0.9' },
        });

        let start = 0;
        for (const match of html.matchAll(LINK_RE)) {
          const [, href, rawTitle] = match;
          const url = new URL(href.split('?')[0], `${BASE}/`).href;
          const card = html.slice(start, match.index);
          start = match.index + match[0].length;
          if (seen.has(url)) continue;
          seen.add(url);
          jobs.push({
            title: decodeHtml(rawTitle),
            url,
            company: entry.name,
            location: parseLocation(card),
          });
        }
        if (!start) break;
      }
    }
    return jobs;
  },
};
