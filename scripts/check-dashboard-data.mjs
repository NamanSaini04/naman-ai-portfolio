import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const socAnalyst = fs.readFileSync(new URL('../public/dashboards/assets/soc-analyst.js', import.meta.url), 'utf8').replace('export function', 'function');
const publicContext = fs.readFileSync(new URL('../public/dashboards/assets/context.js', import.meta.url), 'utf8').replace('export function', 'function');
const live = fs.readFileSync(new URL('../public/dashboards/assets/live.js', import.meta.url), 'utf8').replace(/^import[^\n]+\n/, '').replace('export function', 'function');
const remaining = fs.readFileSync(new URL('../public/dashboards/assets/remaining.js', import.meta.url), 'utf8').replace(/^(?:import[^\n]+\n)+/, '').replace('export function', 'function');
const source = socAnalyst + '\n' + publicContext + '\n' + live + '\n' + remaining + '\n' + fs.readFileSync(new URL('../public/dashboards/assets/dashboard.js', import.meta.url), 'utf8')
  .replace(/^import[^\n]+\n/, '')
  .replaceAll('import.meta.url', '"https://example.com/assets/dashboard.js"')
  .replace(/init\(\);\s*$/, '');
const read = key => JSON.parse(fs.readFileSync(new URL(`../public/dashboards/data/${key}.json`, import.meta.url)));
const load = page => {
  const context = vm.createContext({document: {body: {dataset: {page, root: '../'}}, querySelector: () => null}, console, Intl, URL, Set, Map, structuredClone, fetch:()=>{throw new Error('Unexpected request during view rendering')}});
  vm.runInContext(source, context);
  context.snapshot = read(page);
  vm.runInContext('data = snapshot; if (page === "sales") salesRows = data.rows.map(row => Object.fromEntries(data.columns.map((key, i) => [key, row[i]]))); extra.init(page);', context);
  return context;
};
const call = (context, code) => vm.runInContext(code, context);
const captureExport = context => {
  call(context, 'download = (filename, content, type) => { snapshotExport = {filename, content, type}; }; exportCurrent();');
  return call(context, 'snapshotExport');
};

const sales = load('sales');
assert.equal(call(sales, 'filteredSales().length'), 9993);
for (const key of ['revenue', 'profit', 'orders', 'customers']) {
  const actual = key === 'orders' ? call(sales, 'new Set(salesRows.map(r=>r.order_id)).size')
    : key === 'customers' ? call(sales, 'new Set(salesRows.map(r=>r.customer_id)).size')
    : call(sales, `salesRows.reduce((sum,r)=>sum+r.${key === 'revenue' ? 'sales' : key},0)`);
  assert.ok(Math.abs(actual - sales.snapshot.totals[key]) < 0.0001, `Source ${key} differs`);
}
const westFurniture = sales.snapshot.rows.filter(r => r[4] === 'West' && r[5] === 'Furniture');
call(sales, 'state.region="West"; state.category="Furniture";');
assert.equal(call(sales, 'filteredSales().length'), westFurniture.length);
assert.ok(Math.abs(call(sales, 'filteredSales().reduce((n,r)=>n+r.sales,0)') - westFurniture.reduce((n,r)=>n+r[8],0)) < 1e-6);
call(sales, 'state.region="All";state.category="All"');
assert.equal(call(sales, 'rfm(salesRows).length'), 793);
assert.equal(call(sales, 'rfm(salesRows).filter(r=>r.segment==="Unclassified").length'), 0);
call(sales, 'state.region="West";state.category="Furniture";');
const salesExport = captureExport(sales);
assert.equal(salesExport.type, 'text/csv');
assert.equal(salesExport.content.split('\r\n').length, westFurniture.length + 1);
call(sales, 'state.region="All";state.category="All";');

const fraud = load('fraud');
assert.equal(fraud.snapshot.thresholds.length, 99);
assert.equal(call(fraud, 'bestFraud().threshold'), 0.12);
assert.equal(call(fraud, 'fraudCost(bestFraud())'), 2445);
let lastTp = Infinity, lastFp = Infinity;
for (const row of fraud.snapshot.thresholds) {
  assert.equal(row.tp + row.fn, fraud.snapshot.fraudCount);
  assert.equal(row.tp + row.fn + row.fp + row.tn, fraud.snapshot.testCount);
  assert.ok(row.tp <= lastTp && row.fp <= lastFp, 'Confusion counts must be monotone across thresholds');
  lastTp = row.tp; lastFp = row.fp;
}
for (const [fn, fp] of [[0,0],[2000,1],[10,200],[0,5]]) {
  call(fraud, `state.costFn=${fn};state.costFp=${fp}`);
  const actual = call(fraud, 'fraudCost(bestFraud())');
  assert.equal(actual, Math.min(...fraud.snapshot.thresholds.map(r=>r.fn*fn+r.fp*fp)));
}
const fraudExport = captureExport(fraud);
assert.equal(fraudExport.content.split('\r\n').length, 100);

const intrusion = load('intrusion');
assert.equal(intrusion.snapshot.models.length, 14);
for (const dataset of ['CICIDS2017', 'UNSW-NB15']) {
  const best = intrusion.snapshot.models.filter(r=>r.dataset===dataset).sort((a,b)=>b.macro_f1-a.macro_f1)[0];
  assert.equal(best.model, 'Random Forest');
}

const postmortem = load('postmortem');
assert.equal(postmortem.snapshot.incidents.length, 6);
for (const incident of postmortem.snapshot.incidents) {
  assert.ok(incident.verification.checks.every(c=>c.failures.length===0));
  assert.ok(incident.evidence.length > 0 && incident.timeline.length > 0);
  assert.ok(incident.markdown.includes(incident.report.incident_id));
}
const reportExport = captureExport(postmortem);
assert.equal(reportExport.type, 'application/json');
assert.equal(JSON.parse(reportExport.content).incident_id, 'INC-2026-001');

const views = {
  sales: ['overview','products','customers','forecast','method'],
  fraud: ['overview','threshold','samples','method'],
  intrusion: ['overview','classes','distribution','method'],
  postmortem: ['overview','timeline','evidence','attack','causes','response','actions','report','verification'],
  airline: ['overview','time','airlines','geography','cost','benchmark','method'],
  incidents: ['overview','attacks','response','financial','method'],
  jobs: ['overview','skills','salaries','work','employers','method'],
  soc: ['overview','investigation','knowledge','review','trace','reports','method'],
};
let rendered = 0;
for (const [page, tabs] of Object.entries(views)) {
  const context = load(page);
  const variants = page==='postmortem' ? 6 : page==='intrusion' ? 2 : page==='soc' ? 3 : 1;
  for (let i=0; i<variants; i++) {
    if (page==='postmortem') call(context, `state.incident="${i}"`);
    if (page==='intrusion') call(context, `state.dataset="${i?'UNSW-NB15':'CICIDS2017'}"`);
    if (page==='soc') call(context, `state.socCase="${i}"`);
    for (const tab of tabs) {
      call(context, `state.tab="${tab}"`);
      const html = call(context, ['airline','incidents','jobs','soc'].includes(page) ? `extra.view("${page}")` : `${page}View()`);
      assert.ok(!/\b(?:NaN|undefined|Infinity)\b/.test(html), `${page}/${tab} contains an invalid value`);
      assert.ok(html.includes('role="tabpanel"'), `${page}/${tab} is missing its panel`);
      rendered++;
    }
  }
}

const incidents = load('incidents');
const ik = call(incidents, 'extra.incidentKpis(extra.filteredIncidents())');
assert.equal(ik.count, 18000);
assert.ok(Math.abs(ik.loss - incidents.snapshot.summary.financial_loss_usd.total) < .001);
assert.ok(Math.abs(ik.breached / ik.measured - incidents.snapshot.summary.sla_breach_rate) < 1e-12);
assert.equal(ik.mttr, incidents.snapshot.summary.mttr_minutes.median);
call(incidents, 'state.incidentYear="2025";state.severity="Critical";state.department="Finance";');
const expectedIncidents = incidents.snapshot.rows.filter(r=>r[1].startsWith('2025')&&r[3]==='Critical'&&r[4]==='Finance');
assert.equal(call(incidents, 'extra.filteredIncidents().length'), expectedIncidents.length);
assert.equal(captureExport(incidents).content.split('\r\n').length, expectedIncidents.length + 1);
call(incidents, 'state.attack="Nonexistent"');
assert.ok(call(incidents, 'extra.view("incidents")').includes('No matching incidents'));

const jobs = load('jobs');
assert.equal(jobs.snapshot.summary[0].live_in_scope_latest_day, 833);
assert.ok(call(jobs, 'extra.view("jobs")').includes('2026-10-30'));
call(jobs, 'state.role="Data Analyst";state.tab="skills";');
const jobExport=captureExport(jobs);
assert.ok(jobExport.content.includes('"Data Analyst"'));
assert.ok(!jobExport.content.includes('"AI Engineer"'));
call(jobs, 'state.tab="salaries";state.seniority="junior";');
assert.ok(!/NaN|undefined/.test(call(jobs, 'extra.view("jobs")')));

const airline = load('airline');
assert.equal(airline.snapshot.airlines.reduce((n,r)=>n+r.flights,0),5819079);
call(airline, 'state.carrier="Delta Air Lines";');
assert.ok(call(airline, 'extra.view("airline")').includes('875,881'));
const nationalExport=call(airline, 'state.tab="geography";');
assert.ok(captureExport(airline).filename.includes('national'));

const soc=load('soc');
assert.equal(soc.snapshot.cases.length,3);
for (const result of soc.snapshot.cases) assert.ok(result.recommendations.every(r=>r.requires_approval));
assert.equal(JSON.parse(captureExport(soc).content).status, 'awaiting_analyst_review');
assert.ok(JSON.parse(captureExport(soc).content).browser_demo.review_scope.includes('no operational actions'));
for (const page of ['jobs','airline','soc','postmortem','incidents','intrusion','fraud','sales']) {
  const context=load(page);
  call(context,'state.tab="live"');
  const html=call(context,`extra.liveView("${page}")`);
  assert.ok(html.includes('aria-selected="true"'),`${page} live tab is not selected`);
  assert.ok(html.includes('role="tabpanel"'),`${page} live view is missing its panel`);
  assert.ok(!/\b(?:NaN|undefined|Infinity)\b/.test(html),`${page} live shell contains invalid values`);
}
for(let i=0;i<3;i++){
  call(soc,`state.socCase='${i}';state.tab='analyst'`);
  const html=call(soc,'extra.view("soc")');
  assert.ok(html.includes(soc.snapshot.cases[i].incident_id));
  assert.ok(html.includes('Ask the AI analyst'));
  assert.ok(html.includes('soc-ai-form'));
  assert.ok(!/\b(?:NaN|undefined|Infinity)\b/.test(html));
  assert.equal(call(soc,'extra.canExport("soc")'),false);
}
console.log(`Passed all three AI-analyst shells and source totals, combined filters, RFM coverage, 99 fraud thresholds, six verifier exports, ${rendered} historical dashboard views and all eight live-view shells.`);
