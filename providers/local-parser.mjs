// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const LOCAL_PARSER_TIMEOUT_MS = 20_000;
const LOCAL_PARSER_MAX_BUFFER_BYTES = 2_000_000;

function expandParserArg(value, entry) {
  return String(value)
    .replaceAll('{careers_url}', entry.careers_url || '')
    .replaceAll('{company}', entry.name || '');
}

function normalizeJobUrl(rawUrl, baseUrl) {
  if (!rawUrl) return '';
  try {
    return new URL(String(rawUrl).trim(), baseUrl || undefined).href;
  } catch {
    return '';
  }
}

function normalizeLocation(value) {
  if (!value) return '';
  if (Array.isArray(value)) return value.map(normalizeLocation).filter(Boolean).join(', ');
  if (typeof value === 'object') return value.name || value.text || '';
  return String(value).trim();
}

function normalizeParserJob(job, entry) {
  if (!job || typeof job !== 'object') return null;

  const title = String(job.title || job.name || '').trim();
  const url = normalizeJobUrl(
    job.url || job.jobUrl || job.job_url || job.applyUrl || job.apply_url,
    entry.careers_url,
  );
  if (!title || !url) return null;

  return {
    title,
    url,
    company: String(job.company || entry.name || '').trim(),
    location: normalizeLocation(job.location || job.locations),
  };
}

async function runLocalParser(entry) {
  const parser = entry.parser;
  const args = Array.isArray(parser.args) ? parser.args.map(arg => expandParserArg(arg, entry)) : [];
  if (parser.script) args.unshift(expandParserArg(parser.script, entry));
  const timeout = Number(parser.timeout_ms || LOCAL_PARSER_TIMEOUT_MS);
  const maxBuffer = Number(parser.max_buffer_bytes || LOCAL_PARSER_MAX_BUFFER_BYTES);

  const { stdout } = await execFileAsync(parser.command, args, {
    timeout,
    maxBuffer,
    windowsHide: true,
  });

  let payload;
  try {
    payload = JSON.parse(stdout);
  } catch {
    throw new Error('local parser returned invalid JSON');
  }

  const rawJobs = Array.isArray(payload) ? payload : payload?.jobs || payload?.results;
  if (!Array.isArray(rawJobs)) {
    throw new Error('local parser JSON must be an array or contain jobs[]/results[]');
  }

  const jobs = [];
  for (const raw of rawJobs) {
    const job = normalizeParserJob(raw, entry);
    if (job) jobs.push(job);
  }
  return jobs;
}

/** @type {Provider} */
export default {
  id: 'local-parser',

  detect(entry) {
    const parser = entry.parser;
    if (!parser?.command) return null;
    const script = parser.script || (Array.isArray(parser.args) && parser.args.find(
      arg => typeof arg === 'string' && !arg.startsWith('-') && /\.(py|mjs|js|sh)$/.test(arg),
    ));
    if (script && !existsSync(expandParserArg(script, entry))) return null;

    return { url: entry.careers_url || 'local-parser' };
  },

  fetch: runLocalParser,
};
