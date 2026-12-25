// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */
import { requireArray } from './_jobs.mjs';

const PAGE_SIZE = 10; // server-enforced cap
const MAX_PAGES = 40; // safety cap — at most 400 postings per query

// Server-side narrowing. The crawler's own filter accepts new-grad titles too,
// so fetch both rather than only "intern"; results are deduped by URL.
const QUERIES = ['intern', 'graduate'];

function resolveEndpoint(entry) {
  const url = entry.careers_url || '';
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  if (host !== 'apply.careers.microsoft.com') return null;
  return {
    api: `https://${host}/api/pcsx/search`,
    origin: `https://${host}`,
    domain: entry.domain || 'microsoft.com',
  };
}

/** @type {Provider} */
export default {
  id: 'microsoft',

  detect(entry) {
    const ep = resolveEndpoint(entry);
    return ep ? { url: ep.api } : null;
  },

  async fetch(entry, ctx) {
    const ep = resolveEndpoint(entry);
    if (!ep) throw new Error(`microsoft: cannot derive endpoint for ${entry.name}`);

    const jobs = [];
    const seen = new Set();

    for (const query of QUERIES) {
      const params = new URLSearchParams({
        domain: ep.domain,
        query,
        location: '',
        start: '0',
        num: String(PAGE_SIZE),
      });
      for (let page = 0; page < MAX_PAGES; page++) {
        params.set('start', String(page * PAGE_SIZE));
        const json = /** @type {any} */ (await ctx.fetchJson(`${ep.api}?${params}`, {
          headers: { accept: 'application/json' },
        }));

        const positions = requireArray(json?.data?.positions, 'microsoft');
        for (const p of positions) {
          if (!p.positionUrl) continue;
          const url = new URL(p.positionUrl, ep.origin).href;
          if (seen.has(url)) continue;
          seen.add(url);
          jobs.push({
            title: p.name || '',
            url,
            company: entry.name,
            // locations is an array of "Country, State, City" strings.
            location: Array.isArray(p.locations) ? p.locations.join('; ') : '',
            // postedTs is epoch *seconds*.
            postedAt: p.postedTs ? p.postedTs * 1000 : undefined,
          });
        }
        if (positions.length < PAGE_SIZE) break;
      }
    }
    return jobs;
  },
};
