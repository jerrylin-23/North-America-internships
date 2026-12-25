// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */
import { setTimeout as sleep } from 'node:timers/promises';
import { requireArray, toEpochMs } from './_jobs.mjs';

// Ashby boards can exceed the default 10 second timeout.
const ASHBY_TIMEOUT_MS = 30_000;
const ASHBY_RETRIES = 2;

const INTERVAL_MULTIPLIERS = {
  '1 HOUR': 2080,
  '1 DAY': 260,
  '1 WEEK': 52,
  '2 WEEK': 26,
  '0.5 MONTH': 24,
  '1 MONTH': 12,
  '2 MONTH': 6,
  '3 MONTH': 4,
  '6 MONTH': 2,
  '1 YEAR': 1,
};

function amount(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function parseCompensation(job) {
  const comp = job?.compensation;
  if (!comp) return null;
  const multiplier = INTERVAL_MULTIPLIERS[comp.interval || '1 YEAR'];
  if (typeof multiplier !== 'number') return null;

  const min = amount(comp.minValue);
  const max = amount(comp.maxValue);
  if (min == null && max == null) return null;
  const low = min ?? max;
  const high = max ?? min;
  return {
    min: Math.min(low, high) * multiplier,
    max: Math.max(low, high) * multiplier,
    currency: typeof comp.currency === 'string' ? comp.currency.trim().toUpperCase() : '',
  };
}

/** @param {import('./_types.js').PortalEntry} entry */
function resolveApiUrl(entry) {
  const url = entry.careers_url || '';
  const match = url.match(/jobs\.ashbyhq\.com\/([^/?#]+)/);
  if (match) {
    return `https://api.ashbyhq.com/posting-api/job-board/${match[1]}?includeCompensation=true`;
  }
  const subdomainMatch = url.match(/^https:\/\/([^.]+)\.ashbyhq\.com/);
  if (subdomainMatch && subdomainMatch[1] !== 'jobs') {
    return `https://api.ashbyhq.com/posting-api/job-board/${subdomainMatch[1]}?includeCompensation=true`;
  }
  return null;
}

/** @type {Provider} */
export default {
  id: 'ashby',

  detect(entry) {
    const apiUrl = resolveApiUrl(entry);
    return apiUrl ? { url: apiUrl } : null;
  },

  async fetch(entry, ctx) {
    const apiUrl = resolveApiUrl(entry);
    if (!apiUrl) throw new Error(`ashby: cannot derive API URL for ${entry.name}`);
    for (let attempt = 0; ; attempt++) {
      try {
        const json = /** @type {any} */ (await ctx.fetchJson(apiUrl, { timeoutMs: ASHBY_TIMEOUT_MS }));
        const jobs = requireArray(json?.jobs, 'ashby');
        return jobs.map(/** @param {any} j */ (j) => ({
          title: j.title || '',
          url: j.jobUrl || '',
          company: entry.name,
          location: j.location || '',
          salary: parseCompensation(j),
          postedAt: toEpochMs(j.publishedAt),
        }));
      } catch (e) {
        if (attempt === ASHBY_RETRIES) throw e;
        await sleep(1000 * 2 ** attempt + Math.floor(Math.random() * 500));
      }
    }
  },
};
