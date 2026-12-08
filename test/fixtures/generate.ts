import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const platform = process.platform === 'win32' ? 'windows' : 'unix'

const node = platform === 'windows' ? 'node' : process.argv[0]

const specs: Record<string, boolean> = {
  '1pass': false,
  'all-skipped': true,
  combined: false,
  crashed: false,
  diagnostics: false,
  'no-files': false,
  'todo-failures': true
}

for (const spec of Object.keys(specs)) {
  let raw
  let expected

  const color = specs[spec]
  const env = color ? { FORCE_COLOR: 'true' } : { NO_COLOR: 'true' }

  try {
    raw = execSync(
      `${node} --test --test-reporter=./test/fixtures/raw-reporter.ts --test-timeout=500 --test-concurrency=1 test/fixtures/configurations/${spec}/*.test.js`,
      { env }
    ).toString()
  } catch (e: any) {
    raw = e.stdout.toString()
  }

  try {
    expected = execSync(
      `${node} --test --test-reporter=./src/index.ts --test-timeout=500 --test-concurrency=1 test/fixtures/configurations/${spec}/*.test.js`,
      { env }
    ).toString()
  } catch (e: any) {
    expected = e.stdout.toString()
  }

  raw = raw.replaceAll(process.cwd(), '/cleaner-spec-reporter')

  // Positions and durations change at each run, so they are replaced with the values used when replaying the events.
  expected = expected
    .replaceAll(process.cwd(), '/cleaner-spec-reporter')
    .replaceAll(/:\d+:\d+\)/g, ':0:0)')
    .replaceAll(/:\d+\)/g, ':0)')
    .replaceAll(/\(\d+(\.\d+)?ms\)/g, '(1ms)')
    .replaceAll(/\d+(\.\d+)? seconds?/g, '1 second')

  writeFileSync(`test/fixtures/configurations/${spec}/raw-${platform}.txt`, raw)
  writeFileSync(`test/fixtures/configurations/${spec}/expected-${platform}.txt`, expected)
}
