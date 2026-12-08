import { test } from 'node:test'

test('pass', () => {})

// The file fails even if all its tests have passed.
process.on('exit', () => {
  process.exitCode = 1
})
