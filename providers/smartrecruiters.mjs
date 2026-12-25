// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */
import { httpsUrl, offsetPages, requireArray } from './_jobs.mjs';

const PAGE_SIZE = 100;

function resolveSlug(entry) {
  const url = httpsUrl(entry.careers_url, /^(careers|jobs)\.smartrecruiters\.com$/);
  return url?.pathname.split('/').find(Boolean);
}

function buildPostingsUrl(slug, offset = 0) {
  return `https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=${PAGE_SIZE}&offset=${offset}&status=PUBLIC`;
}

/** @type {Provider} */
export default {
  id: 'smartrecruiters',

  detect(entry) {
    const slug = resolveSlug(entry);
    return slug ? { url: buildPostingsUrl(slug) } : null;
  },

  async fetch(entry, ctx) {
    const slug = resolveSlug(entry);
    if (!slug) throw new Error(`smartrecruiters: cannot derive API URL for ${entry.name}`);

    const pages = offsetPages('smartrecruiters', PAGE_SIZE, async offset => {
      const json = /** @type {{content?: unknown[], totalFound?: number}} */ (
        await ctx.fetchJson(buildPostingsUrl(slug, offset), { redirect: 'error' })
      );
      return { items: parseSmartRecruitersResponse(json, entry.name, slug), total: json?.totalFound };
    });
    const jobs = [];
    for await (const page of pages) jobs.push(...page);
    return jobs;
  },
};

export function parseSmartRecruitersResponse(json, company, slug) {
  const items = requireArray(json?.content, 'smartrecruiters');
  slug ??= (company || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return items.map(job => {
    const loc = job.location || {};
    const full = loc.fullLocation || [loc.city, loc.region, loc.country].filter(Boolean).join(', ');
    const location = loc.remote ? [full, 'Remote'].filter(Boolean).join(', ') : full;

    const ref = httpsUrl(job.ref, /^api\.smartrecruiters\.com$/);
    const match = ref?.pathname.match(/^\/v1\/companies\/([^/]+)\/postings\/([^/]+)\/?$/);
    const path = match ? `${match[1]}/${match[2]}` : slug && job.id ? `${slug}/${job.id}` : '';
    const url = path ? `https://jobs.smartrecruiters.com/${path}` : '';
    return { title: job.name || '', url, location, company };
  });
}
