import { test } from 'node:test'

test('pass', () => {})

test('todo', { todo: true }, () => {
  throw new Error('fail')
})

test('todoWithMessage', { todo: 'not ready' }, () => {})

test('todoWithSubtests', { todo: 'not ready' }, async t => {
  await t.test('subtest 1', () => {})

  await t.test('subtest 2', () => {
    throw new Error('fail')
  })
})
