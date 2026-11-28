import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../public/dashboards/assets/dashboard.js', import.meta.url), 'utf8')
  .replaceAll('import.meta.url', '"https://example.com/assets/dashboard.js"')
  .replace(/init\(\);\s*$/, '');
const read = key => JSON.parse(fs.readFileSync(new URL(`../public/dashboards/data/${key}.json`, import.meta.url)));
const load = page => {
  const context = vm.createContext({document: {body: {dataset: {page, root: '../'}}, querySelector: () => null}, console, Intl, URL, Set, Map});
  vm.runInContext(source, context);
  context.snapshot = read(page);
  vm.runInContext('data = snapshot; if (page === "sales") salesRows = data.rows.map(row => Object.fromEntries(data.columns.map((key, i) => [key, row[i]])));', context);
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
};
let rendered = 0;
for (const [page, tabs] of Object.entries(views)) {
  const context = load(page);
  const variants = page==='postmortem' ? 6 : page==='intrusion' ? 2 : 1;
  for (let i=0; i<variants; i++) {
    if (page==='postmortem') call(context, `state.incident="${i}"`);
    if (page==='intrusion') call(context, `state.dataset="${i?'UNSW-NB15':'CICIDS2017'}"`);
    for (const tab of tabs) {
      call(context, `state.tab="${tab}"`);
      const html = call(context, `${page}View()`);
      assert.ok(!/\b(?:NaN|undefined|Infinity)\b/.test(html), `${page}/${tab} contains an invalid value`);
      assert.ok(html.includes('role="tabpanel"'), `${page}/${tab} is missing its panel`);
      rendered++;
    }
  }
}
console.log(`Passed source totals, combined filters, RFM coverage, 99 fraud thresholds, six verifier exports and ${rendered} rendered dashboard views.`);
