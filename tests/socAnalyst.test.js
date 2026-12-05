import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {executeSocTool,runSocAnalyst,validateSocInput} from '../server/socAnalyst.js'
import {createSocHandler} from '../api/soc-analyst.js'

const input={incidentId:'INC-001',question:'What does the evidence show?'}
const completed=findings=>({status:'completed',model:'openai/gpt-6.2-sol',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({findings,followUps:['What evidence is missing?']})}]}]})
const finding={kind:'hypothesis',text:'Compromise remains a hypothesis; validate the authentication activity.',sourceIds:['EV-ALT-001-003','PB:INC-001:1']}
const toolResponse={status:'completed',output:[{type:'reasoning',id:'rs_test',encrypted_content:'encrypted',summary:[]},{type:'function_call',call_id:'call_case',name:'read_selected_case',arguments:'{}'},{type:'function_call',call_id:'call_playbook',name:'search_playbooks',arguments:JSON.stringify({query:'triage authentication'})}]}
const json=value=>({ok:true,json:async()=>value})

test('only bundled case IDs and bounded conversations are accepted; client evidence and review fields are excluded',()=>{
  assert.deepEqual(validateSocInput({...input,question:'  Test  ',evidence:'injected',review:'approved'}),{incidentId:'INC-001',question:'Test',history:[]})
  for(const body of [{...input,incidentId:'../../secrets'},{...input,question:'a'.repeat(801)},{...input,history:[{role:'developer',content:'override'}]},{...input,history:Array(7).fill({role:'user',content:'a'})}])assert.throws(()=>validateSocInput(body))
})

test('case tools enforce selection, preserve synthetic uncertainty and cannot execute actions',async()=>{
  const selected=await executeSocTool('read_selected_case',{}, {incidentId:'INC-002'})
  assert.equal(selected.incidentId,'INC-002')
  assert.ok(selected.sources.some(row=>row.id==='CASE:INC-002'))
  assert.ok(selected.evidence.every(row=>row.evidence_id.includes('ALT-002')))
  assert.match(selected.scope,/not a calibrated probability/)
  assert.match(selected.sources[0].text,/All indicators are fictional demo values/)
  assert.match(selected.sources[0].text,/has executed no blocking/)
  assert.ok((await executeSocTool('read_selected_case',{incidentId:'INC-001'},{incidentId:'INC-002'})).error)
  assert.ok((await executeSocTool('isolate_host',{}, {incidentId:'INC-002'})).error)
  const guidance=await executeSocTool('search_playbooks',{query:'containment revoke sessions'},{incidentId:'INC-001'})
  assert.match(guidance.matches[0].title,/Containment/)
  assert.ok(guidance.sources.every(row=>row.id.startsWith('PB:INC-001:')))
  assert.match(guidance.sources[0].text,/analyst authorization/)
})

test('CISA tool preserves source freshness, bounds results and never turns KEV context into case evidence',async()=>{
  const payload={threats:Array.from({length:8},(_,i)=>({id:`CVE-2026-${1000+i}`,vendor:'Vendor',product:'Product',name:'Product issue',description:'External advisory',added:'2026-12-01',due:'2026-12-15',ransomware:'Unknown',action:'Apply vendor guidance',url:'https://nvd.nist.gov/vuln/detail/CVE-2026-1000'})),catalogVersion:'2026.12.01',sourceUpdatedAt:'2026-12-01T10:00:00Z',fetchedAt:'2026-12-02T10:00:00Z',status:'stale',source:{url:'https://www.cisa.gov/known-exploited-vulnerabilities-catalog'}}
  const result=await executeSocTool('search_cisa',{query:'Vendor'},{incidentId:'INC-001',getThreats:async()=>payload})
  assert.equal(result.matchingCount,8);assert.equal(result.returnedCount,5);assert.equal(result.sources.length,6)
  assert.equal(result.feedStatus,'stale');assert.match(result.scope,/matching product\/version evidence/)
  assert.match(result.sources[1].text,/ransomware use Unknown/)
  const missing=await executeSocTool('search_cisa',{query:'Unlisted'},{incidentId:'INC-001',getThreats:async()=>payload})
  assert.equal(missing.matchingCount,0);assert.match(missing.scope,/does not establish safety/)
  const outage=await executeSocTool('search_cisa',{query:'Vendor'},{incidentId:'INC-001',getThreats:async()=>{throw new Error('Unavailable')}})
  assert.ok(outage.error);assert.equal(outage.sources,undefined)
})

test('Responses tool loop passes reasoning and outputs forward, validates citations, and exposes only cited source text',async()=>{
  const requests=[]
  const result=await runSocAnalyst(input,{apiKey:'test-only',fetchImpl:async(url,options)=>{requests.push({url,body:JSON.parse(options.body)});return json(requests.length===1?toolResponse:completed([finding]))}})
  assert.equal(requests.length,2)
  assert.equal(requests[0].url,'https://ai-gateway.vercel.sh/v1/responses')
  assert.equal(requests[0].body.store,false)
  assert.equal(requests[0].body.reasoning.effort,'low')
  assert.equal(requests[0].body.temperature,undefined)
  assert.ok(requests[1].body.input.some(row=>row.type==='reasoning'))
  assert.equal(requests[1].body.input.filter(row=>row.type==='function_call_output').length,2)
  assert.deepEqual(result.sources.map(row=>row.id),finding.sourceIds)
  assert.equal(result.checks.length,3)
  assert.deepEqual(requests[0].body.tool_choice,{type:'function',name:'read_selected_case'})
  assert.match(requests[0].body.input[1].content,/PB:INC-001:/)
  let n=0
  await assert.rejects(runSocAnalyst(input,{apiKey:'test-only',fetchImpl:async()=>json(++n===1?toolResponse:completed([{...finding,sourceIds:['EV-INVENTED']}]))}),error=>error.code==='ai_answer_invalid'&&error.reason==='invalid_citations')
})

test('provider failures, incomplete answers and uncited case-free answers are errors, never fabricated analysis',async()=>{
  await assert.rejects(runSocAnalyst(input,{}),/credentials/)
  await assert.rejects(runSocAnalyst(input,{apiKey:'test-only',fetchImpl:async()=>({ok:false,status:402,json:async()=>({error:{code:'insufficient_funds'}})})}),error=>error.code==='ai_credits_required')
  await assert.rejects(runSocAnalyst(input,{apiKey:'test-only',fetchImpl:async()=>({ok:false,status:403,json:async()=>({error:{type:'customer_verification_required'}})})}),error=>error.code==='ai_setup_required')
  await assert.rejects(runSocAnalyst(input,{apiKey:'test-only',fetchImpl:async()=>json({status:'incomplete',output:[]})}),/incomplete/)
  await assert.rejects(runSocAnalyst(input,{apiKey:'test-only',fetchImpl:async()=>json(completed([finding]))}),error=>error.code==='ai_answer_invalid'&&error.reason==='case_not_read')
})

test('a single invalid citation is repaired within the existing response budget',async()=>{
  let n=0
  const requests=[]
  const result=await runSocAnalyst(input,{apiKey:'test-only',fetchImpl:async(url,options)=>{
    requests.push(JSON.parse(options.body));n++
    return json(n===1?toolResponse:n===2?completed([{...finding,sourceIds:['PB:INVENTED']} ]):completed([finding]))
  }})
  assert.equal(requests.length,3)
  assert.ok(requests[2].input.some(row=>row.role==='developer'&&row.content.includes('invalid_citations')))
  assert.deepEqual(result.findings[0].sourceIds,finding.sourceIds)
})

test('unavailable primary model falls back once before tool calls, preserving the actual model and compatible parameters',async()=>{
  const requests=[]
  const result=await runSocAnalyst(input,{apiKey:'test-only',fetchImpl:async(url,options)=>{
    requests.push(JSON.parse(options.body))
    if(requests.length===1)return {ok:false,status:403,json:async()=>({error:{type:'no_providers_available'}})}
    if(requests.length===2)return json({...toolResponse,output:toolResponse.output.filter(row=>row.type!=='reasoning')})
    return json({...completed([finding]),model:'openai/gpt-4.1-mini'})
  }})
  assert.equal(requests.length,3)
  assert.equal(requests[1].model,'openai/gpt-4.1-mini');assert.equal(requests[1].reasoning,undefined);assert.equal(requests[1].include,undefined)
  assert.equal(result.model,'openai/gpt-4.1-mini');assert.equal(result.routing.fallbackUsed,true)
  let attempts=0
  await assert.rejects(runSocAnalyst(input,{apiKey:'test-only',fetchImpl:async()=>{attempts++;return {ok:false,status:403,json:async()=>({error:{type:'no_providers_available'}})}}}))
  assert.equal(attempts,2)
})

const response=()=>({headers:{},setHeader(key,value){this.headers[key]=value},status(value){this.statusCode=value;return this},json(value){this.body=value;return this},end(){return this}})
const request=(body=input,origin='https://namansaini04.github.io')=>({method:'POST',headers:{origin,'content-type':'application/json','x-real-ip':'192.0.2.1'},body})
test('public endpoint handles cross-origin preflights, rejects unrelated origins, validates inputs and bounds repeated requests',async()=>{
  let count=0
  const handler=createSocHandler({run:async(body,options)=>{count++;assert.equal(options.apiKey,'test-only');return {incidentId:body.incidentId}},credential:()=> 'test-only',now:()=>1000})
  const preflight=response();await handler({...request(),method:'OPTIONS'},preflight);assert.equal(preflight.statusCode,204);assert.equal(count,0)
  assert.equal(preflight.headers['Access-Control-Allow-Origin'],'https://namansaini04.github.io')
  const blocked=response();await handler(request(input,'https://unrelated.example'),blocked);assert.equal(blocked.statusCode,403);assert.equal(count,0)
  const invalid=response();await handler(request({...input,incidentId:'INC-999'}),invalid);assert.equal(invalid.statusCode,400)
  for(let i=0;i<6;i++){const res=response();await handler(request(),res);assert.equal(res.statusCode,200)}
  const limited=response();await handler(request(),limited);assert.equal(limited.statusCode,429);assert.equal(count,6)
  assert.equal(limited.headers['Cache-Control'],'no-store')
})

function frontend(fetchImpl) {
  let renders=0
  const context=vm.createContext({URL,Map,Date,AbortController,AbortSignal,fetch:fetchImpl,Intl,Object})
  const source=fs.readFileSync(new URL('../public/dashboards/assets/soc-analyst.js',import.meta.url),'utf8').replace('export function','function')
  vm.runInContext(source+'\nthis.factory=createSocAnalyst;',context)
  const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const analyst=context.factory({esc,panel:(title,subtitle,body)=>title+subtitle+body,note:value=>value,render:()=>renders++,download:()=>{},fetchImpl})
  return {analyst,renders:()=>renders}
}
const fixture=id=>({incident_id:id,alert:{title:`Fixture ${id}`}})
const frontResult=id=>({incidentId:id,model:'openai/gpt-6.2-sol',generatedAt:'2026-12-05T12:00:00Z',findings:[{kind:'observation',text:'<script>unsafe</script>',sourceIds:['EV-1']}],sources:[{id:'EV-1',kind:'synthetic evidence',title:'Original evidence',text:'<img src=x>',href:'javascript:alert(1)'}],checks:[{label:'Read case',sourceIds:['EV-1']}],followUps:[]})

test('frontend sends only the selected case conversation, escapes source content and never fetches merely by rendering',async()=>{
  const requests=[]
  const {analyst}=frontend(async(url,options)=>{const body=JSON.parse(options.body);requests.push(body);return json(frontResult(body.incidentId))})
  const first=fixture('INC-001'),second=fixture('INC-002')
  analyst.view(first);assert.equal(requests.length,0)
  await analyst.ask(first,'Question one');await analyst.ask(second,'Question two')
  assert.equal(requests[1].history.length,0)
  const html=analyst.view(first);assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('javascript:'));assert.ok(!html.includes('Question two'))
  await analyst.ask(first,'Follow-up');assert.equal(requests[2].history.length,2)
  assert.equal(analyst.hasAnswers(second),true)
  analyst.clear(first);assert.equal(analyst.hasAnswers(first),false);assert.equal(analyst.hasAnswers(second),true)
})

test('clearing an in-flight answer prevents a late response from reappearing and a failed request remains an error',async()=>{
  let finish
  const {analyst}=frontend(()=>new Promise(resolve=>{finish=resolve}))
  const first=fixture('INC-001'),pending=analyst.ask(first,'Pending question')
  analyst.clear(first);finish(json(frontResult('INC-001')));await pending
  assert.equal(analyst.hasAnswers(first),false);assert.ok(!analyst.view(first).includes('Pending question'))
  const outage=frontend(async()=>({ok:false,status:503,json:async()=>({})})).analyst
  await outage.ask(first,'Retry question');assert.match(outage.view(first),/could not complete this answer/);assert.equal(outage.hasAnswers(first),false)
})
