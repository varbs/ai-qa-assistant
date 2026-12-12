import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectUrls, guessCategory, normalizeUrl, looksLikeProduction, mergeDetected, liveSummary, domainsOf } from '../src/utils/liveUrls.js'

const doc = (id, name, blocks) => ({ id, name, document: { blocks } })

test('URLs are found in paragraphs, lists, tables and hyperlink text, once each, with every place', () => {
  const sources = [
    doc('D1', 'Login.pdf', [
      { id: 'B1', type: 'paragraph', text: 'Users sign in on https://staging.shop.example/login.', page: 2, section: 'Login' },
      { id: 'B2', type: 'list', items: ['API: https://api.shop.example/v1 (see docs)', 'Live app: https://app.shop.example'], page: 3 },
    ]),
    doc('D2', 'Spec.docx', [
      { id: 'B1', type: 'table', rows: [['Env', 'URL'], ['Staging', 'https://staging.shop.example/login']], section: 'Environments' },
      { id: 'B2', type: 'paragraph', text: 'See the help page (https://shop.example/help/reset#step2) and https://github.com/acme/repo' },
    ]),
  ]
  const urls = detectUrls(sources)
  assert.deepEqual(urls.map((u) => u.url), ['https://staging.shop.example/login', 'https://api.shop.example/v1', 'https://app.shop.example/', 'https://shop.example/help/reset', 'https://github.com/acme/repo'])
  const login = urls[0]
  assert.equal(login.places.length, 2)
  assert.equal(login.places[0].location, 'p.2 · Login')
  assert.equal(login.places[1].location, 'Environments · Table, row 1')
  assert.equal(login.places[1].context, 'Staging · https://staging.shop.example/login')
  assert.equal(urls[1].places[0].context, 'API: https://api.shop.example/v1 (see docs)')
  assert.deepEqual(urls.map((u) => u.category), ['Login Page', 'API Reference', 'Production Environment', 'Documentation', 'External Reference'])
  assert.ok(urls.every((u) => u.status === 'Detected' && !u.selected))
})

test('categories and production guesses', () => {
  assert.equal(guessCategory('https://uat.bank.example/'), 'Staging Environment')
  assert.equal(guessCategory('https://bank.example/', 'the production site'), 'Production Environment')
  assert.equal(guessCategory('https://x.example/'), 'Unknown URL')
  assert.equal(looksLikeProduction('https://app.shop.example/', 'Application URL'), true)
  assert.equal(looksLikeProduction('https://staging.shop.example/', 'Application URL'), false)
  assert.equal(looksLikeProduction('https://staging.shop.example/', 'Production Environment'), true)
  assert.equal(normalizeUrl('javascript:alert(1)'), '')
  assert.equal(normalizeUrl('https://a.example/x),'), 'https://a.example/x')
})

test('a new detection keeps the user\'s category, selection and manual URLs', () => {
  const first = detectUrls([doc('D1', 'a', [{ id: 'B1', type: 'paragraph', text: 'https://a.example' }])])
  const edited = [{ ...first[0], category: 'Login Page', selected: true }, { id: 'URL2', url: 'https://m.example/', category: 'Unknown URL', origin: 'manual', status: 'Detected', places: [] }]
  const next = mergeDetected(edited, detectUrls([doc('D1', 'a', [{ id: 'B1', type: 'paragraph', text: 'https://a.example and https://b.example' }])]))
  assert.equal(next.length, 3)
  assert.equal(next[0].category, 'Login Page')
  assert.equal(next[0].selected, true)
  assert.equal(new Set(next.map((u) => u.id)).size, 3)
  assert.deepEqual(domainsOf(next), ['a.example', 'b.example', 'm.example'])
})

test('the summary numbers are counted from the data', () => {
  const s = liveSummary({
    requirementsCount: 4,
    urls: [{ url: 'https://a.example', status: 'Accessible' }, { url: 'https://b.example', status: 'Failed' }],
    cross: { results: [{ status: 'Supported by UI Evidence' }, { status: 'Potential Inconsistency' }, { status: 'Partially Verified' }, { status: 'Requires Functional Verification' }] },
  })
  assert.deepEqual(s, { requirements: 4, detected: 2, inspected: 1, withEvidence: 2, inconsistencies: 1, further: 2 })
})
