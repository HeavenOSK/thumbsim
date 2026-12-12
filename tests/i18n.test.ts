import assert from 'node:assert/strict'
import test from 'node:test'
import { isLanguage, preferredLanguage } from '../src/i18n.ts'
import { createDemo, initial, report } from '../src/scenario.ts'

test('choose the first supported browser locale and default to English', () => {
  assert.equal(preferredLanguage(['fr-FR', 'ja-JP', 'en']), 'ja')
  assert.equal(preferredLanguage(['en-GB', 'ja']), 'en')
  assert.equal(preferredLanguage(['JA_jp.UTF-8']), 'ja')
  assert.equal(preferredLanguage(['japan', 'de-DE']), 'en')
  assert.equal(preferredLanguage([]), 'en')
  assert.deepEqual(['ja', 'en', 'jp', 'en-US', null].filter(isLanguage), ['ja', 'en'])
})

test('demo translation changes labels but preserves the experiment', () => {
  const ja = report(createDemo('ja'), initial)
  const en = report(createDemo('en'), initial)
  assert.notEqual(ja.title, en.title)
  assert.deepEqual(ja.travel, en.travel)
  assert.deepEqual(ja.matrix, en.matrix)
  for (const [i, { label, ...step }] of ja.steps.entries()) {
    const { label: translated, ...other } = en.steps[i]
    assert.notEqual(label, translated)
    assert.deepEqual(step, other)
  }
})
