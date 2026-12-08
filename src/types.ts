/* c8 ignore start */
// Type-only declarations have no executable coverage.
export interface TestError extends Error {
  code: string
  failureType: string
  cause?: Error | string
  // These are only set when the failure is the one of the process of a file.
  exitCode?: number | null
  signal?: string | null
}

export type Callback<T> = (error?: Error | null, data?: T) => void

export interface TestDetails {
  duration_ms?: number
  error?: Error
}

// Loose shape of the data of any event, kept for consumers which serialize them.
export interface TestReportData {
  message?: string
  name: string
  nesting: number
  file?: string
  line?: number
  column?: number
  success?: boolean
  counts?: Record<string, number>
  details?: TestDetails
  todo: boolean | string
  skip: boolean
  duration_ms?: number
}

export interface TestReport {
  type: string
  data: TestReportData
}

export interface TestLocation {
  name: string
  nesting: number
  file?: string
  line?: number
  column?: number
}

export interface TestResult extends TestLocation {
  details: TestDetails
  todo?: boolean | string
  skip?: boolean | string
}

export interface FailedTestDetails extends TestDetails {
  error: TestError
}

export interface FailedTest extends TestResult {
  details: FailedTestDetails
}

export interface Diagnostic {
  message: string
  nesting: number
  file?: string
  line?: number
  column?: number
  // Not available in all the supported Node.js versions.
  kind?: string
}

export interface TestOutput {
  message: string
  file?: string
}

export interface TestCounts {
  tests: number
  suites: number
  passed: number
  failed: number
  cancelled: number
  skipped: number
  todo: number
  topLevel: number
}

export interface TestSummary {
  counts: TestCounts
  duration_ms: number
  success: boolean
  file?: string
}

export interface FailureLocation {
  fullName: string
  line?: number
}

export type Failures = Map<string, FailureLocation[]>

interface ReporterEventData {
  'test:enqueue': TestLocation
  'test:start': TestLocation
  'test:pass': TestResult
  'test:fail': FailedTest
  'test:diagnostic': Diagnostic
  'test:stdout': TestOutput
  'test:stderr': TestOutput
  'test:summary': TestSummary
}

// The events the reporter handles, all the others are ignored.
export type ReporterEvent = {
  [Type in keyof ReporterEventData]: { type: Type; data: ReporterEventData[Type] }
}[keyof ReporterEventData]
