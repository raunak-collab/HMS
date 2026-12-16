import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  Hotel,
  Search,
  Printer,
} from "lucide-react";

import {
  formatPrice,
  getPublicError,
  lookupPublicReservation,
} from "../../lib/publicBooking.js";

export default function PublicReservationLookup() {
  const { slug } = useParams();

  const [reference, setReference] = useState("");
  const [phone, setPhone] = useState("");
  const [reservation, setReservation] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();

    setLoading(true);
    setError("");
    setReservation(null);

    try {
      const result = await lookupPublicReservation(slug, {
        reservation_reference: reference.trim().toUpperCase(),
        phone: phone.trim(),
      });

      setReservation(result);
    } catch (err) {
      setError(getPublicError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-12">
      <div className="mx-auto max-w-3xl">

        <Link
          to={`/book/${encodeURIComponent(slug)}`}
          className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft size={17} />
          Back to hotel
        </Link>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">

          <div className="text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
              <Hotel size={27} />
            </div>

            <h1 className="mt-5 text-2xl font-bold text-slate-900">
              Find your reservation
            </h1>

            <p className="mt-2 text-sm text-slate-500">
              Enter your reservation reference and registered phone number.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">

            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">
                Reservation reference
              </label>

              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="RG-XXXXXXXXXXXX"
                required
                maxLength={40}
                className="h-12 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">
                Registered phone number
              </label>

              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Enter your booking phone number"
                required
                maxLength={25}
                className="h-12 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-teal-600"
              />
            </div>

            {error && (
              <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Search size={17} />
              {loading ? "Searching..." : "Find booking"}
            </button>
          </form>
        </div>

        {reservation && (
          <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">

            <div className="flex items-center gap-3 border-b border-slate-100 pb-5">
              <CheckCircle2 className="text-emerald-600" size={28} />

              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Reservation found
                </h2>
                <p className="text-sm text-slate-500">
                  Your booking details are shown below.
                </p>
              </div>
            </div>

            <div className="mt-6 rounded-xl bg-slate-50 p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Reservation reference
              </p>

              <p className="mt-2 break-all text-xl font-bold text-slate-900">
                {reservation.reservation_reference}
              </p>
            </div>

            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-500">Guest name</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {reservation.guest?.full_name}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Phone</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {reservation.guest?.phone}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Check-in</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {reservation.check_in}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Check-out</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {reservation.check_out}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Rooms</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {reservation.room_count}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Booking status</p>
                <p className="mt-1 font-semibold text-slate-900">
                  {reservation.booking_status}
                </p>
              </div>
            </div>

            <div className="mt-7 border-t border-slate-100 pt-6">
              <h3 className="font-bold text-slate-900">Room details</h3>

              <div className="mt-4 space-y-3">
                {reservation.rooms?.map((room, index) => (
                  <div
                    key={index}
                    className="flex flex-wrap justify-between gap-3 rounded-xl border border-slate-100 p-4"
                  >
                    <div>
                      <p className="font-semibold text-slate-800">
                        Room {index + 1} · {room.room_type}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        {room.rate_plan_name || "Rate plan"}
                        {room.meal_plan ? ` · ${room.meal_plan}` : ""}
                      </p>

                      <p className="mt-1 text-xs text-slate-500">
                        Status: {room.booking_status}
                      </p>
                    </div>

                    <p className="font-bold text-slate-900">
                      {formatPrice(room.room_total)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-6">
              <p className="text-sm font-medium text-slate-500">
                Total room amount
              </p>

              <p className="text-xl font-bold text-slate-900">
                {formatPrice(reservation.total_room_amount)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="mt-7 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white hover:bg-slate-700"
            >
              <Printer size={17} />
              Print / Save as PDF
            </button>

          </section>
        )}
      </div>
    </main>
  );
}
