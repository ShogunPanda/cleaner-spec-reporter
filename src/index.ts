import type { Callback, ReporterEvent } from './types.ts'
import { Transform } from 'node:stream'
import { styleText } from 'node:util'
import { ReportFormatter } from './formatter.ts'
import { Reporter } from './reporter.ts'

export * from './formatter.ts'
export * from './reporter.ts'
export * from './types.ts'

export class TestReporter extends Transform {
  #formatter: ReportFormatter
  #reporter: Reporter

  constructor() {
    super({ writableObjectMode: true })

    /* c8 ignore next - else */
    const cwd = process.env.TEST_ROOT ?? process.cwd()

    // styleText only styles its input when Node.js would use colors on the stream, honoring NO_COLOR and FORCE_COLOR.
    const colorize = styleText('red', '-', { stream: process.stdout }) !== '-'

    this.#formatter = new ReportFormatter(cwd, colorize)
    this.#reporter = new Reporter(this.#formatter)
  }

  _transform(event: ReporterEvent, _encoding: string, callback: Callback<string>): void {
    callback(null, this.#reporter.report(event) + this.#formatter.reset)
  }

  _flush(callback: Callback<string>): void {
    callback(null, this.#reporter.finish())
  }
}

export default TestReporter
