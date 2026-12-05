import { createHash } from 'node:crypto'
import { runSocAnalyst, validateSocInput } from '../server/socAnalyst.js'

export function createSocHandler({run=runSocAnalyst,now=Date.now,credential=()=>process.env.AI_GATEWAY_API_KEY,model=()=>process.env.SOC_ANALYST_MODEL||'openai/gpt-6.2-sol'}={}) {
  const clients=new Map()
  let active=0,hourStart=now(),hourRequests=0
  return async function handler(req,res) {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Vary','Origin')
    const origin=req.headers.origin
    const allowed=new Set(['https://naman-saini.com','https://www.naman-saini.com','https://namansaini04.github.io'])
    if(process.env.VERCEL_URL)allowed.add(`https://${process.env.VERCEL_URL}`)
    if(origin&&!allowed.has(origin))return res.status(403).json({error:'Use the SOC Copilot dashboard.'})
    if(origin)res.setHeader('Access-Control-Allow-Origin',origin)
    if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');return res.status(204).end()}
    if(req.method!=='POST'){res.setHeader('Allow','POST, OPTIONS');return res.status(405).json({error:'Use POST to ask the AI analyst.'})}
    if(!String(req.headers['content-type']||'').startsWith('application/json'))return res.status(415).json({error:'Use a JSON request.'})
    let input
    try{if(Number(req.headers['content-length'])>14000)throw new Error();const body=typeof req.body==='string'?JSON.parse(req.body):req.body;if(JSON.stringify(body).length>14000)throw new Error();input=validateSocInput(body)}catch{return res.status(400).json({error:'Select a bundled case and use a question of at most 800 characters.'})}
    const time=now()
    for(const [id,value] of clients)if(value.resetAt<=time)clients.delete(id)
    if(time-hourStart>=3600000){hourStart=time;hourRequests=0}
    const ip=String(req.headers['x-real-ip']||req.headers['x-forwarded-for']||'unknown').split(',')[0].trim()
    const key=createHash('sha256').update(ip).digest('hex'),entry=clients.get(key)||{count:0,resetAt:time+60000}
    // Best-effort warm-instance controls; the existing Gateway budget remains the total spend limit.
    if(entry.count>=6||active>=3||hourRequests>=60||clients.size>=2000&&!clients.has(key)){res.setHeader('Retry-After','60');return res.status(429).json({error:'The AI analyst is busy. Please try again shortly.',code:'rate_limited'})}
    entry.count++;clients.set(key,entry);hourRequests++;active++
    const apiKey=credential()||req.headers['x-vercel-oidc-token']||process.env.VERCEL_OIDC_TOKEN
    try{return res.status(200).json(await run(input,{apiKey,model:model(),signal:AbortSignal.timeout(75000)}))}
    catch(error){console.warn('SOC analyst request failed',{code:error.code||'ai_unavailable',status:error.status,providerCode:error.providerCode,reason:error.reason});return res.status(error.code==='rate_limited'?429:503).json({error:'AI analysis is temporarily unavailable. Your saved investigation and evidence remain available.',code:error.code||'ai_unavailable'})}
    finally{active--}
  }
}

export default createSocHandler()
