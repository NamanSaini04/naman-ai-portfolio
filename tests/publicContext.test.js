import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeThreats, normalizeComplaints, normalizeRates } from '../server/publicContext.js'
import { createLiveDashboardService } from '../server/liveDashboard.js'
import { createLiveDashboards } from '../public/dashboards/assets/live.js'

const today=new Date().toISOString().slice(0,10)
const kev={catalogVersion:'test-version',dateReleased:today+'T12:00:00Z',vulnerabilities:[{cveID:'CVE-2026-12345',vendorProject:'Vendor',product:'Product',vulnerabilityName:'<script>alert(1)</script>',dateAdded:today,shortDescription:'Exploited vulnerability',requiredAction:'=HYPERLINK("https://example.com")',dueDate:today,knownRansomwareCampaignUse:'Unknown',cwes:['CWE-20']}]}
const complaint={complaint_id:'1234',date_received:today+'T10:00:00Z',company:'Example',product:'Credit reporting',issue:'Fraud alert',sub_issue:'Freeze',company_response:'Closed with explanation',complaint_what_happened:'PRIVATE_NARRATIVE',zip_code:'PRIVATE_ZIP',consumer_name:'PRIVATE_NAME'}
const complaintPayload={timed_out:false,hits:{total:{value:500,relation:'gte'},hits:[{_source:complaint}]}}
const ratePayload=[{base:'USD',quote:'EUR',date:today,rate:0.9,providers:[{key:'A',date:today,rate:0.9},{key:'B',date:'2026-01-01',rate:99,excluded:true}]},{base:'USD',quote:'AED',date:today,rate:3.6725,providers:[{key:'X',date:today,rate:3.7,excluded:true}]}]
const json=(value,status=200)=>new Response(JSON.stringify(value),{status})

test('CISA records preserve unknown ransomware status and source dates without manufacturing model results',()=>{
  const result=normalizeThreats(kev)
  assert.equal(result.threats[0].ransomware,'Unknown')
  assert.equal(result.threats[0].added,today)
  assert.equal(result.catalogVersion,'test-version')
  assert.equal(result.threats[0].url,'https://nvd.nist.gov/vuln/detail/CVE-2026-12345')
  assert.throws(()=>normalizeThreats({...kev,vulnerabilities:[{...kev.vulnerabilities[0],cveID:'javascript:alert(1)'}]}))
  assert.throws(()=>normalizeThreats({error:'denied'}))
})

test('complaint relay publishes only allowlisted metadata, retaining sample and allegation scope',()=>{
  const result=normalizeComplaints(complaintPayload)
  const serialized=JSON.stringify(result)
  assert.ok(!serialized.includes('PRIVATE_'))
  assert.equal(result.complaints[0].id,'1234')
  assert.equal(result.totalRelation,'gte')
  assert.equal(result.sampleLimit,100)
  assert.equal(result.query,'fraud')
  assert.throws(()=>normalizeComplaints({...complaintPayload,timed_out:true}))
})

test('reference rates retain observation dates and distinguish excluded providers and pegged references',()=>{
  const result=normalizeRates(ratePayload)
  const eur=result.rates.find(row=>row.quote==='EUR'),aed=result.rates.find(row=>row.quote==='AED')
  assert.equal(eur.rate,0.9)
  assert.equal(eur.providerCount,1)
  assert.deepEqual(eur.observationDates,[today])
  assert.equal(aed.providerCount,0)
  assert.ok(aed.basis.includes('pegged'))
  assert.throws(()=>normalizeRates([{base:'USD',quote:'EUR',date:today,rate:Infinity}]))
  assert.throws(()=>normalizeRates([]))
})

test('official CISA mirror is used on a failed primary feed; new feed types use bounded fixed sources',async()=>{
  const urls=[]
  const service=createLiveDashboardService({fetchImpl:async url=>{
    urls.push(url)
    if(url.startsWith('https://www.cisa.gov/'))return json({},403)
    if(url.startsWith('https://raw.githubusercontent.com/cisagov/'))return json(kev)
    if(url.startsWith('https://www.consumerfinance.gov/'))return json(complaintPayload)
    if(url.startsWith('https://api.frankfurter.dev/'))return json(ratePayload)
    throw Error('Unexpected source')
  }})
  const threats=await service.get('threats')
  assert.equal(threats.source.delivery,'CISA-maintained GitHub mirror')
  assert.equal(threats.refreshAfterSeconds,3600)
  assert.equal((await service.get('complaints')).complaints.length,1)
  assert.equal((await service.get('rates')).rates.length,2)
  assert.equal(urls.length,4)
  await service.get('threats');assert.equal(urls.length,4)
  assert.ok(urls.find(url=>url.includes('consumerfinance.gov')).includes('size=100'))
})

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function ui(payloads) {
  const state={tab:'live'};let exported
  const live=createLiveDashboards({state,esc,num:String,metrics:rows=>JSON.stringify(rows),panel:(_title,_copy,body)=>body,note:text=>text,field:()=>'',csv:rows=>rows.map(row=>row.join(',')).join('\n'),download:(name,body)=>{exported={name,body}},render:()=>{},fetchImpl:async url=>json({...payloads[new URL(url).searchParams.get('kind')],fetchedAt:new Date().toISOString(),refreshAfterSeconds:3600})})
  return{state,live,exported:()=>exported}
}
test('threat context filters and exports agree, escapes source text and preserves unknown ransomware status',async()=>{
  const app=ui({threats:{kind:'threats',status:'ok',...normalizeThreats(kev),source:{name:'CISA',url:'https://www.cisa.gov/'}}})
  await app.live.load('threats')
  assert.equal(app.live.context.threats().length,1)
  const html=app.live.view('threats')
  assert.ok(html.includes('&lt;script&gt;'))
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('external intelligence'))
  app.live.exportCurrent('threats');assert.ok(app.exported().body.includes("'=HYPERLINK"))
  app.state.liveRansomware='Known';assert.equal(app.live.context.threats().length,0)
  app.state.liveRansomware='Unknown';assert.equal(app.live.context.threats().length,1)
  app.state.liveThreatQuery='not-a-match';assert.equal(app.live.context.threats().length,0)
})
test('complaint context is explicitly allegations and the reference converter never changes historical data',async()=>{
  const app=ui({complaints:{kind:'complaints',status:'ok',...normalizeComplaints(complaintPayload),source:{name:'CFPB',url:'https://www.consumerfinance.gov/'}},rates:{kind:'rates',status:'ok',...normalizeRates(ratePayload),source:{name:'Frankfurter',url:'https://frankfurter.dev/'}}})
  await app.live.load('complaints')
  assert.ok(app.live.view('complaints').includes('allegations'))
  assert.ok(!app.live.view('complaints').includes('PRIVATE_'))
  app.state.liveComplaintQuery='Example';assert.equal(app.live.context.complaints().length,1)
  app.state.liveProduct='Mortgage';assert.equal(app.live.context.complaints().length,0)
  await app.live.load('rates')
  app.state.liveFxAmount=100;app.state.liveFxQuote='EUR'
  assert.ok(app.live.view('rates').includes('€90.00'))
  assert.ok(app.live.view('rates').includes('historical Superstore'))
  app.live.exportCurrent('rates');assert.ok(app.exported().body.includes('100,90'))
  app.state.liveFxAmount=-1;assert.ok(app.live.view('rates').includes('Invalid amount'))
})
