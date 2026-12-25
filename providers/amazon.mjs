// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */
import { requireArray, toEpochMs } from './_jobs.mjs';

const API = 'https://www.amazon.jobs/en/search.json';
const PAGE_SIZE = 100; // amazon.jobs caps result_limit at 100
const MAX_PAGES = 20;  // safety cap — at most 2000 postings

function isAmazon(entry) {
  const url = entry.careers_url || '';
  try {
    return new URL(url).hostname.replace(/^www\./, '') === 'amazon.jobs';
  } catch {
    return false;
  }
}

/** @type {Provider} */
export default {
  id: 'amazon',

  detect(entry) {
    return isAmazon(entry) ? { url: API } : null;
  },

  async fetch(entry, ctx) {
    if (!isAmazon(entry)) throw new Error(`amazon: not an amazon.jobs entry for ${entry.name}`);

    const params = new URLSearchParams({
      base_query: 'intern',
      result_limit: String(PAGE_SIZE),
      offset: '0',
      sort: 'recent',
    });
    params.append('country[]', 'USA');
    params.append('country[]', 'CAN');
    const jobs = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      params.set('offset', String(page * PAGE_SIZE));
      const json = /** @type {any} */ (await ctx.fetchJson(`${API}?${params}`, {
        headers: { accept: 'application/json' },
      }));
      const postings = requireArray(json?.jobs, 'amazon');
      for (const j of postings) {
        if (!j.job_path) continue;
        jobs.push({
          title: j.title || '',
          url: `https://www.amazon.jobs${j.job_path}`,
          company: entry.name,
          location: j.normalized_location || j.city || '',
          postedAt: toEpochMs(j.posted_date),
        });
      }
      if (postings.length < PAGE_SIZE) break;
    }
    return jobs;
  },
};
