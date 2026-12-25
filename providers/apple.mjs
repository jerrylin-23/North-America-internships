// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { decodeHtml, toEpochMs } from './_jobs.mjs';

const ORIGIN = 'https://jobs.apple.com';
const SEARCH = `${ORIGIN}/en-us/search`;
const PAGE_SIZE = 20; // rows per results page
const MAX_PAGES = 25; // safety cap — at most 500 postings

const DEFAULT_TEAM = 'internships-STDNT-INTRN';

const ROW_RE = /<a[^>]+class="link-inline[^"]*"[^>]+href="(\/en-us\/details\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
const LOCATION_RE = /class="[^"]*job-title-location"[^>]*>([\s\S]*?)<\/div>/;
const POSTED_RE = /class="job-posted-date"[^>]*>([\s\S]*?)<\/span>/;

function decode(html) {
  return decodeHtml(html.replace(/<[^>]+>/g, ''));
}

function isApple(entry) {
  try {
    return new URL(entry.careers_url || '').hostname.replace(/^www\./, '') === 'jobs.apple.com';
  } catch {
    return false;
  }
}

/** @type {Provider} */
export default {
  id: 'apple',

  detect(entry) {
    return isApple(entry) ? { url: SEARCH } : null;
  },

  async fetch(entry, ctx) {
    if (!isApple(entry)) throw new Error(`apple: not a jobs.apple.com entry for ${entry.name}`);

    const team = entry.query || DEFAULT_TEAM;
    const jobs = [];
    const seen = new Set();

    for (let page = 1; page <= MAX_PAGES; page++) {
      const html = await ctx.fetchText(`${SEARCH}?team=${encodeURIComponent(team)}&page=${page}`, {
        headers: { accept: 'text/html', 'accept-language': 'en-US,en;q=0.9' },
      });

      // Each row can link to the same posting twice.
      const rows = new Set();
      for (const match of html.matchAll(ROW_RE)) {
        const [, href, rawTitle] = match;
        const url = ORIGIN + href.split('?')[0];
        rows.add(url);
        if (seen.has(url)) continue;
        const title = decode(rawTitle);
        if (!title) continue;
        seen.add(url);

        const tail = html.slice(match.index, match.index + 2000).split('</tr>', 1)[0];
        jobs.push({
          title,
          url,
          company: entry.name,
          // The cell leads with a visually-hidden "Location" label.
          location: decode(tail.match(LOCATION_RE)?.[1] || '').replace(/^Location\s*/i, ''),
          postedAt: toEpochMs(decode(tail.match(POSTED_RE)?.[1] || '')),
        });
      }

      if (rows.size < PAGE_SIZE) break;
    }
    return jobs;
  },
};
