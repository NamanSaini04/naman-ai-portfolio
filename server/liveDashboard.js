import { collectPublicContext, publicContextKinds } from './publicContext.js'

export const liveFeedKinds = ['jobs', 'airline', ...publicContextKinds]

// The same public boards already tracked by the original job-market project.
export const jobBoards = [
  ['Monzo', 'greenhouse', 'monzo'], ['Deliveroo', 'greenhouse', 'deliveroo'],
  ['Intercom', 'greenhouse', 'intercom'], ['GitLab', 'greenhouse', 'gitlab'],
  ['GoCardless', 'greenhouse', 'gocardless'], ['Elastic', 'greenhouse', 'elastic'],
  ['Faculty', 'ashby', 'faculty'], ['Lendable', 'ashby', 'lendable'],
  ['Wayve', 'ashby', 'wayve'], ['OpenAI', 'ashby', 'openai'],
  ['ElevenLabs', 'ashby', 'elevenlabs'], ['Marshmallow', 'ashby', 'marshmallow'],
  ['Synthesia', 'ashby', 'synthesia'], ['Multiverse', 'ashby', 'multiverse'],
  ['Granola', 'ashby', 'granola'], ['Causaly', 'ashby', 'causaly'],
  ['Spotify', 'lever', 'spotify'], ['Zopa', 'lever', 'zopa'], ['Palantir', 'lever', 'palantir'],
].map(([company, provider, slug]) => ({ company, provider, slug }))

const faaUrl = 'https://nasstatus.faa.gov/api/airport-events'
const text = (value, max = 500) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const iso = value => {
  if (!value || !['string', 'number'].includes(typeof value)) return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

export function sourceUrl(board) {
  if (board.provider === 'greenhouse') return `https://boards-api.greenhouse.io/v1/boards/${board.slug}/jobs`
  if (board.provider === 'ashby') return `https://api.ashbyhq.com/posting-api/job-board/${board.slug}`
  return `https://api.lever.co/v0/postings/${board.slug}?mode=json`
}

export function classifyRole(title) {
  const rules = [
    ['Analytics Engineer', /\banalytics\s+engineer/i],
    ['ML Engineer', /\b(machine learning|ml)\b.*\b(engineer|researcher|scientist)/i],
    ['AI Engineer', /\b(ai|artificial intelligence|llm|generative ai)\b.*\b(engineer|researcher|scientist)|\b(engineer|researcher|scientist)\b.*\b(ai|llm)\b/i],
    ['Data Engineer', /\bdata\s+(?:(?:platform|infrastructure|warehouse)\s+)?engineer|\bengineer\b.*\bdata\s+(platform|infrastructure)/i],
    ['Data Scientist', /\bdata\s+scientist/i],
    ['Data Analyst', /\b(data|product|analytics|business intelligence|bi)\s+analyst/i],
    ['BI Developer', /\b(bi|business intelligence)\s+(developer|engineer)/i],
    ['Data Architect', /\bdata\s+architect/i],
    ['Data Leadership', /\b(head|director|vp|manager)\b.*\b(data|analytics|machine learning)\b/i],
  ]
  return rules.find(([, pattern]) => pattern.test(title))?.[0] || null
}

export function titleLevel(title) {
  if (/\b(senior|sr\.?|staff|principal|lead|director|head|manager|vp)\b/i.test(title)) return 'senior'
  if (/\b(junior|jr\.?|graduate|intern|internship|apprentice|entry[- ]level)\b/i.test(title)) return 'early-career'
  return 'unspecified'
}

function safeUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch { return null }
}

function countriesFor(location, countryCode) {
  const countries = new Set()
  const aliases = { GBR: 'GB', UK: 'GB', DEU: 'DE', ARE: 'AE', UAE: 'AE', USA: 'US' }
  if (typeof countryCode === 'string' && /^[A-Z]{2,3}$/i.test(countryCode)) countries.add(aliases[countryCode.toUpperCase()] || countryCode.toUpperCase())
  const matches = [
    ['GB', /\b(united kingdom|great britain|uk|london|bristol|cambridge|oxford|manchester|edinburgh|glasgow|belfast|cardiff|leeds|birmingham)\b/i],
    ['DE', /\b(germany|deutschland|berlin|munich|hamburg|frankfurt|cologne|stuttgart|düsseldorf)\b/i],
    ['AE', /\b(united arab emirates|uae|dubai|abu dhabi|sharjah|ajman)\b/i],
    ['US', /\b(united states|usa|new york|san francisco|seattle|boston|los angeles)\b/i],
  ]
  for (const [code, pattern] of matches) if (pattern.test(location)) countries.add(code)
  return [...countries]
}

export function normalizeJobs(payload, board) {
  const rows = board.provider === 'lever' ? payload : payload?.jobs
  if (!Array.isArray(rows)) throw new Error('Unexpected job-board response')
  const jobs = []
  for (const row of rows) {
    if (!row || typeof row !== 'object' || row.isListed === false) continue
    const title = text(row.title || row.text, 250)
    const role = classifyRole(title)
    const url = safeUrl(row.absolute_url || row.jobUrl || row.hostedUrl)
    if (!role || !url) continue
    const locations = board.provider === 'ashby'
      ? [row.location, ...(row.secondaryLocations || []).map(item => item.location)].filter(value => typeof value === 'string')
      : [typeof row.location === 'object' ? row.location?.name : row.location || row.categories?.location].filter(value => typeof value === 'string')
    const location = locations.join(' · ') || 'Location not stated'
    const countries = new Set(countriesFor(location, row.address?.postalAddress?.addressCountry))
    for (const extra of row.secondaryLocations || []) for (const country of countriesFor(extra.location || '', extra.address?.addressCountry)) countries.add(country)
    jobs.push({
      id: `${board.provider}:${board.slug}:${row.id || url}`,
      company: board.company, provider: board.provider, title, role, location: text(location, 600),
      countries: [...countries], titleLevel: titleLevel(title), url,
      publishedAt: iso(row.publishedAt || row.createdAt || row.first_published),
      updatedAt: iso(row.updated_at),
    })
  }
  return { jobs, totalPublished: rows.length }
}

const eventTypes = {
  groundStop: 'Ground stop', groundDelay: 'Ground delay program', airportClosure: 'Closure notice',
  freeForm: 'Operating restriction', arrivalDelay: 'Arrival delay', departureDelay: 'Departure delay', deicing: 'Deicing',
}

export function normalizeAirports(payload) {
  if (!Array.isArray(payload)) throw new Error('Unexpected FAA response')
  const notices = []
  for (const airport of payload) {
    if (!airport || !/^[A-Z0-9]{3,4}$/.test(airport.airportId || '')) throw new Error('Unexpected FAA airport record')
    for (const [key, type] of Object.entries(eventTypes)) {
      const event = airport[key]
      if (!event || typeof event !== 'object') continue
      notices.push({
        id: text(event.id) || `${airport.airportId}:${key}`,
        airport: airport.airportId, airportName: text(airport.airportLongName) || airport.airportId, type,
        notice: text(event.simpleText || event.reason || event.text || event.impactingCondition, 3000) || 'Read the FAA source for the full notice.',
        startsAt: iso(event.startTime), endsAt: iso(event.endTime), updatedAt: iso(event.updatedAt),
      })
    }
  }
  return notices.sort((a, b) => a.airport.localeCompare(b.airport) || a.type.localeCompare(b.type))
}

async function readJson(response) {
  if (!response.ok) throw new Error(`Upstream HTTP ${response.status}`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0, body = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 8_000_000) { await reader.cancel(); throw new Error('Upstream response too large') }
      body += decoder.decode(value, { stream: true })
    }
    body += decoder.decode()
    return JSON.parse(body)
  } finally { reader.releaseLock() }
}

export function createLiveDashboardService({ fetchImpl = fetch, now = Date.now, boards = jobBoards } = {}) {
  const cache = new Map(), pending = new Map()
  const getJson = async url => readJson(await fetchImpl(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'NamanSainiPortfolio/1.0 (+https://naman-saini.com)' },
    signal: AbortSignal.timeout(8000), redirect: 'error',
  }))

  async function collect(kind) {
    if (publicContextKinds.includes(kind)) return collectPublicContext(kind,getJson)
    if (kind === 'airline') {
      const notices = normalizeAirports(await getJson(faaUrl))
      return { kind, status: 'ok', notices, source: { name: 'FAA National Airspace System Status', url: 'https://nasstatus.faa.gov/', api: faaUrl }, coverage: 'Published US airport notices; restrictions may apply only to specific operations or aircraft.', refreshAfterSeconds: 120 }
    }
    const results = await Promise.allSettled(boards.map(async board => ({ board, ...normalizeJobs(await getJson(sourceUrl(board)), board) })))
    const sources = results.map((result, index) => ({ company: boards[index].company, provider: boards[index].provider, url: sourceUrl(boards[index]), status: result.status === 'fulfilled' ? 'ok' : 'unavailable', matched: result.status === 'fulfilled' ? result.value.jobs.length : null }))
    const successful = results.filter(result => result.status === 'fulfilled').map(result => result.value)
    if (!successful.length) throw new Error('All job sources are unavailable')
    const deduped = new Map()
    for (const result of successful) for (const job of result.jobs) if (!deduped.has(job.url)) deduped.set(job.url, job)
    const jobs = [...deduped.values()].sort((a, b) => (b.publishedAt || b.updatedAt || '').localeCompare(a.publishedAt || a.updatedAt || '') || a.title.localeCompare(b.title))
    const status = successful.length === boards.length ? 'ok' : 'partial'
    return { kind, status, jobs, sources, totalPublished: successful.reduce((total, result) => total + result.totalPublished, 0), coverage: 'Data and AI titles on the tracked public company boards. Geography and career level are indicative; check the original vacancy for eligibility.', refreshAfterSeconds: status === 'partial' ? 120 : 900 }
  }

  async function get(kind) {
    if (!liveFeedKinds.includes(kind)) throw new Error('Unknown live dashboard')
    const stored = cache.get(kind)
    if (stored && now() - stored.at < stored.data.refreshAfterSeconds * 1000) return stored.data
    if (pending.has(kind)) return pending.get(kind)
    const request = (async () => {
      try {
        const data = { ...await collect(kind), fetchedAt: new Date(now()).toISOString() }
        cache.set(kind, { at: now(), data })
        return data
      } catch (error) {
        if (stored) return { ...stored.data, status: 'stale', refreshAfterSeconds: 60, lastAttemptAt: new Date(now()).toISOString() }
        throw error
      } finally { pending.delete(kind) }
    })()
    pending.set(kind, request)
    return request
  }
  return { get }
}
