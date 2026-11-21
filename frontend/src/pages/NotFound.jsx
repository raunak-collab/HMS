import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <div className="grid min-h-full place-items-center p-10 text-center">
      <div>
        <p className="text-5xl font-semibold text-slate-300">404</p>
        <h1 className="mt-3 text-lg font-semibold text-slate-800">
          That page does not exist
        </h1>
        <Link
          to="/"
          className="mt-4 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          Back to the dashboard
        </Link>
      </div>
    </div>
  )
}
