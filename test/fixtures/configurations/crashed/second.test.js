import { test } from 'node:test'

// No test is reported, as the process exits before any of them is completed.
test('never', () => {
  process.exit(2)
})
