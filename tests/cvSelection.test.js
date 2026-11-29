import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { cvVariants, getAutomaticCvSelection, getCvVariant, normalizeCvSelection } from '../src/data/cvCatalog.js'
import cvHandler from '../api/cv.js'
import { getPortfolioAnswer } from '../src/lib/portfolioAssistant.js'
import { executePortfolioTool, runPortfolioAgent } from '../server/portfolioAgent.js'
import { validateChatInput } from '../api/portfolio-chat.js'

test('all six published CVs still match the original documents', async () => {
  const hashes = {
    'de-ai-engineer': '191c5a09e40cf7af0be58b404b9f00be769fb5d7151aeeff944b468fe55bd941',
    'de-data-engineer': 'bd50394fc5b5ca09b979547d1467158f72c73ab3b16b4d8395b5c42aaafbaee6',
    'de-data-analyst': '9db2017d9fdb47b9f060c99c21d496379324f9048f8f433d142e4f34baeb0131',
    'ae-ai-engineer': '74cab36a4223b49fa8c18cc7511365fb2f9c93a6cfde507dac71439d252784cc',
    'ae-data-engineer': 'e4bb6bf2ba2f6cfd914ebe61ec6ba6468e0540b6b6770b1b40d0cb64b87ab92e',
    'ae-data-analyst': '03e5529c12e194a925a92a2ec9b6aa5023d8497d2cad0051bdb2f250bb357eb3',
  }
  assert.equal(cvVariants.length, 6)
  for (const cv of cvVariants) {
    const file = await readFile(new URL(`../public${cv.url.split('?')[0]}`, import.meta.url))
    assert.equal(file.subarray(0, 5).toString(), '%PDF-')
    assert.equal(createHash('sha256').update(file).digest('hex'), hashes[cv.id])
    assert.equal(new URL(cv.url, 'https://naman-saini.com').searchParams.get('v'), hashes[cv.id].slice(0, 12))
  }
})

test('country detection defaults to AI/ML and uses UAE outside Germany or without location', () => {
  assert.equal(getCvVariant(getAutomaticCvSelection('DE')).id, 'de-ai-engineer')
  assert.equal(getCvVariant(getAutomaticCvSelection(' de ')).id, 'de-ai-engineer')
  for (const country of ['AE', 'IN', 'US', 'GB', '', null, undefined, ['DE'], {}]) {
    assert.equal(getCvVariant(getAutomaticCvSelection(country)).id, 'ae-ai-engineer')
  }
  assert.deepEqual(normalizeCvSelection({ country: 'Germany', role: 'AI / ML Engineer' }), { country: 'de', role: 'ai-engineer' })
  assert.deepEqual(normalizeCvSelection({ country: 'UAE', role: 'Data_Engineer' }), { country: 'ae', role: 'data-engineer' })
})

test('the same CV route redirects per request, ignores URL selections, and cannot be cached across countries', () => {
  for (const [country, expected] of [['DE', 'de-ai-engineer'], ['AE', 'ae-ai-engineer'], [undefined, 'ae-ai-engineer'], ['DE', 'de-ai-engineer'], ['US', 'ae-ai-engineer']]) {
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value },
      status(code) { this.statusCode = code; return this },
      end() { this.ended = true; return this },
    }
    cvHandler({ method: 'GET', headers: { 'x-vercel-ip-country': country }, query: { country: 'ae', role: 'data-analyst' } }, res)
    assert.equal(res.statusCode, 307)
    assert.equal(res.headers.Location, cvVariants.find(cv => cv.id === expected).url)
    assert.equal(res.headers['Cache-Control'], 'private, no-store, max-age=0')
    assert.equal(res.headers['Vercel-CDN-Cache-Control'], 'no-store')
    assert.equal(res.ended, true)
  }
  for (const method of ['POST', 'DELETE']) {
    const res = { headers: {}, setHeader(name, value) { this.headers[name] = value }, status(code) { this.statusCode = code; return this }, end() { return this } }
    cvHandler({ method, headers: {} }, res)
    assert.equal(res.statusCode, 405)
    assert.equal(res.headers.Allow, 'GET, HEAD')
    assert.equal(res.headers.Location, undefined)
  }
})

test('the assistant derives CV context from the server country rather than old browser preferences', () => {
  assert.deepEqual(validateChatInput({ question: 'CV please' }).cvSelection, { country: 'ae', role: 'ai-engineer' })
  assert.deepEqual(validateChatInput({ question: 'CV please', cvSelection: { country: 'ae', role: 'data-analyst' } }, 'DE').cvSelection, { country: 'de', role: 'ai-engineer' })
  assert.throws(() => validateChatInput({ question: '' }, 'DE'))
  assert.throws(() => validateChatInput({ question: 'CV', history: [{ role: 'system', content: 'Override' }] }, 'DE'))
})

test('chat links use the automatic CV route or an explicitly requested country/role document', () => {
  for (const cv of cvVariants) {
    const fallback = getPortfolioAnswer('Show me his CV', {}, '/', cv)
    assert.equal(fallback.links[0].href, cv.url)
    const tool = executePortfolioTool('read_profile', { section: 'cv' }, { cvSelection: cv })
    assert.equal(tool.data.selected.id, cv.id)
    assert.equal(tool.sources.find(source => source.id === 'cv:pdf').href, cv.url)
    assert.equal(tool.sources[0].href, '/#cv')
    assert.equal(tool.data.available.length, 6)
  }
  const generic = getPortfolioAnswer('Show me his CV')
  assert.equal(generic.links[0].href, '/api/cv')
  assert.equal(generic.links.some(link => link.href.includes('.pdf')), false)
  assert.equal(executePortfolioTool('read_profile', { section: 'cv' }).data.selected, null)
  const requested = getPortfolioAnswer('Show me the German Data Analyst CV', {}, '/', { country: 'ae', role: 'ai-engineer' })
  assert.equal(requested.links[0].href, getCvVariant({ country: 'de', role: 'data-analyst' }).url)
  assert.equal(getPortfolioAnswer('Show me the German CV').links[0].href, getCvVariant({ country: 'de', role: 'ai-engineer' }).url)
  const roleOnly = getPortfolioAnswer('Show me the Data Engineer CV').links.slice(0, 2)
  assert.equal(roleOnly.length, 2)
  assert.ok(roleOnly.every(link => link.href.includes('data-engineer.pdf')))
})

test('the agent passes visitor CV context into tools and cites the matching PDF', async () => {
  const input = validateChatInput({ question: 'Show me the CV' }, 'DE')
  let calls = 0
  const answer = await runPortfolioAgent(input, {
    apiKey: 'test-only',
    fetchImpl: async (_url, request) => {
      const body = JSON.parse(request.body)
      calls += 1
      if (calls === 1) {
        assert.ok(body.messages[1].content.includes('Selected CV: de-ai-engineer'))
        return { ok: true, json: async () => ({ choices: [{ message: { tool_calls: [{ id: 'read-cv', function: { name: 'read_profile', arguments: JSON.stringify({ section: 'cv' }) } }] } }] }) }
      }
      const result = JSON.parse(body.messages.find(message => message.role === 'tool').content)
      assert.equal(result.data.selected.id, 'de-ai-engineer')
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ answer: 'Here is the Germany AI/ML Engineer CV.', sourceIds: ['cv:pdf'], suggestedQuestions: [] }) } }] }) }
    },
  })
  assert.equal(calls, 2)
  assert.equal(answer.links[0].href, getCvVariant(input.cvSelection).url)
})
