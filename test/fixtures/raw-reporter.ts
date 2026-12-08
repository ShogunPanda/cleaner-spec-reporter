import type { Callback, TestError, TestReport } from '../../src/index.ts'
import { Transform } from 'node:stream'

export class TestReporter extends Transform {
  constructor() {
    // c8 ignore next
    super({ writableObjectMode: true })
  }

  _transform(raw: TestReport, _encoding: string, callback: Callback<string>): void {
    if (raw.data) {
      if (raw.data.message?.startsWith('duration_ms ')) {
        raw.data.message = 'duration_ms 1000'
      }

      if (raw.data.file) {
        raw.data.file = raw.data.file.replace(process.cwd(), '/cleaner-spec-reporter')
      }

      // The duration of the summary is shown by the reporter, so it must be stable but still realistic.
      raw.data.duration_ms = raw.type === 'test:summary' ? 1000 : 1

      // The messages of a file are only recognized by its location, which never changes, so it is kept.
      if (raw.type !== 'test:diagnostic' || raw.data.line !== 1 || raw.data.column !== 1) {
        raw.data.line = 0
        raw.data.column = 0
      }

      if (raw.data.details) {
        raw.data.details.duration_ms = 1

        if (raw.data.details.error) {
          raw.data.details.error = this.serializeError(raw.data.details.error as TestError) as unknown as TestError
        }
      }
    }

    callback(null, JSON.stringify(raw) + '\n')
  }

  serializeError(error: TestError): object {
    const serialized: Record<string, any> = {
      message: error.message ?? error.cause,
      code: error.code,
      failureType: error.failureType
    }

    if (error.stack) {
      serialized.stack = this.sanitizeOutput(error.stack!)
    }

    serialized.message = error.message ?? error.cause

    // Only the errors of crashed files have these.
    if (error.exitCode !== undefined) {
      serialized.exitCode = error.exitCode
      serialized.signal = error.signal
    }

    if (error.cause && typeof error.cause !== 'string') {
      serialized.cause = this.serializeError(error.cause as TestError)
    }

    return serialized
  }

  sanitizeOutput(output: string): string {
    return output
      .replaceAll(/ +$/gm, '')
      .replaceAll(process.cwd(), '/cleaner-spec-reporter')
      .replaceAll(/:\d+:\d+\)/g, ':0:0)')
      .replaceAll(/:\d+\)/g, ':0)')
      .trim()
  }
}

export default TestReporter
