/**
 * A stand-in for the screens still to be built. It exists so the navigation
 * works end to end from day one - clicking a link should never 404 just
 * because the page has not been written yet.
 */
export default function Placeholder({ title }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <h1 className="text-lg font-semibold text-slate-800">{title}</h1>
      <p className="mt-2 text-sm text-slate-500">
        This screen is coming in the next pass.
      </p>
    </div>
  )
}
