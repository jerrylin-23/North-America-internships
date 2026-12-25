export function toEpochMs(value) {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function decodeHtml(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function httpsUrl(raw, hostPattern) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && hostPattern.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

// A failed board must not close its existing jobs.
export function requireArray(items, provider) {
  if (!Array.isArray(items)) throw new Error(`${provider}: invalid response`);
  return items;
}

const MAX_PAGES = 50;

export async function* offsetPages(provider, pageSize, fetchPage) {
  let total;
  for (let page = 0; page < MAX_PAGES; page++) {
    const offset = page * pageSize;
    const { items, total: reported } = await fetchPage(offset);
    // Workday can return zero on subsequent pages, and ignore invalid page-0 totals below page size.
    if (page === 0 && Number.isFinite(reported) && reported >= items.length) total = reported;
    yield items;
    if (total !== undefined && offset + items.length >= total) return;
    if (items.length < pageSize) {
      if (total !== undefined) throw new Error(`${provider}: incomplete scan, short page`);
      return;
    }
  }
  throw new Error(`${provider}: incomplete scan, page limit reached`);
}
