import type { ReportFormatter } from './formatter.ts'
import type { Diagnostic, FailedTest, Failures, ReporterEvent, TestLocation, TestResult, TestSummary } from './types.ts'

const SUMMARY_DIAGNOSTIC = /^(tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\s+\d+(\.\d+)?$/

// Tracks the state of the run and decides what to show and where, delegating how to show it to the formatter.
export class Reporter {
  #formatter: ReportFormatter
  #files: Set<string>
  #failures: Failures
  #failedFiles: Set<string>
  #passedFiles: number
  #crashedFiles: number
  #names: string[]
  #nesting: number
  #currentFile: string
  #diagnosticShown: boolean
  #fileDiagnosticShown: boolean
  #lastTest: TestResult | undefined
  #summary: TestSummary | undefined
  #fileSummary: TestSummary | undefined

  constructor(formatter: ReportFormatter) {
    this.#formatter = formatter
    this.#files = new Set()
    this.#failures = new Map()
    this.#failedFiles = new Set()
    this.#passedFiles = 0
    this.#crashedFiles = 0
    this.#names = []
    this.#nesting = 0
    this.#currentFile = ''
    this.#diagnosticShown = false
    this.#fileDiagnosticShown = false
    this.#lastTest = undefined
    this.#summary = undefined
    this.#fileSummary = undefined
  }

  report(event: ReporterEvent): string {
    switch (event.type) {
      case 'test:enqueue':
        if (event.data.file) {
          this.#files.add(event.data.file)
        }

        return ''
      /* c8 ignore next 3 */
      case 'test:stderr':
      case 'test:stdout':
        return event.data.message
      case 'test:start':
        return this.#start(event.data)
      case 'test:pass':
        // Only files without tests are reported on their own when they pass.
        if (this.#isFile(event.data)) {
          this.#passedFiles++
          return ''
        }

        return this.#end(event.data, this.#formatter.pass(event.data), false)
      case 'test:fail':
        return this.#fail(event.data)
      case 'test:diagnostic':
        // The runner also emits its summary as diagnostic messages, but the metrics come from the summary event.
        if (this.#isSummary(event.data)) {
          return ''
        }

        return this.#diagnostic(event.data)
      case 'test:summary':
        // With process isolation the summaries of each file precede the one of the whole run.
        if (event.data.file === undefined) {
          this.#summary = event.data
        } else {
          this.#fileSummary = event.data
        }

        return ''
      default:
        return ''
    }
  }

  finish(): string {
    const formatter = this.#formatter

    // No file were executed
    if (!this.#currentFile && this.#failedFiles.size === 0) {
      return formatter.empty()
    }

    // A file which is run without the --test flag only emits its own summary.
    const summary = this.#summary ?? (this.#files.size === 1 ? this.#fileSummary : undefined)
    const execution = summary ? formatter.summary(this.#excludeFiles(summary), this.#files.size) : ''

    return `\n${execution}${formatter.failures(this.#failures, this.#failedFiles)}\n\n`
  }

  // Node.js counts as a test each file which is reported on its own, either as it has no tests or as it crashed.
  #excludeFiles(summary: TestSummary): TestSummary {
    const { tests, passed } = summary.counts
    const files = this.#passedFiles + this.#crashedFiles

    return { ...summary, counts: { ...summary.counts, tests: tests - files, passed: passed - this.#passedFiles } }
  }

  #start(data: TestLocation): string {
    if (this.#isFile(data)) {
      return ''
    }

    const formatter = this.#formatter
    const depth = data.nesting + 1
    let message = ''

    if (data.file !== this.#currentFile) {
      if (this.#currentFile) {
        message += formatter.line(depth)
      }

      this.#currentFile = data.file!
      this.#diagnosticShown = false
      this.#fileDiagnosticShown = false
      this.#lastTest = undefined
      message += formatter.file(data.file!)
    } else if (this.#diagnosticShown || this.#fileDiagnosticShown) {
      message += formatter.line(this.#fileDiagnosticShown ? 1 : depth + 1)
      this.#diagnosticShown = false
      this.#fileDiagnosticShown = false
    }

    // The parent is only shown as a group once its first subtest starts.
    if (data.nesting > this.#nesting) {
      message += formatter.group(this.#names[data.nesting - 1], data.nesting - 1)
    }

    this.#names[data.nesting] = data.name
    this.#nesting = data.nesting

    return message
  }

  #fail(data: FailedTest): string {
    const file = this.#isFile(data)

    if (file) {
      this.#failedFiles.add(data.file!)
      this.#crashedFiles++
    } else if (!data.todo) {
      // A failed TODO test does not make the run fail, so it is not listed in the final report.
      let failures = this.#failures.get(data.file!)

      if (!failures) {
        failures = []
        this.#failures.set(data.file!, failures)
      }

      const fullName = this.#formatter.fullName([...this.#names.slice(0, data.nesting), data.name])
      failures.push({ fullName, line: data.line })
      this.#failedFiles.add(data.file!)
    }

    return this.#end(data, this.#formatter.failure(data, file), file)
  }

  #diagnostic(data: Diagnostic): string {
    const formatter = this.#formatter
    const last = this.#lastTest

    /*
      The runner reports the messages of a test right after its result and with its location, while the ones of a file
      have the location of the file itself. The nesting cannot tell them apart, as it is the same for a file and for
      its top level tests.
    */
    if (
      data.nesting > 0 ||
      (last?.nesting === 0 && last.file === data.file && last.line === data.line && last.column === data.column)
    ) {
      this.#diagnosticShown = true
      return formatter.diagnostic(data)
    }

    const separator = this.#currentFile && !this.#fileDiagnosticShown ? formatter.line(1) : ''
    this.#fileDiagnosticShown = true

    return separator + formatter.diagnostic(data, 1)
  }

  #end(data: TestResult, message: string, file: boolean): string {
    const formatter = this.#formatter
    const depth = data.nesting + 1

    if (data.nesting < this.#nesting) {
      // A group has ended, separate its result from the one of the last subtest.
      message = formatter.line(depth + 1) + formatter.gutter(depth) + message
    } else if (!file) {
      message = formatter.gutter(depth) + message
    }

    this.#nesting = data.nesting
    this.#lastTest = file ? undefined : data

    return message
  }

  /*
    Newer Node.js versions which include https://github.com/nodejs/node/pull/68026 set the kind property on all diagnostic
    messages and mark their totals with it. In the older ones the totals can only be recognized by their text, which
    also hides the messages of the user which look like them.
  */
  #isSummary(data: Diagnostic): boolean {
    return 'kind' in data ? data.kind === 'summary' : SUMMARY_DIAGNOSTIC.test(data.message)
  }

  #isFile(data: TestLocation): boolean {
    return Boolean(data.file && data.file.endsWith(data.name))
  }
}
