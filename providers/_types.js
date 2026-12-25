/**
 * @typedef {object} Job
 * @property {string} title
 * @property {string} url
 * @property {string} company
 * @property {string} location
 * @property {number} [postedAt] Publication time in milliseconds since epoch.
 * @property {{min: number, max: number, currency: string} | null} [salary]
 */

/**
 * @typedef {object} PortalEntry
 * @property {string} name
 * @property {boolean} [enabled]
 * @property {string} [careers_url]
 * @property {string} [api]
 * @property {string} [query]
 * @property {string} [domain]
 * @property {{command: string, script?: string, args?: string[], timeout_ms?: number, max_buffer_bytes?: number}} [parser]
 */

/**
 * @typedef {object} FetchOptions
 * @property {number} [timeoutMs]
 * @property {Object<string,string>} [headers]
 * @property {string} [method]
 * @property {string|null} [body]
 * @property {'error'|'follow'|'manual'} [redirect]
 */

/**
 * @typedef {object} Context
 * @property {'http'} transport
 * @property {(url: string, opts?: FetchOptions) => Promise<string>} fetchText
 * @property {(url: string, opts?: FetchOptions) => Promise<unknown>} fetchJson
 */

/**
 * @typedef {object} Provider
 * @property {string} id
 * @property {(entry: PortalEntry) => ({url: string} | null)} detect
 * @property {(entry: PortalEntry, ctx: Context) => Promise<Job[]>} fetch
 */

export {};
