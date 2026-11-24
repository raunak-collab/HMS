
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Hotel,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useAuth } from "../context/useAuth.js";
import ErrorBanner from "../components/ErrorBanner.jsx";

export default function Register() {
  const navigate = useNavigate();
  const { register } = useAuth();

  const [form, setForm] = useState({
    hotel_name: "",
    full_name: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  function handleChange(e) {
    setForm((prev) => ({
      ...prev,
      [e.target.name]: e.target.value,
    }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (form.password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setBusy(true);

    const result = await register({
      hotel_name: form.hotel_name.trim(),
      full_name: form.full_name.trim(),
      email: form.email.trim(),
      password: form.password,
    });

    setBusy(false);

    if (!result.ok) {
      setError(result.message || "Registration failed.");
      return;
    }

    navigate("/login", {
      replace: true,
      state: { message: "Hotel registered successfully. Please log in." },
    });
  }


  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(
    form.email.trim()
  );

  const isPasswordValid = form.password.length >= 8;
  const isConfirmPasswordValid =
    form.confirmPassword.length > 0 &&
    form.password === form.confirmPassword;

  const canSubmit =
    form.hotel_name.trim().length > 0 &&
    form.full_name.trim().length > 0 &&
    isEmailValid &&
    isPasswordValid &&
    isConfirmPasswordValid &&
    !busy;

  const fieldClass =
    "w-full rounded-xl border border-(--border) bg-(--surface) py-3.5 pl-11 pr-4 text-sm text-(--text-primary) outline-none placeholder:text-(--text-muted) hms-transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 motion-reduce:transition-none";

  const labelClass =
    "mb-2 block text-[13px] font-semibold text-(--text-primary)";

  const fields = [
    {
      name: "hotel_name",
      label: "Hotel name",
      placeholder: "e.g. Grand Palace Hotel",
      type: "text",
      icon: Building2,
      autoComplete: "organization",
    },
    {
      name: "full_name",
      label: "Owner / Admin name",
      placeholder: "Enter your full name",
      type: "text",
      icon: UserRound,
      autoComplete: "name",
    },
    {
      name: "email",
      label: "Admin email",
      placeholder: "admin@yourhotel.com",
      type: "email",
      icon: Mail,
      autoComplete: "email",
    },
  ];

  return (
    <div className="min-h-screen bg-(--app-bg) lg:grid lg:grid-cols-[0.95fr_1.05fr]">
      {/* Left branding panel */}
      <aside className="relative hidden min-h-screen overflow-hidden bg-[#101827] px-10 py-10 text-white lg:flex lg:flex-col xl:px-16">
        <div className="absolute -left-32 top-32 h-96 w-96 rounded-full bg-brand-600/20 blur-[100px]" />
        <div className="absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-brand-400/15 blur-[100px]" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500 shadow-lg shadow-brand-500/25">
            <Hotel size={23} strokeWidth={2.2} />
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight">HMS</p>
            <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-400">
              Hotel Management
            </p>
          </div>
        </div>

        <div className="relative z-10 my-auto max-w-xl py-16">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-brand-200">
            <Sparkles size={14} />
            Start managing smarter
          </div>

          <h1 className="text-4xl font-bold leading-[1.2] tracking-tight xl:text-5xl">
            Your hotel.
            <br />
            Your workspace.
            <br />
            <span className="text-brand-300">One smart platform.</span>
          </h1>

          <p className="mt-6 max-w-md text-sm leading-7 text-slate-400 xl:text-base">
            Bring your hotel operations together. Manage bookings, rooms,
            guests, staff and daily activities from one organized workspace.
          </p>

          <div className="mt-12 space-y-5">
            {[
              "A separate workspace for your hotel",
              "Centralized hotel operations",
              "One administrator account to get started",
            ].map((item) => (
              <div key={item} className="flex items-center gap-3">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-400/10 text-emerald-300">
                  <CheckCircle2 size={15} />
                </div>
                <span className="text-sm text-slate-300">{item}</span>
              </div>
            ))}
          </div>

          <div className="mt-14 rounded-2xl border border-white/10 bg-white/[0.05] p-5 backdrop-blur-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300">
                <ShieldCheck size={20} />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">
                  Your workspace stays separate
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Your hotel's data belongs to your hotel workspace.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-500">
          © {new Date().getFullYear()} HMS. Hotel operations, simplified.
        </p>
      </aside>

      {/* Registration section */}
      <main className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-8 lg:px-10">
        <div className="w-full max-w-[490px]">
          {/* Mobile brand */}
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white shadow-lg shadow-brand-600/20">
              <Hotel size={21} />
            </div>
            <div>
              <p className="font-bold tracking-tight text-(--text-primary)">
                HMS
              </p>
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-(--text-muted)">
                Hotel Management
              </p>
            </div>
          </div>

          <div className="mb-7">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-brand-500/15 bg-brand-500/5 px-3 py-1.5 text-xs font-semibold text-brand-600">
              <Sparkles size={13} />
              Create your workspace
            </div>

            <h2 className="text-3xl font-bold tracking-tight text-(--text-primary)">
              Register your hotel
            </h2>

            <p className="mt-2 text-sm leading-6 text-(--text-secondary)">
              Get started by creating your hotel workspace and administrator
              account.
            </p>
          </div>

          <div className="rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card) sm:p-7">
            <ErrorBanner message={error} />

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Basic details */}
              <div>
                <div className="mb-4 flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600">
                    <Building2 size={15} />
                  </div>
                  <h3 className="text-sm font-bold text-(--text-primary)">
                    Hotel information
                  </h3>
                </div>

                <div className="space-y-4">
                  {fields.map((field) => {
                    const Icon = field.icon;

                    return (
                      <div key={field.name}>
                        <label
                          htmlFor={field.name}
                          className={labelClass}
                        >
                          {field.label}
                        </label>

                        <div className="relative">
                          <Icon
                            size={17}
                            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-(--text-muted)"
                          />
                          <input
                            id={field.name}
                            className={fieldClass}
                            name={field.name}
                            type={field.type}
                            value={form[field.name]}
                            onChange={handleChange}
                            placeholder={field.placeholder}
                            autoComplete={field.autoComplete}
                            required
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-(--border)" />

              {/* Security details */}
              <div>
                <div className="mb-4 flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600">
                    <ShieldCheck size={15} />
                  </div>
                  <h3 className="text-sm font-bold text-(--text-primary)">
                    Account security
                  </h3>
                </div>

                <div className="space-y-4">
                  <div>
                    <label htmlFor="password" className={labelClass}>
                      Password
                    </label>

                    <div className="relative">
                      <LockKeyhole
                        size={17}
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-(--text-muted)"
                      />

                      <input
                        id="password"
                        className={`${fieldClass} pr-12`}
                        type={showPassword ? "text" : "password"}
                        name="password"
                        value={form.password}
                        onChange={handleChange}
                        placeholder="Minimum 8 characters"
                        autoComplete="new-password"
                        required
                      />

                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-(--text-muted) hms-transition hover:text-(--text-primary)"
                      >
                        {showPassword ? (
                          <EyeOff size={17} />
                        ) : (
                          <Eye size={17} />
                        )}
                      </button>
                    </div>

                    <p className="mt-2 text-xs text-(--text-muted)">
                      Use at least 8 characters for your password.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="confirmPassword"
                      className={labelClass}
                    >
                      Confirm password
                    </label>

                    <div className="relative">
                      <ShieldCheck
                        size={17}
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-(--text-muted)"
                      />

                      <input
                        id="confirmPassword"
                        className={`${fieldClass} pr-12`}
                        type={showConfirmPassword ? "text" : "password"}
                        name="confirmPassword"
                        value={form.confirmPassword}
                        onChange={handleChange}
                        placeholder="Re-enter your password"
                        autoComplete="new-password"
                        required
                      />

                      <button
                        type="button"
                        onClick={() =>
                          setShowConfirmPassword((prev) => !prev)
                        }
                        aria-label={
                          showConfirmPassword
                            ? "Hide confirm password"
                            : "Show confirm password"
                        }
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-(--text-muted) hms-transition hover:text-(--text-primary)"
                      >
                        {showConfirmPassword ? (
                          <EyeOff size={17} />
                        ) : (
                          <Eye size={17} />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={!canSubmit}
                className="group flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-3.5 text-sm font-semibold text-white shadow-lg shadow-brand-600/15 hms-transition hover:bg-brand-700 hover:shadow-brand-600/25 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none motion-reduce:transition-none"
              >
                {busy ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    Creating your hotel...
                  </>
                ) : (
                  <>
                    Create Hotel Account
                    <ArrowRight
                      size={17}
                      className="hms-transition group-hover:translate-x-1 motion-reduce:transition-none"
                    />
                  </>
                )}
              </button>
            </form>

            <div className="my-6 flex items-center gap-3">
              <div className="h-px flex-1 bg-(--border)" />
              <span className="text-[11px] font-medium text-(--text-muted)">
                ALREADY HAVE AN ACCOUNT?
              </span>
              <div className="h-px flex-1 bg-(--border)" />
            </div>

            <Link
              to="/login"
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-(--border) px-4 py-3 text-sm font-semibold text-(--text-primary) hms-transition hover:border-brand-500/40 hover:bg-brand-500/5 hover:text-brand-600 motion-reduce:transition-none"
            >
              Sign in to your account
              <ArrowRight size={16} />
            </Link>
          </div>

          <div className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-(--text-muted)">
            <ShieldCheck size={14} />
            Your hotel gets a separate, secure workspace.
          </div>
        </div>
      </main>
    </div>
  );
}
