import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyRole, titleLevel, normalizeJobs, normalizeAirports, createLiveDashboardService } from '../server/liveDashboard.js'
import { createLiveDashboardHandler } from '../api/live-dashboard.js'
import { createLiveDashboards } from '../public/dashboards/assets/live.js'

const board = { company:'Example', provider:'greenhouse', slug:'example' }
const job = { id:1, title:'Graduate Data Engineer', location:{name:'London, UK'}, absolute_url:'https://example.com/jobs/1', updated_at:'2026-12-01T12:00:00Z' }
const json = (data, status=200) => new Response(JSON.stringify(data), {status,headers:{'content-type':'application/json'}})

test('public job records preserve source dates, visibility, locations and safe source links', () => {
  const result = normalizeJobs({jobs:[job,{...job,id:2,title:'Senior ML Engineer',absolute_url:'javascript:alert(1)'},{...job,title:'Account Executive'}]},board)
  assert.equal(result.totalPublished,3)
  assert.equal(result.jobs.length,1)
  assert.equal(result.jobs[0].role,'Data Engineer')
  assert.equal(result.jobs[0].publishedAt,null)
  assert.equal(result.jobs[0].updatedAt,'2026-12-01T12:00:00.000Z')
  assert.deepEqual(result.jobs[0].countries,['GB'])
  assert.equal(titleLevel('Senior Data Engineer - Graduate Platform'),'senior')
  assert.equal(classifyRole('Machine Learning Engineer'),'ML Engineer')
  assert.equal(classifyRole('AI Engineer'),'AI Engineer')
  const ashby = normalizeJobs({jobs:[{title:'AI Engineer',isListed:false,jobUrl:'https://example.com/hidden'},{id:'a',title:'Junior Data Analyst',isListed:true,jobUrl:'https://example.com/a',location:'Berlin',publishedAt:'2026-12-01',secondaryLocations:[{location:'Dubai',address:{addressCountry:'ARE'}}]}]},{...board,provider:'ashby'})
  assert.equal(ashby.jobs.length,1)
  assert.deepEqual(ashby.jobs[0].countries,['DE','AE'])
  assert.throws(()=>normalizeJobs({error:'rate limited'},board))
})

test('FAA operating restrictions retain their scope and are not labelled blanket airport closures', () => {
  const rows = normalizeAirports([{airportId:'HNL',airportLongName:'Honolulu',freeForm:{id:'1',simpleText:'Closed to F-35 VTOL only',startTime:'2026-12-01',endTime:'2026-12-06'},groundDelay:{id:'2',reason:'Weather',updatedAt:'2026-12-05T09:00:00Z'}}])
  assert.equal(rows.length,2)
  assert.equal(rows.find(row=>row.id==='1').type,'Operating restriction')
  assert.equal(rows.find(row=>row.id==='1').notice,'Closed to F-35 VTOL only')
  assert.equal(rows.find(row=>row.id==='2').type,'Ground delay program')
  assert.equal(rows.find(row=>row.id==='2').startsAt,null)
  assert.deepEqual(normalizeAirports([]),[])
  assert.throws(()=>normalizeAirports({error:'unavailable'}))
})

test('concurrent requests share one collection, cache until expiry, and expose partial source coverage', async () => {
  let calls=0, clock=Date.parse('2026-12-05T09:00:00Z')
  const service=createLiveDashboardService({boards:[board,{...board,slug:'failed',company:'Unavailable Employer'}],now:()=>clock,fetchImpl:async url=>{calls++;return url.includes('failed')?json({},503):json({jobs:[job]})}})
  const [a,b]=await Promise.all([service.get('jobs'),service.get('jobs')])
  assert.deepEqual(a,b)
  assert.equal(calls,2)
  assert.equal(a.status,'partial')
  assert.equal(a.sources.filter(source=>source.status==='unavailable').length,1)
  await service.get('jobs');assert.equal(calls,2)
  clock+=121_000
  await service.get('jobs');assert.equal(calls,4)
  await assert.rejects(service.get('https://arbitrary.example'))
})

test('failed refresh retains the original check time and marks stale results; a cold failure is an error', async () => {
  let fail=false,clock=Date.parse('2026-12-05T09:00:00Z')
  const service=createLiveDashboardService({boards:[board],now:()=>clock,fetchImpl:async()=>fail?json({},503):json({jobs:[job]})})
  const first=await service.get('jobs')
  clock+=901_000;fail=true
  const stale=await service.get('jobs')
  assert.equal(stale.status,'stale')
  assert.equal(stale.fetchedAt,first.fetchedAt)
  assert.ok(stale.lastAttemptAt>first.fetchedAt)
  await assert.rejects(createLiveDashboardService({boards:[board],fetchImpl:async()=>json({},503)}).get('jobs'))
})

function response() {return {headers:{},setHeader(key,value){this.headers[key]=value},status(code){this.statusCode=code;return this},json(value){this.data=value;return this},end(){return this}}}
test('public relay allows only configured feeds and GET/HEAD, provides CORS and never turns an outage into empty live data', async () => {
  let calls=0
  const handler=createLiveDashboardHandler({get:async kind=>{calls++;if(kind==='airline')throw Error('private upstream diagnostic');return{kind,refreshAfterSeconds:900,jobs:[]}}})
  for(const [req,code] of [[{method:'POST',query:{kind:'jobs'}},405],[{method:'GET',query:{kind:'https://evil.example'}},400],[{method:'GET',query:{kind:'jobs'}},200],[{method:'GET',query:{kind:'airline'}},503]]){
    const res=response();await handler(req,res);assert.equal(res.statusCode,code);assert.equal(res.headers['Access-Control-Allow-Origin'],'*')
    assert.ok(!JSON.stringify(res.data).includes('private upstream diagnostic'))
    if(code===503){assert.equal(res.data.status,'unavailable');assert.equal(res.data.notices,undefined)}
  }
  assert.equal(calls,2)
})

const escape = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function ui(fetchImpl) {
  const state={tab:'live'};let exported
  const view=createLiveDashboards({state,esc:escape,num:String,metrics:items=>JSON.stringify(items),panel:(_title,_copy,body)=>body,note:body=>body,field:()=>'',download:(name,body)=>{exported={name,body}},csv:rows=>rows.map(row=>row.join(',')).join('\n'),render:()=>{},fetchImpl})
  return {state,view,exported:()=>exported}
}
test('live filters and CSV exports share the same selection and external text/links are escaped', async () => {
  const rows=[
    {id:'1',company:'A',title:'=SUM(1,1) <script>alert(1)</script>',role:'Data Engineer',location:'London',countries:['GB'],titleLevel:'early-career',url:'https://example.com/1',provider:'greenhouse'},
    {id:'2',company:'B',title:'Senior Data Engineer',role:'Data Engineer',location:'Berlin',countries:['DE'],titleLevel:'senior',url:'javascript:alert(1)',provider:'ashby'},
  ]
  const app=ui(async()=>json({kind:'jobs',status:'partial',fetchedAt:new Date().toISOString(),refreshAfterSeconds:900,jobs:rows,sources:[{company:'A',status:'ok',matched:1},{company:'B',status:'unavailable'}],coverage:'Tracked boards'}))
  await app.view.load('jobs')
  assert.equal(app.view.filteredJobs().length,1)
  assert.ok(app.view.view('jobs').includes('&lt;script&gt;'))
  assert.ok(!app.view.view('jobs').includes('<script>'))
  app.view.exportCurrent('jobs')
  assert.ok(app.exported().body.includes("'=SUM"))
  assert.ok(!app.exported().body.includes('Senior Data Engineer'))
  app.state.liveCountry='all'
  assert.equal(app.view.filteredJobs().length,2)
  assert.ok(!app.view.view('jobs').includes('href="javascript:'))
  app.state.liveLevel='early-career'
  assert.equal(app.view.filteredJobs().length,1)
  app.state.liveQuery='no-match'
  assert.equal(app.view.filteredJobs().length,0)
  assert.ok(app.view.view('jobs').includes('No current vacancies match'))
})

test('client refresh failure keeps prior data visibly stale and FAA exports preserve original notices', async () => {
  let fail=false
  const app=ui(async()=>fail?json({},503):json({kind:'airline',status:'ok',fetchedAt:new Date().toISOString(),refreshAfterSeconds:120,notices:[{id:'1',airport:'HNL',airportName:'Honolulu',type:'Operating restriction',notice:'Specific aircraft only',startsAt:null,endsAt:null,updatedAt:null}]}))
  await app.view.load('airline')
  app.state.liveAirport='HNL'
  assert.equal(app.view.filteredNotices().length,1)
  fail=true;await app.view.load('airline')
  assert.ok(app.view.view('airline').includes('Refresh unavailable'))
  assert.ok(app.view.view('airline').includes('Specific aircraft only'))
  app.view.exportCurrent('airline')
  assert.ok(app.exported().body.includes('Specific aircraft only'))
  app.state.liveType='Ground stop'
  assert.equal(app.view.filteredNotices().length,0)
})
