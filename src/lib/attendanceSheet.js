import { callWorker } from './notifications'

// Asks the worker to rebuild that month's tab in the attendance Google Sheet.
export function syncAttendanceSheet(month) {
  return callWorker('/sync-attendance', { month })
}

// Fire-and-forget version used after check-ins; the daily sync catches anything missed.
export function queueAttendanceSync(date) {
  syncAttendanceSheet(date.slice(0, 7)).catch((err) => console.warn('Sheet sync failed', err))
}
