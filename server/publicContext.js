export const publicContextKinds = ['threats', 'complaints', 'rates']
const cisaCatalog = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json'
const cisaMirror = 'https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json'
const complaintsApi = 'https://www.consumerfinance.gov/data-research/consumer-complaints/search/api/v1/?search_term=fraud&size=100&sort=created_date_desc&no_aggs=true&no_highlight=true'
const ratesApi = 'https://api.frankfurter.dev/v2/rates?base=USD&quotes=EUR,GBP,INR,AED,JPY,CAD,AUD,CHF,CNY,SGD&expand=providers'
const text = (value, max=300) => typeof value === 'string' ? value.trim().slice(0,max) : ''
const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) && Number.isFinite(Date.parse(value)) ? value.slice(0,10) : null

export function normalizeThreats(payload) {
  if (!Array.isArray(payload?.vulnerabilities) || !text(payload.catalogVersion) || !day(payload.dateReleased)) throw new Error('Invalid CISA catalog')
  const threats = payload.vulnerabilities.map(row => {
    if (!/^CVE-\d{4}-\d{4,}$/.test(row?.cveID || '') || !day(row.dateAdded)) throw new Error('Invalid CISA record')
    return {
      id:row.cveID, vendor:text(row.vendorProject), product:text(row.product), name:text(row.vulnerabilityName,500),
      description:text(row.shortDescription,3000), action:text(row.requiredAction,3000),
      added:day(row.dateAdded), due:day(row.dueDate), ransomware:text(row.knownRansomwareCampaignUse)||'Unknown',
      weaknesses:Array.isArray(row.cwes)?row.cwes.filter(value=>typeof value==='string'&&/^CWE-\d+$/.test(value)):[],
      url:`https://nvd.nist.gov/vuln/detail/${row.cveID}`,
    }
  }).sort((a,b)=>b.added.localeCompare(a.added)||b.id.localeCompare(a.id))
  return { threats, catalogVersion:payload.catalogVersion, sourceUpdatedAt:payload.dateReleased }
}

export function normalizeComplaints(payload) {
  if (payload?.timed_out || !Array.isArray(payload?.hits?.hits)) throw new Error('Invalid CFPB response')
  const complaints = payload.hits.hits.map(hit=>{
    const row=hit?._source
    const id=String(row?.complaint_id||'')
    if (!/^\d+$/.test(id)||!day(row.date_received)) throw new Error('Invalid CFPB record')
    // Deliberately exclude narratives, addresses, ZIP codes and all consumer text.
    return { id, received:day(row.date_received), product:text(row.product), issue:text(row.issue,500),
      subIssue:text(row.sub_issue,500), company:text(row.company), response:text(row.company_response),
      timely:text(row.timely), url:`https://www.consumerfinance.gov/data-research/consumer-complaints/search/detail/${id}` }
  })
  const total=typeof payload.hits.total==='number'?payload.hits.total:payload.hits.total?.value
  return {complaints,totalMatches:Number.isFinite(total)?total:null,totalRelation:payload.hits.total?.relation||'eq',query:'fraud',sampleLimit:100}
}

export function normalizeRates(payload) {
  if (!Array.isArray(payload)||!payload.length) throw new Error('Invalid reference-rate response')
  const rates=payload.map(row=>{
    if (row.base!=='USD'||!/^[A-Z]{3}$/.test(row.quote||'')||!Number.isFinite(row.rate)||row.rate<=0||!day(row.date)) throw new Error('Invalid reference rate')
    const observations=Array.isArray(row.providers)?row.providers.filter(p=>p.excluded!==true&&day(p.date)):[]
    return {base:'USD',quote:row.quote,rate:row.rate,date:day(row.date),providerCount:observations.length,
      observationDates:[...new Set(observations.map(p=>day(p.date)))].sort(),
      basis:observations.length?'Blended official-source reference rate':'Reference / pegged rate; see provider methodology'}
  }).sort((a,b)=>a.quote.localeCompare(b.quote))
  return {rates,base:'USD'}
}

export async function collectPublicContext(kind,getJson) {
  if (kind==='threats') {
    let payload,api=cisaCatalog
    try {payload=await getJson(cisaCatalog)} catch {api=cisaMirror;payload=await getJson(cisaMirror)}
    return {kind,status:'ok',...normalizeThreats(payload),source:{name:'CISA Known Exploited Vulnerabilities Catalog',url:'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',api,delivery:api===cisaMirror?'CISA-maintained GitHub mirror':'CISA catalog feed'},refreshAfterSeconds:3600}
  }
  if (kind==='complaints') return {kind,status:'ok',...normalizeComplaints(await getJson(complaintsApi)),source:{name:'CFPB Consumer Complaint Database',url:'https://www.consumerfinance.gov/data-research/consumer-complaints/',api:complaintsApi},refreshAfterSeconds:3600}
  if (kind==='rates') return {kind,status:'ok',...normalizeRates(await getJson(ratesApi)),source:{name:'Frankfurter reference rates',url:'https://frankfurter.dev/',api:ratesApi},refreshAfterSeconds:3600}
  throw new Error('Unknown public context')
}
