// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { withPage } from './_browser.mjs';

const ORIGIN = 'https://www.metacareers.com';
const DEFAULT_ROLE = 'Internship';

// Time allowed after load for the search GraphQL round-trip to land.
const SETTLE_MS = 9_000;

function isMeta(entry) {
  try {
    return new URL(entry.careers_url || '').hostname.replace(/^www\./, '') === 'metacareers.com';
  } catch {
    return false;
  }
}

function* searchResults(text) {
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let payload;
    try {
      payload = JSON.parse(line);
    } catch {
      continue; // Ignore partial GraphQL chunks.
    }
    const jobs = payload?.data?.job_search_with_featured_jobs_v2?.all_jobs;
    if (Array.isArray(jobs)) yield* jobs;
  }
}

/** @type {Provider} */
export default {
  id: 'meta',

  detect(entry) {
    return isMeta(entry) ? { url: `${ORIGIN}/jobs` } : null;
  },

  async fetch(entry) {
    if (!isMeta(entry)) throw new Error(`meta: not a metacareers.com entry for ${entry.name}`);

    const role = entry.query || DEFAULT_ROLE;
    const url = `${ORIGIN}/jobs?roles[0]=${encodeURIComponent(role)}`;
    const jobs = [];
    const seen = new Set();

    // The rendered list is virtualized. Read the complete results from GraphQL.
    await withPage(url, page => page.waitForTimeout(SETTLE_MS), {
      prepare: page => {
        page.on('response', async response => {
          if (!response.url().includes('/graphql')) return;
          const text = await response.text().catch(() => '');
          for (const job of searchResults(text)) {
            if (!job?.id || seen.has(job.id)) continue;
            seen.add(job.id);
            jobs.push({
              title: String(job.title || '').replace(/\s+/g, ' ').trim(),
              url: `${ORIGIN}/jobs/${job.id}/`,
              company: entry.name,
              location: Array.isArray(job.locations) ? job.locations.join('; ') : '',
            });
          }
        });
      },
    });

    if (!jobs.length) throw new Error('meta: no job payload captured (page shape may have changed)');
    return jobs;
  },
};
