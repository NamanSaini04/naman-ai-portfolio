export function createSocAnalyst({esc,panel,note,render,download,fetchImpl=fetch}) {
  const conversations=new Map()
  const entryFor=id=>{if(!conversations.has(id))conversations.set(id,{messages:[],loading:false,error:'',draft:'',version:0});return conversations.get(id)}
  const labels={observation:'Observed in the fixture',hypothesis:'Hypothesis',gap:'Evidence gap / next check',recommendation:'Proposed action · review required',context:'Public context'}
  const safeHref=value=>{try{const url=new URL(value);return url.protocol==='https:'&&['github.com','www.cisa.gov','nvd.nist.gov'].includes(url.hostname)&&!url.username&&!url.password?url.href:null}catch{return null}}
  const sourceView=source=>`<details class="soc-ai-source"><summary>${esc(source.id)} · ${esc(source.kind)}</summary><p class="soc-ai-source-title">${esc(source.title)}</p><pre>${esc(source.text)}</pre>${safeHref(source.href)?`<a href="${esc(safeHref(source.href))}" target="_blank" rel="noopener noreferrer">Open source document</a>`:''}</details>`
  function answerView(result) {
    const sourceMap=new Map(result.sources.map(row=>[row.id,row]))
    return `<article class="soc-ai-answer"><div class="soc-ai-answer-head"><h3>AI analyst</h3><span>${esc(result.model.replace(/^openai\//,''))}</span></div>${result.findings.map(finding=>`<section class="soc-ai-finding" data-kind="${esc(finding.kind)}"><p class="soc-ai-kind">${esc(labels[finding.kind])}</p><p>${esc(finding.text)}</p><div class="soc-ai-citations">${finding.sourceIds.map(id=>sourceView(sourceMap.get(id))).join('')}</div></section>`).join('')}<details class="soc-ai-checks"><summary>Evidence checks for this answer</summary><ul>${result.checks.map(check=>`<li>${esc(check.label)} · ${check.sourceIds.length} source records</li>`).join('')}</ul><p>Generated ${esc(new Date(result.generatedAt).toLocaleString('en-GB',{timeZone:'UTC'}))} UTC. Citations identify the retrieved sources; review whether they support each finding.</p></details></article>`
  }
  function view(item) {
    const entry=entryFor(item.incident_id),last=entry.messages.filter(row=>row.result).at(-1)?.result
    const prompts=last?.followUps?.length?last.followUps:['What does the evidence show, and what remains uncertain?','What should an analyst check next?','Draft containment recommendations using the playbook.']
    return note('SYNTHETIC CASE · The AI analyst reads the selected saved investigation and playbook. It drafts analysis for human review and performs no operational actions.')
      +panel('Ask the AI analyst',`${item.incident_id} · ${item.alert.title}`,`<div class="soc-ai-intro"><p>Ask about evidence, uncertainty or proposed next steps. Expand the citations to inspect the original records. For public vulnerability context, name a product or CVE.</p><p class="soc-ai-privacy">Questions are sent to the AI service. Use the bundled demo details; keep confidential information out of this public demo. Each case has its own conversation in this tab.</p></div><div class="soc-ai-conversation" aria-label="Conversation for ${esc(item.incident_id)}">${entry.messages.map(message=>message.role==='user'?`<article class="soc-ai-question"><h3>You</h3><p>${esc(message.content)}</p></article>`:answerView(message.result)).join('')}</div><p class="soc-ai-status" role="status">${entry.loading?'Reading evidence and preparing a cited answer…':esc(entry.error)}</p><div class="soc-ai-prompts" aria-label="Suggested questions">${prompts.map(prompt=>`<button class="button" type="button" data-soc-prompt="${esc(prompt)}" ${entry.loading?'disabled':''}>${esc(prompt)}</button>`).join('')}</div><form id="soc-ai-form"><label for="soc-ai-question">Your question about ${esc(item.incident_id)}</label><textarea id="soc-ai-question" name="question" rows="3" maxlength="800" required placeholder="For example: Does the successful login prove the account was compromised?" ${entry.loading?'disabled':''}>${esc(entry.draft)}</textarea><div class="soc-ai-controls"><button class="button primary" type="submit" ${entry.loading?'disabled':''}>${entry.loading?'Preparing answer…':'Ask AI analyst'}</button><button class="button quiet" type="button" data-soc-clear>Clear this conversation</button><span>Up to 800 characters</span></div></form>`)
  }
  function validateResult(result,id) {
    if(result.incidentId!==id||!Array.isArray(result.sources)||!Array.isArray(result.findings)||!result.findings.length||result.findings.length>6||!Array.isArray(result.checks)||typeof result.model!=='string'||!Number.isFinite(Date.parse(result.generatedAt)))throw new Error('Invalid AI answer')
    const sources=new Map(result.sources.map(source=>[source.id,source]))
    if(result.sources.some(source=>typeof source.id!=='string'||typeof source.text!=='string'||typeof source.title!=='string'||typeof source.kind!=='string'))throw new Error('Invalid AI sources')
    if(result.findings.some(row=>!Object.hasOwn(labels,row.kind)||typeof row.text!=='string'||!Array.isArray(row.sourceIds)||!row.sourceIds.length||row.sourceIds.some(id=>!sources.has(id))))throw new Error('Answer lacks cited evidence')
    if(result.checks.some(row=>typeof row.label!=='string'||!Array.isArray(row.sourceIds)))throw new Error('Invalid evidence checks')
    result.followUps=(Array.isArray(result.followUps)?result.followUps:[]).filter(value=>typeof value==='string'&&value.length<=160).slice(0,3)
    return result
  }
  async function ask(item,question) {
    const entry=entryFor(item.incident_id)
    question=question.trim()
    if(entry.loading||!question||question.length>800)return
    const history=entry.messages.slice(-6).map(row=>({role:row.role,content:(row.role==='user'?row.content:row.result.findings.map(finding=>finding.text).join('\n')).slice(0,1400)}))
    const version=++entry.version
    entry.controller=new AbortController()
    entry.loading=true;entry.error='';entry.draft=''
    entry.messages.push({role:'user',content:question});render()
    try {
      const response=await fetchImpl('https://naman-saini.com/api/soc-analyst',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({incidentId:item.incident_id,question,history}),signal:AbortSignal.any([entry.controller.signal,AbortSignal.timeout(80000)])})
      if(!response.ok){const detail=await response.json().catch(()=>({}));throw Object.assign(new Error('AI unavailable'),{status:response.status,code:detail.code})}
      const result=validateResult(await response.json(),item.incident_id)
      if(entry.version!==version)return
      entry.messages.push({role:'assistant',result})
    }catch(error){if(entry.version!==version)return;entry.error=error.code==='ai_setup_required'?'The AI analyst is awaiting activation. The saved investigations and live threat intelligence remain available.':error.status===429?'The AI analyst is busy. Wait a minute, then try again.':'The AI analyst could not complete this answer. Your saved evidence is still available. Try again shortly.';entry.draft=question;entry.messages.pop()}
    finally{if(entry.version===version){entry.loading=false;render()}}
  }
  function clear(item){const entry=entryFor(item.incident_id);entry.version++;entry.controller?.abort();entry.messages=[];entry.loading=false;entry.error='';entry.draft='';render()}
  function bind(item) {
    const form=document.getElementById('soc-ai-form')
    if(!form)return
    form.addEventListener('submit',event=>{event.preventDefault();void ask(item,String(new FormData(form).get('question')||''))})
    document.getElementById('soc-ai-question')?.addEventListener('input',event=>{entryFor(item.incident_id).draft=event.target.value})
    document.querySelectorAll('[data-soc-prompt]').forEach(button=>button.addEventListener('click',()=>{void ask(item,button.dataset.socPrompt)}))
    document.querySelector('[data-soc-clear]')?.addEventListener('click',()=>clear(item))
  }
  function exportConversation(item){const entry=entryFor(item.incident_id);if(!entry.messages.some(row=>row.result))return;download(`${item.incident_id}-ai-analysis.json`,JSON.stringify({incidentId:item.incident_id,scope:'AI-generated analysis of a bundled synthetic case. No operational action or approval was executed.',messages:entry.messages},null,2),'application/json')}
  return {view,bind,ask,clear,exportConversation,hasAnswers:item=>entryFor(item.incident_id).messages.some(row=>row.result)}
}
