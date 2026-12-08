import { deepEqual, doesNotMatch, match } from 'node:assert'
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import split2 from 'split2'
import { TestReporter } from '../src/index.ts'

const platform = process.platform === 'win32' ? 'windows' : 'unix'

function parseError(raw: any): Error {
  const { message, cause, stack, ...rest } = raw

  const error = new Error(message)
  Object.assign(error, rest)
  error.stack = stack

  if (cause) {
    error.cause = typeof cause === 'string' ? cause : parseError(cause)
  }

  return error
}

async function loadExpectedOutput(name: string): Promise<string> {
  return readFile(resolve(import.meta.dirname, `./fixtures/configurations/${name}/expected-${platform}.txt`), 'utf-8')
}

type EventFilter = (event: any) => boolean

async function run(name: string, color: boolean = false, filter?: EventFilter): Promise<string> {
  const originalNoColor = process.env.NO_COLOR
  const originalForceColor = process.env.FORCE_COLOR

  // Node.js warns when both variables are set, no matter their value.
  delete process.env.NO_COLOR
  delete process.env.FORCE_COLOR
  process.env[color ? 'FORCE_COLOR' : 'NO_COLOR'] = 'true'

  const reporter = new TestReporter()

  // Assigning undefined would set the variables to a string.
  delete process.env.NO_COLOR
  delete process.env.FORCE_COLOR

  if (originalNoColor !== undefined) {
    process.env.NO_COLOR = originalNoColor
  }

  if (originalForceColor !== undefined) {
    process.env.FORCE_COLOR = originalForceColor
  }

  const stream = createReadStream(resolve(import.meta.dirname, `./fixtures/configurations/${name}/raw-${platform}.txt`))
    .pipe(
      split2(function (raw: string) {
        const parsed = JSON.parse(raw)

        if (parsed.data?.details?.error) {
          parsed.data.details.error = parseError(parsed.data.details.error)
        }

        // split2 skips the lines for which undefined is returned.
        if (filter && !filter(parsed)) {
          return undefined
        }

        return parsed
      })
    )
    .pipe(reporter)

  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(chunk)
  }

  return Buffer.concat(chunks).toString()
}

process.env.TEST_ROOT = '/cleaner-spec-reporter'

// Replaces the summary of a run with a single passing test to show how the given totals are reported.
async function summarize(duration: number, counts: Record<string, number> = {}): Promise<string> {
  const actual = await run('1pass', false, event => {
    if (event.type === 'test:summary') {
      event.data.duration_ms = duration
      Object.assign(event.data.counts, counts)
    }

    return true
  })

  return actual.split('\n').find(line => line.includes('Execution'))!
}

test('should show the duration of the execution using the right time units', async () => {
  const hours = await summarize(2 * 3600 * 1000 + 30 * 60 * 1000 + 15 * 1000)

  match(hours, /after 2 hours, 30 minutes and 15 seconds with/)
  match(await summarize(3 * 60 * 1000 + 15 * 1000), /after 3 minutes and 15 seconds with/)
  match(await summarize(5 * 1000), /after 5 seconds with/)
  match(await summarize(3661 * 1000), /after 1 hour, 1 minute and 1 second with/)
  match(await summarize(61 * 1000), /after 1 minute and 1 second with/)
  match(await summarize(1.2345678 * 1000), /after 1\.23\d seconds with/)
})

test('should list the tests which were not executed', async () => {
  const suffix = 'with 1 test passing out of 1 test over 1 file'

  match(await summarize(1000), new RegExp(`${suffix}\\.$`))
  match(await summarize(1000, { skipped: 1 }), new RegExp(`${suffix} \\(1 test was skipped\\)\\.$`))

  match(
    await summarize(1000, { skipped: 2, todo: 1 }),
    new RegExp(`${suffix} \\(2 tests were skipped and 1 test was marked as TODO\\)\\.$`)
  )

  match(
    await summarize(1000, { skipped: 1, cancelled: 2, todo: 3 }),
    new RegExp(`${suffix} \\(1 test was skipped, 2 tests were cancelled and 3 tests were marked as TODO\\)\\.$`)
  )
})

test('should show correct output - combined', async () => {
  const actual = await run('combined')
  const expected = await loadExpectedOutput('combined')

  deepEqual(actual, expected)
})

test('should show correct output - all-skipped', async () => {
  const actual = await run('all-skipped', true)

  const expected = await loadExpectedOutput('all-skipped')

  deepEqual(actual, expected)
})

test('should show correct output - no-files', async () => {
  const actual = await run('no-files')
  const expected = await loadExpectedOutput('no-files')

  deepEqual(actual, expected)
})

test('should show correct output - 1pass', async () => {
  const actual = await run('1pass')
  const expected = await loadExpectedOutput('1pass')

  deepEqual(actual, expected)
})

test('should show correct output - todo-failures', async () => {
  const actual = await run('todo-failures', true)
  const expected = await loadExpectedOutput('todo-failures')

  deepEqual(actual, expected)
})

test('should show correct output - crashed', async () => {
  const actual = await run('crashed')
  const expected = await loadExpectedOutput('crashed')

  deepEqual(actual, expected)
})

test('should show correct output - diagnostics', async () => {
  const actual = await run('diagnostics')
  const expected = await loadExpectedOutput('diagnostics')

  deepEqual(actual, expected)
})

test('should separate the messages of a file from the test which follows them', async () => {
  const location = { nesting: 0, file: '/cleaner-spec-reporter/main.test.js', line: 3, column: 1 }
  const first = { ...location, name: 'first', details: { duration_ms: 1 } }
  const second = { ...first, name: 'second', line: 5 }

  const events = [
    { type: 'test:start', data: first },
    { type: 'test:pass', data: first },
    { type: 'test:diagnostic', data: { ...location, message: 'own' } },
    // These have the location of the file, so they do not belong to the test which has just ended.
    { type: 'test:diagnostic', data: { ...location, line: 1, message: 'file 1' } },
    { type: 'test:diagnostic', data: { ...location, line: 1, message: 'file 2' } },
    { type: 'test:start', data: second },
    { type: 'test:pass', data: second }
  ]

  const chunks: Buffer[] = await Readable.from(events).pipe(new TestReporter()).toArray()
  const actual = Buffer.concat(chunks).toString()

  match(actual, /^ {2}✔ first \(1ms\)\n {4}ℹ own\n {2}\n {2}ℹ file 1\n {2}ℹ file 2\n {2}\n {2}✔ second \(1ms\)\n/m)
})

test('should use the summary of the file when it is the only one', async () => {
  // This is what happens when a file is run without the --test flag.
  const actual = await run('1pass', false, event => event.type !== 'test:summary' || event.data.file !== undefined)
  const expected = await loadExpectedOutput('1pass')

  deepEqual(actual, expected)
})

test('should not show the execution summary when it is not available', async () => {
  const actual = await run('crashed', false, event => event.type !== 'test:summary' || event.data.file !== undefined)

  doesNotMatch(actual, /Execution/)
  match(actual, /Files with failures:/)
})

test('should recognize the totals by their kind when it is available', async () => {
  const events = [
    // The kind is available, so only the messages marked as summary are hidden.
    { type: 'test:diagnostic', data: { nesting: 0, message: 'pass 42', kind: undefined } },
    { type: 'test:diagnostic', data: { nesting: 0, message: 'custom 1', kind: 'summary' } },
    // The kind is not available, so the messages which look like the totals are hidden.
    { type: 'test:diagnostic', data: { nesting: 0, message: 'fail 42' } }
  ]

  const chunks: Buffer[] = await Readable.from(events).pipe(new TestReporter()).toArray()
  const actual = Buffer.concat(chunks).toString()

  match(actual, /pass 42/)
  doesNotMatch(actual, /custom 1/)
  doesNotMatch(actual, /fail 42/)
})
