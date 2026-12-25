import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fetchJson, makeHttpCtx } from '../providers/_http.mjs';

async function serve(t, handler) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test('HTTP timeout covers a stalled response body', async t => {
  const url = await serve(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.write('{');
  });
  await assert.rejects(fetchJson(url, { timeoutMs: 100 }), { name: 'AbortError' });
});

test('a crawl shares identical pending GETs and releases them after completion', async t => {
  let calls = 0;
  const url = await serve(t, (req, res) => res.end(JSON.stringify(++calls)));
  const ctx = makeHttpCtx();
  const read = () => ctx.fetchJson(url, { redirect: 'error' });
  assert.deepEqual(await Promise.all([read(), read()]), [1, 1]);
  assert.equal(await read(), 2);
});

test('requests with different options, formats, or contexts stay separate, as do POSTs', async t => {
  let calls = 0;
  const url = await serve(t, (req, res) => {
    calls++;
    res.end(JSON.stringify(req.headers.accept));
  });
  const ctx = makeHttpCtx();
  const headers = { accept: 'application/json' };
  const post = { method: 'POST', body: '{}' };
  const results = await Promise.all([
    ctx.fetchJson(url, { headers }),
    ctx.fetchJson(url, { headers: { accept: 'text/html' } }),
    ctx.fetchText(url, { headers }),
    makeHttpCtx().fetchJson(url, { headers }),
    ctx.fetchJson(url, post),
    ctx.fetchJson(url, post),
  ]);
  assert.equal(calls, 6);
  assert.deepEqual(results.slice(0, 3), ['application/json', 'text/html', '"application/json"']);
});

test('failed requests preserve error details and allow a fresh retry', async t => {
  let calls = 0;
  const url = await serve(t, (req, res) => {
    if (calls++ === 0) {
      res.writeHead(503);
      res.end(' temporarily\n unavailable ');
    } else {
      res.end('[]');
    }
  });
  const ctx = makeHttpCtx();
  await assert.rejects(ctx.fetchJson(url), {
    status: 503,
    body: ' temporarily\n unavailable ',
    message: 'HTTP 503: temporarily unavailable',
  });
  assert.deepEqual(await ctx.fetchJson(url), []);
});
