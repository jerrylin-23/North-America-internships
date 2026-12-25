// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */
import { httpsUrl, requireArray } from './_jobs.mjs';

const RECRUITEE_HOST_RE = /^[a-z0-9][a-z0-9-]*\.recruitee\.com$/;

function resolveApiUrl(entry) {
  const url = httpsUrl(entry.careers_url, RECRUITEE_HOST_RE);
  return url ? `https://${url.hostname}/api/offers/` : null;
}

/** @type {Provider} */
export default {
  id: 'recruitee',

  detect(entry) {
    const apiUrl = resolveApiUrl(entry);
    return apiUrl ? { url: apiUrl } : null;
  },

  async fetch(entry, ctx) {
    const apiUrl = resolveApiUrl(entry);
    if (!apiUrl) throw new Error(`recruitee: cannot derive API URL for ${entry.name}`);
    const json = await ctx.fetchJson(apiUrl, { redirect: 'error' });
    return parseRecruiteeResponse(json, entry.name);
  },
};

export function parseRecruiteeResponse(json, companyName) {
  const offers = requireArray(json?.offers, 'recruitee');
  return offers.map(j => ({
    title: j.title || '',
    url: httpsUrl(j.careers_url || j.url, RECRUITEE_HOST_RE)?.href || '',
    location: j.location || [j.city, j.country, j.remote && 'Remote'].filter(Boolean).join(', '),
    company: companyName,
  }));
}
