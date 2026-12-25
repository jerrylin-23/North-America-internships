import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTechEarlyCareerNA, mergeHistory, uniqueBoards, detectProvider, runConcurrent } from '../crawl.js';
import greenhouse from '../providers/greenhouse.mjs';
import lever from '../providers/lever.mjs';
import workday from '../providers/workday.mjs';
import { parseSmartRecruitersResponse } from '../providers/smartrecruiters.mjs';

for (const location of ['Toronto, ON', 'Montréal, QC', 'San Mateo, CA', 'Remote - Canada', 'United States', 'Pittsburgh, PA', 'U.S. Remote']) {
  test(`accepts technical internship in ${location}`, () => assert.ok(isTechEarlyCareerNA({title:'Software Engineering Intern',location})));
}
for (const location of ['India, Multiple Locations', '2 Locations', '', 'Remote - Germany', 'Remote', 'London, UK']) {
  test(`rejects unconfirmed Canada/US location: ${location}`, () => assert.equal(isTechEarlyCareerNA({title:'Software Engineering Intern',location}),false));
}
test('role filters exclude campus security and include product internships', () => {
  for(const title of ['Global Security Manager, Campus Security','Sales Engineer Intern','Senior Software Engineer']) assert.equal(isTechEarlyCareerNA({title,location:'Toronto'}),false);
  for(const title of ['Product Management Intern','Software Developer - New Graduate']) assert.ok(isTechEarlyCareerNA({title,location:'Toronto'}));
});
test('merge uses URLs, updates metadata, reopens roles, and preserves failed boards', () => {
  const old=[{company:'A',title:'Intern',url:'https://a/1',location:'Old',status:'Closed',date_added:'2026-01-01'}, {company:'B',url:'https://b/1',status:'Active'}, {company:'A',url:'https://a/gone',status:'Active'}];
  const fresh=[{company:'A',title:'Intern',url:'https://a/1',location:'Toronto'}, {company:'A',title:'Intern',url:'https://a/2',location:'Vancouver'}];
  const merged=mergeHistory(old,[...fresh,...fresh],new Set(['A']),'2026-09-20');
  assert.equal(merged.length,4);
  assert.equal(merged[0].status,'Active');
  assert.equal(merged[0].date_added,'2026-01-01');
  assert.equal(merged[0].location,'Toronto');
  assert.equal(merged[1].status,'Active');
  assert.equal(merged[2].status,'Closed');
  assert.equal(merged[3].date_added,'2026-09-20');
});
test('same Ashby board in two URL formats is scanned once', () => {
  assert.equal(uniqueBoards([{careers_url:'https://jobs.ashbyhq.com/cohere'}, {careers_url:'https://cohere.ashbyhq.com/'}]).length,1);
});
test('configured boards are unique and added boards have providers', () => {
  const companies=JSON.parse(fs.readFileSync(new URL('../companies.json',import.meta.url)));
  assert.equal(uniqueBoards(companies).length,companies.length);
  for(const company of companies.slice(-33)) assert.ok(detectProvider(company),company.name);
});
test('malformed responses do not look like empty boards', async () => {
  const ctx={fetchJson:async()=>({error:'unavailable'})};
  await assert.rejects(greenhouse.fetch({careers_url:'https://job-boards.greenhouse.io/test'},ctx),/invalid response/);
  await assert.rejects(lever.fetch({careers_url:'https://jobs.lever.co/test'},ctx),/invalid response/);
  await assert.rejects(workday.fetch({careers_url:'https://test.wd1.myworkdayjobs.com/External'},ctx),/invalid response/);
});
test('Workday stops at reported total, but rejects a truncated scan', async () => {
  let calls=0;
  const entry={careers_url:'https://test.wd1.myworkdayjobs.com/External'};
  const jobPostings=Array.from({length:20},(_,i)=>({externalPath:`/job/${i}`}));
  assert.equal((await workday.fetch(entry,{fetchJson:async()=>{calls++;return {jobPostings,total:20};}})).length,20);
  assert.equal(calls,1);
  await assert.rejects(workday.fetch(entry,{fetchJson:async()=>({jobPostings,total:1001})}),/incomplete scan/);
});
test('Workday keeps the first-page total when later pages report zero', async () => {
  let calls = 0;
  const jobPostings = Array.from({ length: 20 }, (_, i) => ({ externalPath: `/job/${i}` }));
  const jobs = await workday.fetch({ careers_url: 'https://test.wd1.myworkdayjobs.com/External' }, {
    fetchJson: async () => ({ jobPostings, total: calls++ === 0 ? 60 : 0 }),
  });
  assert.equal(calls, 3);
  assert.equal(jobs.length, 60);
});

test('concurrency stays within the limit', async () => {
  let running=0, peak=0;
  const result=await runConcurrent(Array.from({length:12},(_,i)=>async()=>{running++;peak=Math.max(peak,running);await new Promise(r=>setTimeout(r,2));running--;return i;}),3);
  assert.equal(peak,3); assert.equal(result.length,12);
});

test('SmartRecruiters links use the public posting path', () => {
  const [job] = parseSmartRecruitersResponse({ content: [{
    id: '123', name: 'Software Intern',
    ref: 'https://api.smartrecruiters.com/v1/companies/ServiceNow/postings/123',
    location: { city: 'Toronto', country: 'Canada' },
  }] }, 'ServiceNow');
  assert.equal(job.url, 'https://jobs.smartrecruiters.com/ServiceNow/123');
});

test('board aliases keep the first entry and distinct tenant domains and searches', () => {
  const board = { name: 'A', careers_url: 'https://explore.jobs.example.com/careers', domain: 'a.com' };
  const alias = { ...board, careers_url: 'https://explore.jobs.example.com/?ref=alias' };
  const other = { ...board, domain: 'b.com' };
  const query = { ...board, query: 'graduate' };
  assert.deepEqual(uniqueBoards([board, alias, other, query]), [board, other, query]);
});

test('concurrency preserves input order, accepts empty input and propagates failures', async () => {
  let release;
  const first = new Promise(resolve => { release = resolve; });
  assert.deepEqual(await runConcurrent([() => first, () => { release(1); return 2; }], 2), [1, 2]);
  assert.deepEqual(await runConcurrent([], 3), []);
  await assert.rejects(runConcurrent([() => { throw new Error('failed'); }], 1), /failed/);
});

test('history keeps the last update per company URL and ignores missing URLs', () => {
  const shared = { company: 'A', url: 'https://job/1', title: 'Old' };
  const jobs = [shared, { ...shared, title: 'New' }, { ...shared, company: 'B' }, { company: 'A' }];
  const merged = mergeHistory([], jobs, new Set(['A', 'B']), '2026-12-25');
  assert.deepEqual(merged.map(job => [job.company, job.title]), [['A', 'New'], ['B', 'Old']]);
});

function fixtureCrawl(t, boards) {
  const cwd = fs.mkdtempSync(join(tmpdir(), 'internship-crawl-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const crawler = fileURLToPath(new URL('../crawl.js', import.meta.url));
  fs.writeFileSync(join(cwd, 'companies.json'), JSON.stringify(boards));
  return {
    write: (name, text) => fs.writeFileSync(join(cwd, name), text),
    read: name => fs.readFileSync(join(cwd, name), 'utf8'),
    run: (...args) => execFileSync(process.execPath, [crawler, ...args], { cwd, stdio: 'pipe' }),
  };
}

test('local parser runs preserve report, history and README formats, including dry runs', t => {
  const board = {
    name: 'Demo', enabled: true, careers_url: 'https://example.org/jobs',
    parser: { command: process.execPath, args: ['fixture.mjs', '{company}'] },
  };
  const { write, read, run } = fixtureCrawl(t, [board, board]);
  write('fixture.mjs', `
    if (process.argv[2] !== 'Demo') throw Error('missing company argument');
    console.log(JSON.stringify({ results: [
      { name: 'Software Intern', applyUrl: '/1', locations: [{ name: 'Toronto' }, 'ON'] },
      { title: 'Sales Intern', url: '/2', location: 'Toronto' },
    ] }));
  `);
  run();
  const report = JSON.parse(read('scan-report.json'));
  assert.deepEqual(report.companies, [
    { company: 'Demo', provider: 'local-parser', status: 'success', total: 2, matched: 1 },
  ]);
  const history = read('jobs-history.json');
  const readme = read('README.md');
  assert.deepEqual(JSON.parse(history), [{
    title: 'Software Intern', url: 'https://example.org/1', company: 'Demo',
    location: 'Toronto, ON', status: 'Active', date_added: report.date,
  }]);
  assert.ok(readme.includes(`| **Demo** | Software Intern | \`Toronto, ON\` | 🟢 Active | [Apply ↗](https://example.org/1) | ${report.date} |`));
  write('fixture.mjs', "console.log('[]');");
  run('--dry-run');
  assert.equal(JSON.parse(read('scan-report.json')).companies[0].matched, 0);
  assert.equal(read('jobs-history.json'), history);
  assert.equal(read('README.md'), readme);
});

test('Greenhouse rejects an untrusted API host before fetching', async () => {
  const entry = { api: 'https://boards-api.greenhouse.io.invalid/v1/boards/test/jobs' };
  await assert.rejects(greenhouse.fetch(entry, { fetchJson: assert.fail }), /untrusted hostname/);
});

test('one successful board cannot close jobs from a failed board with the same company name', t => {
  const board = (name, host, output) => ({
    name, enabled: true, careers_url: `https://${host}.example.org/jobs`,
    parser: { command: process.execPath, args: ['-e', `console.log('${output}')`] },
  });
  const boards = [board('Demo', 'a', '[]'), board('Demo', 'b', 'null'), board('Other', 'c', '[]')];
  const jobs = boards.slice(1).map(({ name, careers_url }) => ({
    company: name, url: careers_url + '/1', title: 'Software Intern',
    location: 'Toronto', status: 'Active', date_added: '2026-01-01',
  }));
  const { write, read, run } = fixtureCrawl(t, boards);
  write('jobs-history.json', JSON.stringify(jobs));
  run();
  const history = JSON.parse(read('jobs-history.json'));
  assert.deepEqual(history.map(job => [job.company, job.status]), [['Demo', 'Active'], ['Other', 'Closed']]);
});
