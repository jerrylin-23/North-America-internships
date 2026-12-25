// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { httpsUrl } from './_jobs.mjs';

const WORKABLE_HOST = /^apply\.workable\.com$/;

function resolveFeedUrl(entry) {
  const url = httpsUrl(entry.careers_url, WORKABLE_HOST);
  const slug = url?.pathname.split('/').find(Boolean);
  return slug ? `https://apply.workable.com/${slug}/jobs.md` : null;
}

/** @type {Provider} */
export default {
  id: 'workable',

  detect(entry) {
    const feedUrl = resolveFeedUrl(entry);
    return feedUrl ? { url: feedUrl } : null;
  },

  async fetch(entry, ctx) {
    const feedUrl = resolveFeedUrl(entry);
    if (!feedUrl) throw new Error(`workable: cannot derive feed URL for ${entry.name}`);
    const text = await ctx.fetchText(feedUrl, { redirect: 'error' });
    return parseWorkableMarkdown(text, entry.name);
  },
};

export function parseWorkableMarkdown(text, companyName) {
  if (typeof text !== 'string') return [];
  const jobs = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('|') || !line.includes('[View]')) continue;
    const cols = line.split('|');
    if (cols.length < 8) continue;
    const title = cols[1].trim();
    if (!title || title === 'Title') continue;
    const href = line.match(/\[View\]\(([^)]+)\)/)?.[1];
    const url = httpsUrl(href?.replace(/\.md$/, ''), WORKABLE_HOST);
    if (url) jobs.push({ title, url: url.href, location: cols[3].trim(), company: companyName });
  }
  return jobs;
}
