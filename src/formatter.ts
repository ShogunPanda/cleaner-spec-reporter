import type { Diagnostic, FailedTest, Failures, TestError, TestResult, TestSummary } from './types.ts'
import { relative } from 'node:path'
import { inspect } from 'node:util'

const SUBTESTS_FAILED = /^(\d+) subtest(s)? failed$/
const FAILED_HOOK_MATCHER = /failed running (.+) hook/
const TIMEOUT_MATCHER = /^test timed out after (\d+)ms$/

export const symbols: Record<string, string> = {
  fail: '\u2716 ',
  pass: '\u2714 ',
  todo: '\u26A0 ',
  diagnostic: '\u2139 ',
  coverage: '\u2139 ',
  rightArrow: '\u25B6 ',
  hyphen: '\uFE63 ',
  verticalBar: '\u2502'
}

export const colors: Record<string, string> = {
  blue: '\u001b[34m',
  green: '\u001b[32m',
  white: '\u001b[39m',
  yellow: '\u001b[33m',
  red: '\u001b[31m',
  gray: '\u001b[90m',
  clear: '\u001bc',
  bold: '\u001b[1m',
  normal: '\u001b[22m',
  reset: '\u001b[0m'
}

// Not used by the reporter, only kept for backward compatibility.
export const errorColors: Record<string, string> = {
  bigint: 'yellow',
  boolean: 'yellow',
  date: 'magenta',
  module: 'underline',
  name: '',
  null: 'bold',
  number: 'yellow',
  regexp: 'red',
  special: 'cyan',
  string: 'red',
  symbol: 'red',
  undefined: 'grey'
}

/*
  Formatting only depends on the presentation settings and on the data it receives.

  The depth 0 is reserved to files, so a test at a given nesting is shown at depth nesting + 1
  and what belongs to it, like errors and diagnostic messages, at depth nesting + 2.
*/
export class ReportFormatter {
  #cwd: string
  #colors: Record<string, string>
  #symbols: Record<string, string>
  #bar: string

  constructor(cwd: string, colorize: boolean) {
    this.#cwd = cwd
    this.#colors = colorize ? colors : Object.fromEntries(Object.keys(colors).map(key => [key, '']))
    this.#symbols = symbols
    this.#bar = colorize ? symbols.verticalBar : ' '
  }

  get reset(): string {
    return this.#colors.reset
  }

  gutter(depth: number): string {
    const { gray, reset } = this.#colors

    return `${gray}${`${this.#bar} `.repeat(depth)}${reset}`
  }

  line(depth: number, text: string = ''): string {
    return `${this.gutter(depth)}${text}\n`
  }

  fullName(names: string[]): string {
    return names.join(` ${this.#symbols.rightArrow}`)
  }

  file(file: string): string {
    const { gray, bold, normal } = this.#colors

    return `${gray}${bold}${this.#symbols.rightArrow}${normal}${relative(this.#cwd, file)}\n${this.line(1)}`
  }

  group(name: string, nesting: number): string {
    return this.line(nesting + 1, `${this.#symbols.rightArrow}${name}`) + this.line(nesting + 2)
  }

  pass(data: TestResult): string {
    const { green, gray, reset, bold } = this.#colors

    let message = `${data.skip ? gray : green}${this.#symbols.pass}${data.name} ${gray}(${data.details.duration_ms}ms)${reset}`

    if (data.todo) {
      message += this.#todo(data)
    } else if (data.skip) {
      message += ` ${bold}# SKIP${reset}`
    }

    return message + '\n'
  }

  failure(data: FailedTest, file: boolean): string {
    const { red, yellow, gray, reset } = this.#colors
    const error = data.details.error
    let name = data.name
    let message = ''
    let description = this.#describeFailure(error)

    if (file) {
      name = relative(this.#cwd, data.file!)
      message = `${gray}${this.#bar}${reset}\n`
      description ??= this.#describeExit(error)
    }

    message += `${data.todo ? yellow + this.#symbols.todo : red + this.#symbols.fail}${name} `
    message += `${description ? `- ${description}. ` : ''}${gray}(${data.details.duration_ms}ms)${reset}`
    message += `${data.todo ? this.#todo(data) : ''}\n`

    if (!description || error.failureType === 'hookFailed') {
      /* c8 ignore next - else */
      message += this.#error(error.cause ?? error.message, data.nesting + 2)
    }

    return message
  }

  diagnostic(data: Diagnostic, depth: number = data.nesting + 2): string {
    const { blue, gray, reset } = this.#colors

    return data.message
      .split('\n')
      .map((line, i) => {
        return this.line(
          depth,
          i === 0 ? `${blue}${this.#symbols.diagnostic}${line}` : `${gray}  ${reset}${blue}${line}`
        )
      })
      .join('')
  }

  empty(): string {
    const { blue } = this.#colors

    return `\n${blue}${this.#symbols.rightArrow}No tests to run or all test might have been skipped or excluded.\n\n`
  }

  summary(summary: TestSummary, files: number): string {
    const { normal, blue, green, red, reset, bold } = this.#colors
    const { passed, tests, skipped, todo, cancelled } = summary.counts

    let message = `${blue}${this.#symbols.rightArrow}${bold}Execution ${bold}`
    message += summary.success ? `${green}PASSED` : `${red}FAILED`
    message += `${reset}${blue} after ${bold}${this.#formatDuration(summary.duration_ms)}${normal}`
    message += ` with ${bold}${passed} ${this.#pluralize('test', passed)}${normal}`
    message += ` passing out of ${bold}${tests} ${this.#pluralize('test', tests)}${normal}`
    message += ` over ${bold}${files} ${this.#pluralize('file', files)}${normal}`

    const nonExecuted = []

    if (skipped > 0) {
      nonExecuted.push(
        `${bold}${skipped} ${this.#pluralize('test', skipped)}${normal} ${this.#pastBeingVerb(skipped)} skipped`
      )
    }

    if (cancelled > 0) {
      nonExecuted.push(
        `${bold}${cancelled} ${this.#pluralize('test', cancelled)}${normal} ${this.#pastBeingVerb(cancelled)} cancelled`
      )
    }

    if (todo > 0) {
      nonExecuted.push(
        `${bold}${todo} ${this.#pluralize('test', todo)}${normal} ${this.#pastBeingVerb(todo)} marked as TODO`
      )
    }

    return message + (nonExecuted.length > 0 ? ` (${this.#niceJoin(nonExecuted)}).` : '.')
  }

  failures(failures: Failures, failedFiles: Set<string>): string {
    if (failedFiles.size === 0) {
      return ''
    }

    const { red, gray, reset, bold, normal } = this.#colors
    const { rightArrow, fail } = this.#symbols
    let message = '\n'

    if (failures.size > 0) {
      message += `\n${red}${bold}${fail}Failed tests:\n${this.line(1)}${reset}`
    }

    let first = true
    for (const [file, entries] of failures) {
      const relativeFile = relative(this.#cwd, file)

      if (!first) {
        message += this.line(2)
      }

      first = false
      message += this.line(1, `${gray}${rightArrow}${bold}${relativeFile}${reset}`) + this.line(2)

      for (const { fullName, line } of entries) {
        message += this.line(2, `${gray}-${reset} ${bold}${fullName}${normal} ${gray}(${relativeFile}:${line})${reset}`)
      }
    }

    message += `\n${red}${bold}${fail}Files with failures:\n${this.line(1)}${reset}`

    for (const file of failedFiles) {
      message += this.line(1, `${gray}-${reset} ${bold}${relative(this.#cwd, file)}${normal}`)
    }

    return message
  }

  #todo(data: TestResult): string {
    const { reset, bold, normal } = this.#colors
    const reason = typeof data.todo === 'string' ? `:${normal} ${data.todo}` : ''

    return ` ${bold}# TODO${reason}${reset}`
  }

  // Failure types that are summarized on the test line. All the others only show the error which caused them.
  #describeFailure(error: TestError): string | undefined {
    switch (error.failureType) {
      case 'callbackAndPromisePresent':
        return 'Test both accepted a callback but returned a Promise'
      case 'cancelledByParent':
        return 'Test cancelled by its parent'
      /* c8 ignore next 2 - Hard to test */
      case 'testAborted':
        return 'Test aborted'
      /* c8 ignore next 2 - Hard to test */
      case 'parentAlreadyFinished':
        return 'Parent test already completed'
      case 'subtestsFailed': {
        /* c8 ignore next - else */
        const amount = parseInt(error.message?.match(SUBTESTS_FAILED)?.[1] ?? '0', 10)
        return `${amount} ${this.#pluralize('subtest', amount)} failed`
      }
      case 'testTimeoutFailure':
        /* c8 ignore next - else */
        return `Test timed out after ${parseInt(error.message?.match(TIMEOUT_MATCHER)?.[1] ?? '0', 10)}ms`
      case 'hookFailed':
        /* c8 ignore next - else */
        return `Error while running ${error.message?.match(FAILED_HOOK_MATCHER)?.[1] ?? 'unknown'} hook`
      default:
        return undefined
    }
  }

  // The process of a file which fails without failed tests has either crashed or exited with a non zero code.
  #describeExit(error: TestError): string | undefined {
    /* c8 ignore next 3 - Hard to test */
    if (error.signal) {
      return `Process killed by signal ${error.signal}`
    }

    /* c8 ignore next - else */
    return typeof error.exitCode === 'number' ? `Process exited with code ${error.exitCode}` : undefined
  }

  #pastBeingVerb(count: number): string {
    return count === 1 ? 'was' : 'were'
  }

  #pluralize(word: string, count: number): string {
    return `${word}${count > 1 || (count > 0 && count < 1) ? 's' : ''}`
  }

  #niceJoin(items: string[]): string {
    if (items.length < 3) {
      return items.join(' and ')
    }

    return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
  }

  #formatDuration(duration: number): string {
    duration /= 1000
    const message: string[] = []

    if (duration >= 3600) {
      const hours = Math.floor(duration / 3600)
      message.push(`${hours} ${this.#pluralize('hour', hours)}`)
      duration = duration % 3600
    }

    if (duration >= 60) {
      const minutes = Math.floor(duration / 60)
      message.push(`${minutes} ${this.#pluralize('minute', minutes)}`)
      duration = duration % 60
    }

    const digits = Math.round(duration) !== duration ? 3 : 0
    message.push(`${duration.toFixed(digits)} ${this.#pluralize('second', duration)}`)

    return this.#niceJoin(message)
  }

  #error(error: Error | string, depth: number): string {
    if (typeof error !== 'string') {
      error = inspect(error, { colors: false, customInspect: true, depth: 10 })
    }

    const gutter = this.gutter(depth)
    const lines = error.split(/\r?\n/).map(line => (line ? gutter + line : line))

    return `${gutter}\n${lines.join('\n')}\n${gutter}\n`
  }
}
