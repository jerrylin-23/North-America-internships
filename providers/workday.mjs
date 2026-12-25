// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { offsetPages, requireArray } from './_jobs.mjs';

const PAGE_SIZE = 20;

function resolveEndpoint(entry) {
  const url = entry.careers_url || '';
  const m = url.match(/^https:\/\/([\w-]+)\.(wd[\w-]*)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([^/?#]+)/);
  if (!m) return null;
  const [, tenant, instance, site] = m;
  const origin = `https://${tenant}.${instance}.myworkdayjobs.com`;
  return {
    api: `${origin}/wday/cxs/${tenant}/${site}/jobs`,
    // externalPath is relative to the site, not the host root — without the
    // site segment the URL 404s.
    jobBase: `${origin}/${site}`,
  };
}

function parsePostedOn(label) {
  if (!label) return undefined;
  if (/posted\s+today/i.test(label)) return Date.now();
  if (/posted\s+yesterday/i.test(label)) return Date.now() - 86_400_000;
  const m = label.match(/posted\s+(\d+)(\+?)\s*day/i);
  if (!m || m[2] === '+') return undefined; // "30+ Days Ago" — unbounded, no usable date
  return Date.now() - Number(m[1]) * 86_400_000;
}

/** @type {Provider} */
export default {
  id: 'workday',

  detect(entry) {
    const ep = resolveEndpoint(entry);
    return ep ? { url: ep.api } : null;
  },

  async fetch(entry, ctx) {
    const ep = resolveEndpoint(entry);
    if (!ep) throw new Error(`workday: cannot derive CXS endpoint for ${entry.name}`);

    const pages = offsetPages('workday', PAGE_SIZE, async offset => {
      const json = /** @type {{jobPostings?: unknown[], total?: number}} */ (await ctx.fetchJson(ep.api, {
        method: 'POST',
        body: JSON.stringify({ limit: PAGE_SIZE, offset, searchText: entry.query || '', appliedFacets: {} }),
        headers: { 'content-type': 'application/json', accept: 'application/json' },
      }));
      return { items: requireArray(json?.jobPostings, 'workday'), total: json?.total };
    });

    const jobs = [];
    for await (const postings of pages) {
      for (const j of postings) {
        if (!j.externalPath) continue;
        jobs.push({
          title: j.title || '',
          url: ep.jobBase + j.externalPath,
          company: entry.name,
          location: j.locationsText || '',
          postedAt: parsePostedOn(j.postedOn),
        });
      }
    }
    return jobs;
  },
};
