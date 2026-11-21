export default function Spinner({ label = 'Loading...' }) {
  return (
    <div className="flex h-full min-h-48 flex-col items-center justify-center gap-3">
      <div
        className="h-8 w-8 animate-spin rounded-full border-3 border-slate-200 border-t-brand-600"
        role="status"
        aria-label={label}
      />
      <p className="text-sm text-slate-500">{label}</p>
    </div>
  )
}
