const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (compatible; career-ops/1.3)';

async function fetchWithTimeout(url, { timeoutMs = DEFAULT_TIMEOUT_MS, headers = {}, method = 'GET', body = null, redirect = 'follow' } = {}, responseType = 'json') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: { 'user-agent': DEFAULT_USER_AGENT, ...headers },
      body,
      redirect,
      signal: controller.signal,
    });
    if (!res.ok) {
      const responseText = await res.text().catch(() => '');
      const snippet = responseText.replace(/\s+/g, ' ').trim().slice(0, 300);
      const err = new Error(snippet ? `HTTP ${res.status}: ${snippet}` : `HTTP ${res.status}`);
      err.status = res.status;
      err.body = responseText;
      throw err;
    }
    return await res[responseType]();
  } finally {
    clearTimeout(timer);
  }
}

export function fetchJson(url, opts) {
  return fetchWithTimeout(url, opts, 'json');
}

export function fetchText(url, opts) {
  return fetchWithTimeout(url, opts, 'text');
}

function sharePendingGets(request) {
  const pending = new Map();
  return (url, opts = {}) => {
    if (opts.method && opts.method !== 'GET') return request(url, opts);
    const key = JSON.stringify([url, opts]);
    const existing = pending.get(key);
    if (existing) return existing;

    const result = request(url, opts).finally(() => pending.delete(key));
    pending.set(key, result);
    return result;
  };
}

export function makeHttpCtx() {
  return {
    transport: 'http',
    fetchJson: sharePendingGets(fetchJson),
    fetchText: sharePendingGets(fetchText),
  };
}
