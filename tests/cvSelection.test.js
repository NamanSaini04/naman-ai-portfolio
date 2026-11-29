import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { cvCountries, cvVariants, getCvRoles, getCvSharePath, getCvShareUrl, getCvVariant, normalizeCvSelection, resolveCvSelection } from '../src/data/cvCatalog.js'
import { getPortfolioAnswer } from '../src/lib/portfolioAssistant.js'
import { executePortfolioTool, runPortfolioAgent } from '../server/portfolioAgent.js'
import { validateChatInput } from '../api/portfolio-chat.js'

test('all six published CVs match the original documents and round-trip through sharing links', async () => {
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
    const share = new URL(getCvShareUrl(cv))
    assert.equal(share.origin, 'https://naman-saini.com')
    assert.equal(share.hash, '#cv')
    assert.equal(getCvVariant(resolveCvSelection(share.search)).id, cv.id)
  }
  for (const country of cvCountries) assert.equal(getCvRoles(country.id).length, 3)
  assert.deepEqual(getCvRoles('unknown'), [])
})

test('explicit links override the session preference, and invalid or incomplete links never select an unrelated CV', () => {
  const saved = { country: 'ae', role: 'ai-engineer' }
  assert.deepEqual(resolveCvSelection('', saved), saved)
  assert.deepEqual(resolveCvSelection('?utm_source=email', saved), saved)
  assert.deepEqual(resolveCvSelection('?country=de&role=data-analyst', saved), { country: 'de', role: 'data-analyst' })
  assert.deepEqual(resolveCvSelection('?country=de', saved), { country: 'de', role: '' })
  assert.equal(getCvVariant(resolveCvSelection('?country=unknown&role=ai-engineer', saved)), null)
  assert.equal(getCvVariant(resolveCvSelection('?role=ai-engineer', saved)), null)
  assert.equal(getCvVariant(resolveCvSelection('?country=ae&role=https://evil.example/cv.pdf', saved)), null)
  assert.equal(getCvVariant(resolveCvSelection('', null)), null)
  assert.equal(getCvShareUrl({}), '')
  assert.equal(getCvSharePath({}), '/#cv')
  assert.deepEqual(normalizeCvSelection({ country: 'Germany', role: 'AI / ML Engineer' }), { country: 'de', role: 'ai-engineer' })
  assert.deepEqual(normalizeCvSelection({ country: 'UAE', role: 'Data_Engineer' }), { country: 'ae', role: 'data-engineer' })
})

test('chat input allows only catalog selections while preserving older requests', () => {
  assert.deepEqual(validateChatInput({ question: 'CV please' }).cvSelection, { country: '', role: '' })
  assert.deepEqual(validateChatInput({ question: 'CV please', cvSelection: { country: 'de', role: 'data-engineer' } }).cvSelection, { country: 'de', role: 'data-engineer' })
  for (const cvSelection of ['de', [], { country: 'fr', role: 'ai-engineer' }, { country: 'de', role: 'manager' }, { country: 'de', role: 'data-analyst', url: 'https://evil.example' }, { country: {}, role: 'ai-engineer' }]) {
    assert.throws(() => validateChatInput({ question: 'CV please', cvSelection }))
  }
})

test('both chat modes use the selected CV, and fallback respects an explicitly requested alternative', () => {
  for (const cv of cvVariants) {
    const fallback = getPortfolioAnswer('Show me his CV', {}, '/', cv)
    assert.equal(fallback.links[0].href, cv.url)
    const tool = executePortfolioTool('read_profile', { section: 'cv' }, { cvSelection: cv })
    assert.equal(tool.data.selected.id, cv.id)
    assert.equal(tool.sources.find(source => source.id === 'cv:pdf').href, cv.url)
    assert.equal(tool.sources[0].href, getCvSharePath(cv))
    assert.equal(tool.data.available.length, 6)
  }
  const generic = getPortfolioAnswer('Show me his CV')
  assert.equal(generic.links[0].href, '/#cv')
  assert.equal(generic.links.some(link => link.href.includes('.pdf')), false)
  assert.equal(executePortfolioTool('read_profile', { section: 'cv' }).data.selected, null)
  const requested = getPortfolioAnswer('Show me the German Data Analyst CV', {}, '/', { country: 'ae', role: 'ai-engineer' })
  assert.equal(requested.links[0].href, getCvVariant({ country: 'de', role: 'data-analyst' }).url)
})

test('the agent passes visitor CV context into tools and cites the matching PDF', async () => {
  const selection = { country: 'de', role: 'data-engineer' }
  let calls = 0
  const answer = await runPortfolioAgent({ question: 'Show me the CV', cvSelection: selection }, {
    apiKey: 'test-only',
    fetchImpl: async (_url, request) => {
      const body = JSON.parse(request.body)
      calls += 1
      if (calls === 1) {
        assert.ok(body.messages[1].content.includes('Selected CV: de-data-engineer'))
        return { ok: true, json: async () => ({ choices: [{ message: { tool_calls: [{ id: 'read-cv', function: { name: 'read_profile', arguments: JSON.stringify({ section: 'cv' }) } }] } }] }) }
      }
      const result = JSON.parse(body.messages.find(message => message.role === 'tool').content)
      assert.equal(result.data.selected.id, 'de-data-engineer')
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ answer: 'Here is the selected Germany Data Engineer CV.', sourceIds: ['cv:pdf'], suggestedQuestions: [] }) } }] }) }
    },
  })
  assert.equal(calls, 2)
  assert.equal(answer.links[0].href, getCvVariant(selection).url)
})
