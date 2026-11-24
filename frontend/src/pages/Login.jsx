
import { useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Hotel,
  LockKeyhole,
  Mail,
  ShieldCheck,
} from "lucide-react";

import { useAuth } from "../context/useAuth.js";
import ErrorBanner from "../components/ErrorBanner.jsx";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const successMessage = location.state?.message;
  const [params] = useSearchParams();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Preserve the original redirect destination.
  const destination =
    location.state?.from?.pathname || params.get("from") || "/";

  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const isPasswordValid = password.length >= 8;

  const canSubmit = isEmailValid && isPasswordValid && !busy;

  async function handleSubmit(event) {
    event.preventDefault();

    if (busy) return;

    setBusy(true);
    setError("");

    try {
      const result = await login(email.trim(), password);

      if (result.ok) {
        navigate(destination, { replace: true });
      } else {
        setError(result.message);
        setBusy(false);
      }
    } catch {
      setError("Unable to sign in right now. Please try again.");
      setBusy(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-(--border) bg-(--surface) py-3 pl-11 pr-4 text-sm text-(--text-primary) outline-none transition-all duration-300 placeholder:text-(--text-muted) focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 hover:border-brand-500/50 motion-reduce:transition-none";

  return (
    <main className="relative grid min-h-screen overflow-hidden bg-(--app-bg) lg:grid-cols-[1.05fr_0.95fr]">

      {/* Decorative background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-40 -top-40 h-96 w-96 rounded-full bg-brand-500/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-48 -right-40 h-120 w-120 rounded-full bg-brand-500/10 blur-3xl"
      />

      {/* Left brand panel */}
      <section className="relative hidden flex-col justify-between overflow-hidden border-r border-(--border) bg-(--surface-muted) p-10 lg:flex xl:p-14">

        <div className="relative z-10 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/20">
            <Hotel size={23} strokeWidth={2.2} />
          </div>

          <div>
            <p className="text-base font-bold tracking-tight text-(--text-primary)">
              Hotel Management
            </p>
            <p className="text-xs font-medium text-(--text-muted)">
              Management Platform
            </p>
          </div>
        </div>

        <div className="relative z-10 my-12 max-w-xl">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-brand-500/20 bg-brand-500/5 px-3 py-1.5 text-xs font-semibold text-brand-600">
            <ShieldCheck size={14} />
            Secure hotel management
          </div>

          <h1 className="text-4xl font-bold leading-[1.15] tracking-tight text-(--text-primary) xl:text-5xl">
            Everything your hotel needs,
            <span className="mt-2 block text-brand-600">
              in one place.
            </span>
          </h1>

          <p className="mt-6 max-w-md text-base leading-7 text-(--text-secondary)">
            Manage daily operations, bookings, guests, rooms and your team
            through one streamlined management experience.
          </p>

          {/* Decorative dashboard illustration */}
          <div className="mt-12 rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card) transition-transform duration-300 hover:-translate-y-1 motion-reduce:transition-none">
            <div className="flex items-center justify-between border-b border-(--border) pb-4">
              <div>
                <p className="text-sm font-semibold text-(--text-primary)">
                  Hotel workspace
                </p>
                <p className="mt-1 text-xs text-(--text-muted)">
                  Your operations, connected.
                </p>
              </div>

              <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-600">
                <Hotel size={18} />
              </div>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-3">
              {["Bookings", "Rooms", "Guests"].map((item) => (
                <div
                  key={item}
                  className="rounded-xl border border-(--border) bg-(--surface-muted) p-3"
                >
                  <div className="mb-3 h-2 w-8 rounded-full bg-brand-500/30" />
                  <p className="text-xs font-semibold text-(--text-primary)">
                    {item}
                  </p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-(--border)">
                    <div className="h-full w-2/3 rounded-full bg-brand-500/60" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-(--text-muted)">
          Secure access to your hotel's workspace.
        </p>
      </section>

      {/* Right login section */}
      <section className="relative flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">

        <div className="w-full max-w-md">

          {/* Mobile brand */}
          <div className="mb-10 flex items-center justify-start gap-3 lg:hidden">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/20">
              <Hotel size={23} />
            </div>

            <div>
              <p className="text-base font-bold text-(--text-primary)">
                Hotel Management
              </p>
              <p className="text-xs text-(--text-muted)">
                Management Platform
              </p>
            </div>
          </div>

          {/* Form heading */}
          <div className="mb-8">
            <div className="mb-5 grid h-12 w-12 place-items-center rounded-2xl border border-brand-500/20 bg-brand-500/10 text-brand-600">
              <LockKeyhole size={22} />
            </div>

            <p className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-brand-600">
              Welcome back
            </p>

            <h2 className="text-3xl font-bold tracking-tight text-(--text-primary)">
              Sign in to your account
            </h2>

            <p className="mt-2 text-sm leading-6 text-(--text-secondary)">
              Enter your credentials to access your hotel workspace.
            </p>
          </div>

          {/* Login form */}
          <form
            onSubmit={handleSubmit}
            className="space-y-5 rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card) transition-shadow duration-300 hover:shadow-lg sm:p-7 motion-reduce:transition-none"
          >
            {/* Session expired */}
            {params.get("expired") && !error && (
              <div
                role="alert"
                className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
              >
                <LockKeyhole size={17} className="mt-0.5 shrink-0" />
                <p>
                  Your session expired. Please sign in again.
                </p>
              </div>
            )}

            {/* Success message */}
            {successMessage && (
              <div
                role="status"
                className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
              >
                {successMessage}
              </div>
            )}

            <ErrorBanner message={error} />

            {/* Email */}
            <div>
              <label
                htmlFor="email"
                className="mb-2 block text-sm font-semibold text-(--text-primary)"
              >
                Email address
              </label>

              <div className="relative">
                <Mail
                  size={18}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-(--text-muted)"
                />

                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => setEmailTouched(true)}
                  aria-invalid={emailTouched && email.length > 0 && !isEmailValid}
                  className={`${inputClass} ${emailTouched && email.length > 0 && !isEmailValid
                    ? "border-red-400 focus:border-red-500 focus:ring-red-500/10"
                    : ""
                    }`}
                  placeholder="you@hotel.com"
                />
              </div>

              {emailTouched && email.length > 0 && !isEmailValid && (
                <p className="mt-2 text-xs text-red-500">
                  Please enter a valid email address.
                </p>
              )}
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="password"
                className="mb-2 block text-sm font-semibold text-(--text-primary)"
              >
                Password
              </label>

              <div className="relative">
                <LockKeyhole
                  size={18}
                  className="pointer-events-none absolute left-3.5 top-6 -translate-y-1/2 text-(--text-muted)"
                />

                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onBlur={() => setPasswordTouched(true)}
                  aria-invalid={
                    passwordTouched && password.length > 0 && !isPasswordValid
                  }
                  className={`${inputClass} pr-12 ${passwordTouched && password.length > 0 && !isPasswordValid
                      ? "border-red-400 focus:border-red-500 focus:ring-red-500/10"
                      : ""
                    }`}
                  placeholder="Enter your password"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-3 top-6 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-(--text-muted) transition-colors hover:bg-(--surface-muted) hover:text-(--text-primary) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 motion-reduce:transition-none"
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>

              {passwordTouched && password.length > 0 && !isPasswordValid && (
                <p className="mt-2 text-xs text-red-500">
                  Password must contain at least 8 characters.
                </p>
              )}

              {password.length >= 8 && (
                <p className="mt-2 text-xs text-green-600">
                  Password length requirement satisfied.
                </p>
              )}
            </div>
            {/* Submit */}

            <button
              type="submit"
              disabled={!canSubmit}
              className="group flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3.5 text-sm font-semibold text-white shadow-md shadow-brand-600/15 transition-all duration-300 hover:-translate-y-0.5 hover:bg-brand-700 hover:shadow-lg active:translate-y-0 disabled:cursor-not-allowed disabled:translate-y-0 disabled:bg-(--surface-muted) disabled:text-(--text-muted) disabled:shadow-none disabled:opacity-80 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/25 motion-reduce:transition-none"
            >
              {busy ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current/30 border-t-current" />
                  Signing in...
                </>
              ) : (
                <>
                  Sign in to workspace
                  <ArrowRight
                    size={17}
                    className="transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none"
                  />
                </>
              )}
            </button>


            <div className="flex items-center justify-center gap-2 pt-1 text-xs text-(--text-muted)">
              <ShieldCheck size={14} />
              Your account is protected with secure authentication.
            </div>
          </form>

          {/* Registration link */}
          <p className="mt-7 text-center text-sm text-(--text-secondary)">
            Don't have a hotel account?{" "}
            <Link
              to="/register"
              className="font-semibold text-brand-600 underline-offset-4 transition-colors hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 motion-reduce:transition-none"
            >
              Register your hotel
            </Link>
          </p>

          <p className="mt-10 text-center text-xs text-(--text-muted)">
            Hotel Management System
          </p>
        </div>
      </section>
    </main>
  );
}
