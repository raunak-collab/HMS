/**
 * One component for every error message in the app, so a failure always looks
 * the same wherever it happens. `onRetry` is optional - offer it when retrying
 * could actually help (a failed fetch), not when it cannot (a 403).
 */
export default function ErrorBanner({ message, onRetry }) {
  if (!message) return null

  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3"
    >
      <p className="text-sm text-red-800">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 text-sm font-medium text-red-700 underline hover:text-red-900"
        >
          Try again
        </button>
      )}
    </div>
  )
}
