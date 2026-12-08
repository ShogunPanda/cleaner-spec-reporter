import { test } from 'node:test'

test('own diagnostic', t => {
  t.diagnostic('own diagnostic 1')
})

test('unhandled rejection - passes but warns', () => {
  setImmediate(() => {
    Promise.reject(new Error('rejected after the test ended'))
  })
})

test('last', t => {
  t.diagnostic('last 1')
})
