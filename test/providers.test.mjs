import test from 'node:test';
import assert from 'node:assert/strict';
import amazon from '../providers/amazon.mjs';
import apple from '../providers/apple.mjs';
import { parseCompensation } from '../providers/ashby.mjs';
import eightfold from '../providers/eightfold.mjs';
import google from '../providers/google.mjs';
import microsoft from '../providers/microsoft.mjs';
import recruitee from '../providers/recruitee.mjs';
import smartrecruiters from '../providers/smartrecruiters.mjs';
import workday from '../providers/workday.mjs';
import workable, { parseWorkableMarkdown } from '../providers/workable.mjs';

const smartBoard = { name: 'Bosch', careers_url: 'https://jobs.smartrecruiters.com/BoschGroup' };
const workdayBoard = { careers_url: 'https://test.wd1.myworkdayjobs.com/External' };

for (const [provider, careers_url, empty] of [
  [amazon, 'https://www.amazon.jobs', { jobs: [] }],
  [eightfold, 'https://explore.jobs.netflix.net', { positions: [] }],
  [microsoft, 'https://apply.careers.microsoft.com', { data: { positions: [] } }],
  [recruitee, 'https://test.recruitee.com', { offers: [] }],
  [smartrecruiters, smartBoard.careers_url, { content: [] }],
]) {
  test(`${provider.id} distinguishes an empty board from a failed response`, async () => {
    const entry = { careers_url };
    assert.deepEqual(await provider.fetch(entry, { fetchJson: async () => empty }), []);
    await assert.rejects(provider.fetch(entry, { fetchJson: async () => ({ error: 'failed' }) }), /invalid response/);
  });
}

test('SmartRecruiters uses the board slug and stops at the first reported total', async () => {
  const offsets = [];
  const jobs = await smartrecruiters.fetch(smartBoard, {
    async fetchJson(url, options) {
      assert.equal(options.redirect, 'error');
      const offset = Number(new URL(url).searchParams.get('offset'));
      offsets.push(offset);
      const content = Array.from({ length: 100 }, (_, i) => ({ id: String(offset + i), name: 'Software Intern' }));
      return { content, totalFound: offset ? 0 : 200 };
    },
  });
  assert.deepEqual(offsets, [0, 100]);
  assert.equal(jobs.length, 200);
  assert.equal(jobs[1].url, 'https://jobs.smartrecruiters.com/BoschGroup/1');
  assert.equal(jobs[1].company, 'Bosch');
});

test('a short page before the reported total fails the scan', async () => {
  await assert.rejects(workday.fetch(workdayBoard, {
    fetchJson: async () => ({ jobPostings: [{ externalPath: '/job/1' }], total: 2 }),
  }), /incomplete scan/);
  await assert.rejects(smartrecruiters.fetch(smartBoard, {
    fetchJson: async () => ({ content: [], totalFound: 2 }),
  }), /incomplete scan/);
});

test('a page-0 total smaller than the returned page does not truncate pagination', async () => {
  const offsets = [];
  const jobs = await smartrecruiters.fetch(smartBoard, {
    async fetchJson(url) {
      const offset = Number(new URL(url).searchParams.get('offset'));
      offsets.push(offset);
      const count = offset === 0 ? 100 : 1;
      const content = Array.from({ length: count }, (_, i) => ({ id: String(offset + i), name: 'Software Intern' }));
      return { content, totalFound: 0 };
    },
  });
  assert.deepEqual(offsets, [0, 100]);
  assert.equal(jobs.length, 101);
});

test('Workday counts raw rows for offsets and keeps the query on each request', async () => {
  const jobs = await workday.fetch({ ...workdayBoard, query: 'intern' }, {
    async fetchJson(url, { method, body }) {
      assert.equal(method, 'POST');
      const { offset, searchText } = JSON.parse(body);
      assert.equal(searchText, 'intern');
      if (!offset) return { jobPostings: Array(20).fill({}), total: 21 };
      assert.equal(offset, 20);
      return { jobPostings: [{ externalPath: '/job/21' }] };
    },
  });
  assert.deepEqual(jobs.map(job => job.url), [workdayBoard.careers_url + '/job/21']);
});

test('Google keeps locations within each job and deduplicates across levels', async () => {
  const link = id => `<a href="jobs/results/${id}-intern?page=1" aria-label="Learn more about R&amp;D Intern"></a>`;
  const place = city => `<i>place</i><span class="r0wTof">${city}</span>`;
  const html = place('Toronto') + link(1) + link(2) + place('Austin') + link(3);
  const jobs = await google.fetch({ careers_url: 'https://www.google.com/about/careers' }, {
    fetchText: async url => url.endsWith('page=1') ? html : '',
  });
  assert.deepEqual(jobs.map(job => job.location), ['Toronto', '', 'Austin']);
  assert.equal(jobs[0].title, 'R&D Intern');
  assert.ok(jobs[0].url.endsWith('/jobs/results/1-intern'));
});

test('Apple counts postings once and does not borrow fields from the next row', async () => {
  let calls = 0;
  const row = (id, fields) => {
    const anchor = `<a class="link-inline" href="/en-us/details/${id}/intern?team=x">Software Intern</a>`;
    return `<tr>${anchor}${anchor}${fields}</tr>`;
  };
  const html = Array.from({ length: 10 }, (_, i) => row(i, i === 1
    ? '<div class="job-title-location">Location Toronto</div><span class="job-posted-date">1970-01-01</span>'
    : '')).join('');
  const jobs = await apple.fetch({ careers_url: 'https://jobs.apple.com' }, {
    fetchText: async () => ++calls === 1 ? html : '',
  });
  assert.equal(calls, 1);
  assert.equal(jobs.length, 10);
  assert.equal(jobs[0].location, '');
  assert.equal(jobs[0].postedAt, undefined);
  assert.equal(jobs[1].location, 'Toronto');
  assert.equal(jobs[1].postedAt, 0);
});

test('Workable and Recruitee reject unrelated hosts and insecure URLs', async () => {
  for (const [provider, host] of [[workable, 'apply.workable.com'], [recruitee, 'test.recruitee.com']]) {
    assert.equal(provider.detect({ careers_url: `https://${host}.example.org/demo` }), null);
    assert.equal(provider.detect({ careers_url: `http://${host}/demo` }), null);
  }
  const row = url => `| Intern | Tech | Toronto | | | | [View](${url}) |`;
  const feed = [row('https://apply.workable.com/demo/jobs/1.md'), row('https://other.com/job')].join('\n');
  assert.deepEqual(parseWorkableMarkdown(feed, 'Demo').map(job => job.url), ['https://apply.workable.com/demo/jobs/1']);
  const jobs = await recruitee.fetch({ careers_url: 'https://test.recruitee.com' }, {
    fetchJson: async () => ({ offers: [{ url: 'https://other.com/job' }] }),
  });
  assert.equal(jobs[0].url, '');
});

test('Ashby preserves zero, single bounds, currency and annualized salary order', () => {
  const salary = compensation => parseCompensation({ compensation });
  assert.deepEqual(salary({ minValue: '20', maxValue: 0, interval: '1 HOUR', currency: ' cad ' }),
    { min: 0, max: 41600, currency: 'CAD' });
  assert.deepEqual(salary({ minValue: ' ', maxValue: '500' }), { min: 500, max: 500, currency: '' });
  assert.equal(salary({ minValue: -1, maxValue: 'bad' }), null);
});

test('Amazon preserves country filters and pages past rows without job paths', async () => {
  const offsets = [];
  const jobs = await amazon.fetch({ careers_url: 'https://www.amazon.jobs' }, {
    async fetchJson(url) {
      const params = new URL(url).searchParams;
      assert.deepEqual(params.getAll('country[]'), ['USA', 'CAN']);
      offsets.push(params.get('offset'));
      return { jobs: offsets.length === 1 ? Array(100).fill({}) : [{ job_path: '/job/101' }] };
    },
  });
  assert.deepEqual(offsets, ['0', '100']);
  assert.equal(jobs[0].url, 'https://www.amazon.jobs/job/101');
});

test('Microsoft starts each query at zero and deduplicates shared positions', async () => {
  const queries = [];
  const jobs = await microsoft.fetch({ careers_url: 'https://apply.careers.microsoft.com' }, {
    async fetchJson(url) {
      const params = new URL(url).searchParams;
      queries.push([params.get('query'), params.get('start')]);
      const positions = [{ positionUrl: '/jobs/1', locations: ['Toronto', 'Seattle'] }];
      return { data: { positions } };
    },
  });
  assert.deepEqual(queries, [['intern', '0'], ['graduate', '0']]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].location, 'Toronto; Seattle');
});
