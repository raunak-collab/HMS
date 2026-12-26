import { useEffect, useState, useRef } from "react";
import {
  Building2,
  Palette,
  ImagePlus,
  Upload,
  Trash2,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Save,
  Eye,
  Paintbrush,
} from "lucide-react";

import { api } from "../lib/api.js";
import { useBranding } from "../context/BrandingContext.jsx";
import { Select } from "../components/ui.jsx";


const THEME_PRESETS = [
  {
    value: "default",
    label: "Default",
    primary: "#358D8C",
    accent: "#50AAA7",
  },
  {
    value: "ocean",
    label: "Ocean",
    primary: "#2563EB",
    accent: "#06B6D4",
  },
  {
    value: "forest",
    label: "Forest",
    primary: "#15803D",
    accent: "#84CC16",
  },
  {
    value: "royal",
    label: "Royal",
    primary: "#6D28D9",
    accent: "#A78BFA",
  },
  {
    value: "sunset",
    label: "Sunset",
    primary: "#EA580C",
    accent: "#F59E0B",
  },
];


const THEME_PALETTES = {
  default: {
    primary_color: "#358D8C",
    accent_color: "#50AAA7",
  },
  ocean: {
    primary_color: "#2563EB",
    accent_color: "#06B6D4",
  },
  forest: {
    primary_color: "#15803D",
    accent_color: "#84CC16",
  },
  royal: {
    primary_color: "#6D28D9",
    accent_color: "#A78BFA",
  },
  sunset: {
    primary_color: "#EA580C",
    accent_color: "#F59E0B",
  },
};


const DEFAULT_BRANDING = {
  hotel_name: "",
  hotel_address: "",
  hotel_phone: "",
  gstin: "",
  state: "",
  logo_url: "",
  theme_preset: "default",
  primary_color: "#358D8C",
  accent_color: "#50AAA7",
};

export default function Settings() {
  const { branding, brandingLoading, updateBranding } = useBranding();

  const logoInputRef = useRef(null);
  const [form, setForm] = useState(DEFAULT_BRANDING);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [selectedLogo, setSelectedLogo] = useState(null);
  const [logoPreview, setLogoPreview] = useState("");
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoError, setLogoError] = useState("");
  const [logoSuccess, setLogoSuccess] = useState("");

  const [logoRemoving, setLogoRemoving] = useState(false);

  useEffect(() => {
    if (!branding) return;

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm({
      hotel_name: branding.hotel_name || "",
      hotel_address: branding.hotel_address || "",
      hotel_phone: branding.hotel_phone || "",
      gstin: branding.gstin || "",
      state: branding.state || "",
      logo_url: branding.logo_url || "",
      theme_preset: branding.theme_preset || "default",
      primary_color: branding.primary_color || "#358D8C",
      accent_color: branding.accent_color || "#50AAA7",
    });
  }, [branding]);

  useEffect(() => {
    if (!selectedLogo) {
      setLogoPreview("");
      return;
    }

    const previewUrl = URL.createObjectURL(selectedLogo);

    setLogoPreview(previewUrl);

    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [selectedLogo]);

  function handleChange(event) {
    const { name, value } = event.target;

    if (name === "theme_preset") {
      const palette = THEME_PALETTES[value];

      setForm((current) => ({
        ...current,
        theme_preset: value,
        ...(palette || {}),
      }));
    } else {
      setForm((current) => ({
        ...current,
        [name]: name === "gstin" ? value.toUpperCase() : value,
      }));
    }

    setError("");
    setSuccess("");
  }


  function handleThemePresetChange(event) {
    const selectedPreset = THEME_PRESETS.find(
      (theme) => theme.value === event.target.value
    );

    if (!selectedPreset) return;

    setForm((current) => ({
      ...current,
      theme_preset: selectedPreset.value,
      primary_color: selectedPreset.primary,
      accent_color: selectedPreset.accent,
    }));

    setError("");
    setSuccess("");
  }


  async function handleSubmit(event) {
    event.preventDefault();

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const payload = {
        hotel_name: form.hotel_name.trim(),
        hotel_address: form.hotel_address.trim() || null,
        hotel_phone: form.hotel_phone.trim() || null,
        gstin: form.gstin.trim().toUpperCase() || null,
        state: form.state.trim() || null,
        theme_preset: form.theme_preset,
        primary_color: form.primary_color,
        accent_color: form.accent_color,
      };

      const { data } = await api.put("/hotel/branding", payload);

      updateBranding(data);
      setSuccess("Hotel branding updated successfully.");
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Unable to update hotel branding. Please try again."
      );
    } finally {
      setSaving(false);
    }
  }

  function handleLogoChange(event) {
    const file = event.target.files?.[0];

    setLogoError("");
    setLogoSuccess("");

    if (!file) return;

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/avif",
    ];

    if (!allowedTypes.includes(file.type)) {
      setLogoError("Only JPG, PNG, WEBP and AVIF images are allowed.");
      event.target.value = "";
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setLogoError("Logo image must be 2 MB or smaller.");
      event.target.value = "";
      return;
    }

    setSelectedLogo(file);
  }

  async function handleLogoUpload() {
    if (!selectedLogo) {
      setLogoError("Please select a logo image first.");
      return;
    }

    setLogoUploading(true);
    setLogoError("");
    setLogoSuccess("");

    try {
      const formData = new FormData();

      formData.append("logo", selectedLogo);

      const { data } = await api.post(
        "/hotel/branding/logo",
        formData,
        {
          headers: {
            "Content-Type": "multipart/form-data",
          },
        }
      );

      updateBranding(data);

      setSelectedLogo(null);

      if (logoInputRef.current) {
        logoInputRef.current.value = "";
      }

      setLogoSuccess("Hotel logo uploaded successfully.");
    } catch (err) {
      setLogoError(
        err.response?.data?.message ||
        "Unable to upload logo. Please try again."
      );
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleLogoRemove() {
    if (!branding?.logo_url) return;

    const confirmed = window.confirm(
      "Are you sure you want to remove your hotel logo?"
    );

    if (!confirmed) return;

    setLogoRemoving(true);
    setLogoError("");
    setLogoSuccess("");

    try {
      const { data } = await api.delete("/hotel/branding/logo");

      updateBranding(data);
      setSelectedLogo(null);

      if (logoInputRef.current) {
        logoInputRef.current.value = "";
      }

      setLogoSuccess("Hotel logo removed successfully.");
    } catch (err) {
      setLogoError(
        err.response?.data?.message ||
        "Unable to remove logo. Please try again."
      );
    } finally {
      setLogoRemoving(false);
    }
  }

  if (brandingLoading) {
    return (
      <div className="flex min-h-64 items-center justify-center rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card)">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-(--hotel-primary)/10 dark:text-brand-400">
            <Building2 className="h-5 w-5 animate-pulse" />
          </div>
          <p className="text-sm font-medium text-(--text-secondary)">
            Loading hotel settings...
          </p>
        </div>
      </div>
    );
  }

  if (!branding) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
        Hotel branding could not be loaded. Please refresh the page.
      </div>
    );
  }

  const inputClass =
    "mt-2 w-full rounded-xl border border-(--border) bg-(--surface) px-4 py-3 text-sm text-(--text-primary) outline-hidden transition-[border-color,box-shadow] duration-200 placeholder:text-(--text-muted) focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 motion-reduce:transition-none";

  const labelClass =
    "text-[15px] font-semibold text-(--text-primary)";

  const previewLogo = logoPreview || branding.logo_url;
  const previewName = form.hotel_name.trim() || "Your Hotel";

  return (
    <div className="mx-auto max-w-7xl space-y-7">

      {/* Page heading */}
      <div className="relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-6 shadow-(--shadow-card) sm:p-8">
        <div
          className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full blur-3xl"
          style={{ background: "var(--hotel-accent)", opacity: 0.14 }}
        />
        <div
          className="pointer-events-none absolute -bottom-20 right-1/3 h-40 w-40 rounded-full blur-3xl"
          style={{ background: "var(--hotel-primary)", opacity: 0.08 }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor: "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <Building2 className="h-8 w-8" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-(--hotel-primary)">
                  Workspace configuration
                </p>
                <span className="h-1 w-1 rounded-full bg-(--hotel-primary)" />
                <span className="text-[13px] text-(--text-muted)">
                  Branding
                </span>
              </div>

              <h1 className="mt-2 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                Hotel Settings
              </h1>

              <p className="mt-2 max-w-xl text-sm sm:text-[15px] leading-6 text-(--text-secondary)">
                Shape your hotel's identity. Customize its name, logo and
                visual appearance across your management workspace.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start rounded-full border border-(--border) bg-(--surface-muted) px-3 py-2 sm:self-center">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span className="text-xs font-medium text-(--text-secondary)">
              Branding workspace
            </span>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">

          {/* Main settings */}
          <div className="min-w-0 space-y-6">

            {/* Hotel identity */}
            <section className="group overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card) transition-[border-color,box-shadow] duration-300 hover:border-brand-500/30 motion-reduce:transition-none">
              <div className="border-b border-(--border) px-5 py-5 sm:px-6">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-(--hotel-primary)/10 dark:text-brand-400">
                    <Building2 className="h-7 w-7" />
                  </div>

                  <div>
                    <h2 className="text-base font-bold text-(--text-primary)">
                      Hotel identity
                    </h2>
                    <p className="mt-0.5 text-[13px] text-(--text-secondary)">
                      Your hotel's name and visual identity
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-6 p-5 sm:p-6">

                <div>
                  <label htmlFor="hotel_name" className={labelClass}>
                    Hotel name
                  </label>

                  <input
                    id="hotel_name"
                    name="hotel_name"
                    value={form.hotel_name}
                    onChange={handleChange}
                    className={inputClass}
                    placeholder="Enter your hotel name"
                    maxLength={120}
                    required
                  />

                  <p className="mt-1.5 text-[13px] text-(--text-muted)">
                    This name will represent your hotel throughout the workspace.
                  </p>
                </div>

                {/* Logo uploader */}
                <div>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[15px] font-semibold text-(--text-primary)">
                        Hotel logo
                      </p>
                      <p className="mt-0.5 text-[13px] text-(--text-secondary)">
                        Upload a logo for your hotel identity.
                      </p>
                    </div>

                    <ImagePlus className="h-5 w-5 text-(--text-muted)" />
                  </div>

                  <div className="rounded-2xl border border-dashed border-(--border-strong) bg-(--surface-muted)/60 p-4 transition-colors duration-200 hover:border-brand-500/50 sm:p-5 motion-reduce:transition-none">
                    <div className="flex flex-col items-center gap-4 sm:flex-row">

                      <div className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-sm transition-transform duration-300 hover:scale-[1.03] motion-reduce:transform-none motion-reduce:transition-none">
                        {previewLogo ? (
                          <img
                            src={previewLogo}
                            alt="Hotel logo preview"
                            className="h-full w-full object-contain p-2"
                          />
                        ) : (
                          <span
                            className="flex h-full w-full items-center justify-center text-3xl font-bold text-white"
                            style={{ backgroundColor: form.primary_color }}
                          >
                            {form.hotel_name.charAt(0).toUpperCase() || "H"}
                          </span>
                        )}

                        {logoPreview && (
                          <span className="absolute bottom-1 right-1 rounded-md bg-brand-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                            PREVIEW
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 text-center sm:text-left">
                        <p className="text-sm font-semibold text-(--text-primary)">
                          {selectedLogo ? "New logo selected" : "Choose your hotel logo"}
                        </p>

                        <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
                          JPG, PNG, WEBP or AVIF
                          <span className="mx-1.5">·</span>
                          Maximum 2 MB
                        </p>

                        <input
                          ref={logoInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/avif"
                          onChange={handleLogoChange}
                          disabled={logoUploading}
                          className="mt-3 block w-full cursor-pointer text-xs text-(--text-secondary) file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-700 file:transition-colors hover:file:bg-brand-100 dark:file:bg-(--hotel-primary)/10 dark:file:text-brand-400 dark:hover:file:bg-(--hotel-primary)/20"
                        />

                        {selectedLogo && (
                          <p className="mt-2 truncate text-xs font-medium text-(--hotel-primary)">
                            Selected: {selectedLogo.name}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-col gap-2 border-t border-(--border) pt-4 sm:flex-row sm:justify-end">
                      <button
                        type="button"
                        onClick={handleLogoUpload}
                        disabled={!selectedLogo || logoUploading || logoRemoving}
                        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-brand-700 hover:shadow-md active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transform-none motion-reduce:transition-none"
                      >
                        <Upload className="h-4 w-4" />
                        {logoUploading ? "Uploading..." : "Upload logo"}
                      </button>

                      {branding.logo_url && !selectedLogo && (
                        <button
                          type="button"
                          onClick={handleLogoRemove}
                          disabled={logoRemoving || logoUploading}
                          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-red-200 bg-(--surface) px-5 py-2.5 text-sm font-semibold text-red-600 transition-colors duration-200 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-400/20 dark:hover:bg-red-400/10 motion-reduce:transition-none"
                        >
                          <Trash2 className="h-4 w-4" />
                          {logoRemoving ? "Removing..." : "Remove logo"}
                        </button>
                      )}
                    </div>
                  </div>

                  {logoError && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700 dark:border-red-400/20 dark:bg-red-400/5 dark:text-red-400">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      {logoError}
                    </div>
                  )}

                  {logoSuccess && (
                    <div role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/5 dark:text-emerald-400">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      {logoSuccess}
                    </div>
                  )}
                </div>
              </div>
            </section>


            {/* Business and tax information */}
            <section className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card) transition-[border-color,box-shadow] duration-300 hover:border-brand-500/30 motion-reduce:transition-none">
              <div className="border-b border-(--border) px-5 py-5 sm:px-6">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-(--hotel-primary)/10 dark:text-brand-400">
                    <Building2 className="h-8 w-8" />
                  </div>
                  <div>
                    <h2 className="text-base sm:text-[17px] font-bold text-(--text-primary)">
                      Business & tax information
                    </h2>
                    <p className="mt-0.5 text-[13px] text-(--text-secondary)">
                      Official hotel details displayed on newly generated invoices
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
                <div className="sm:col-span-2">
                  <label htmlFor="hotel_address" className={labelClass}>
                    Hotel address
                  </label>
                  <textarea
                    id="hotel_address"
                    name="hotel_address"
                    value={form.hotel_address}
                    onChange={handleChange}
                    className={`${inputClass} min-h-24 resize-y`}
                    placeholder="Building, street, area, city, PIN code"
                    maxLength={500}
                    rows={3}
                  />
                  <p className="mt-1.5 text-[13px] text-(--text-muted)">
                    Maximum 500 characters.
                  </p>
                </div>

                <div>
                  <label htmlFor="hotel_phone" className={labelClass}>
                    Contact phone
                  </label>
                  <input
                    id="hotel_phone"
                    name="hotel_phone"
                    type="tel"
                    value={form.hotel_phone}
                    onChange={handleChange}
                    className={inputClass}
                    placeholder="e.g. +91 98765 43210"
                    maxLength={30}
                    autoComplete="tel"
                  />
                  <p className="mt-1.5 text-[13px] text-(--text-muted)">
                    Enter 7 to 15 digits.
                  </p>
                </div>

                <div>
                  <label htmlFor="state" className={labelClass}>
                    State
                  </label>
                  <input
                    id="state"
                    name="state"
                    value={form.state}
                    onChange={handleChange}
                    className={inputClass}
                    placeholder="e.g. Uttar Pradesh"
                    maxLength={100}
                    autoComplete="address-level1"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="gstin" className={labelClass}>
                    GSTIN <span className="font-normal text-(--text-muted)">(optional)</span>
                  </label>
                  <input
                    id="gstin"
                    name="gstin"
                    value={form.gstin}
                    onChange={handleChange}
                    className={`${inputClass} font-mono uppercase tracking-wide`}
                    placeholder="15-character GSTIN"
                    maxLength={15}
                    autoCapitalize="characters"
                    spellCheck={false}
                  />
                  <p className="mt-1.5 text-[13px] text-(--text-muted)">
                    GSTIN is validated by the server when you save.
                    Leave blank if your hotel is not registered.
                  </p>
                </div>
              </div>
            </section>


            {/* Appearance */}
            <section className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card) transition-[border-color,box-shadow] duration-300 hover:border-brand-500/30 motion-reduce:transition-none">
              <div className="border-b border-(--border) px-5 py-5 sm:px-6">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-(--hotel-primary)/10 dark:text-brand-400">
                    <Palette className="h-5 w-5" />
                  </div>

                  <div>
                    <h2 className="text-base font-bold text-(--text-primary)">
                      Appearance & colors
                    </h2>
                    <p className="mt-0.5 text-xs text-(--text-secondary)">
                      Define the colors used across your hotel workspace
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-6 p-5 sm:p-6">

                {/* Presets */}
                <div>
                  <label htmlFor="theme_preset" className={labelClass}>
                    Theme preset
                  </label>

                  <p className="mt-1 text-[13px] text-(--text-secondary)">
                    Choose a starting palette for your hotel's branding.
                  </p>

                  <Select
                    id="theme_preset"
                    name="theme_preset"
                    value={form.theme_preset}
                    onChange={handleThemePresetChange}
                    className={inputClass}
                    required
                  >
                    {THEME_PRESETS.map((theme) => (
                      <option key={theme.value} value={theme.value}>
                        {theme.label}
                      </option>
                    ))}
                  </Select>


                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-[13px] text-(--text-secondary)">
                      Selected palette:
                    </span>

                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-5 w-5 rounded-md border border-(--border)"
                        style={{ backgroundColor: form.primary_color }}
                      />
                      <span
                        className="h-5 w-5 rounded-md border border-(--border)"
                        style={{ backgroundColor: form.accent_color }}
                      />
                    </div>

                    <span className="text-xs font-medium capitalize text-(--text-primary)">
                      {THEME_PRESETS.find(
                        (theme) => theme.value === form.theme_preset
                      )?.label || "Custom"}
                    </span>
                  </div>

                </div>

                {/* Colors */}
                <div className="grid gap-4 sm:grid-cols-2">

                  <div className="rounded-xl border border-(--border) bg-(--surface-muted)/50 p-4 transition-colors duration-200 hover:border-brand-500/40 motion-reduce:transition-none">
                    <label htmlFor="primary_color" className={labelClass}>
                      Primary color
                    </label>

                    <p className="mt-1 text-[13px] text-(--text-secondary)">
                      Main brand identity
                    </p>

                    <div className="mt-4 flex items-center gap-3">
                      <input
                        id="primary_color"
                        name="primary_color"
                        type="color"
                        value={form.primary_color}
                        onChange={handleChange}
                        className="h-12 w-14 cursor-pointer rounded-lg border border-(--border) bg-transparent p-1"
                      />

                      <div>
                        <p className="text-sm font-semibold uppercase text-(--text-primary)">
                          {form.primary_color}
                        </p>
                        <p className="mt-0.5 text-[13px] text-(--text-muted)">
                          Primary palette
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-(--border) bg-(--surface-muted)/50 p-4 transition-colors duration-200 hover:border-brand-500/40 motion-reduce:transition-none">
                    <label htmlFor="accent_color" className={labelClass}>
                      Accent color
                    </label>

                    <p className="mt-1 text-[13px] text-(--text-secondary)">
                      Supporting brand color
                    </p>

                    <div className="mt-4 flex items-center gap-3">
                      <input
                        id="accent_color"
                        name="accent_color"
                        type="color"
                        value={form.accent_color}
                        onChange={handleChange}
                        className="h-12 w-14 cursor-pointer rounded-lg border border-(--border) bg-transparent p-1"
                      />

                      <div>
                        <p className="text-sm font-semibold uppercase text-(--text-primary)">
                          {form.accent_color}
                        </p>
                        <p className="mt-0.5 text-[13px] text-(--text-muted)">
                          Accent palette
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Color preview */}
                <div className="rounded-xl border border-(--border) p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Paintbrush className="h-4 w-4 text-(--text-muted)" />
                    <p className="text-sm font-semibold text-(--text-primary)">
                      Color combination
                    </p>
                  </div>

                  <div className="flex h-12 overflow-hidden rounded-xl">
                    <div
                      className="flex flex-1 items-center justify-center text-xs font-semibold text-white transition-colors duration-300"
                      style={{ backgroundColor: form.primary_color }}
                    >
                      Primary
                    </div>

                    <div
                      className="flex flex-1 items-center justify-center text-xs font-semibold text-white transition-colors duration-300"
                      style={{ backgroundColor: form.accent_color }}
                    >
                      Accent
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Save feedback */}
            {error && (
              <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-700 dark:border-red-400/20 dark:bg-red-400/5 dark:text-red-400">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </div>
            )}

            {success && (
              <div role="status" className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/5 dark:text-emerald-400">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                {success}
              </div>
            )}

            {/* Save action */}
            <div className="flex flex-col-reverse gap-3 border-t border-(--border) pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[13px] text-(--text-muted)">
                Your branding changes apply across this hotel workspace.
              </p>

              <button
                type="submit"
                disabled={saving || !form.hotel_name.trim()}
                style={{ backgroundColor: "var(--hotel-primary)" }}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white shadow-sm transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transform-none motion-reduce:transition-none"
              >
                <Save className="h-6 w-6" />
               <span className="text-[15px]">{saving ? "Saving changes..." : "Save changes"}</span>
              </button>
            </div>
          </div>

          {/* Live preview sidebar */}
          <aside className="space-y-5 lg:sticky lg:top-6">

            <div className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card)">
              <div className="border-b border-(--border) px-5 py-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Eye className="h-4 w-4 text-(--hotel-primary)" />
                    <h2 className="text-[15px] font-bold text-(--text-primary)">
                      Live preview
                    </h2>
                  </div>

                  <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-brand-700 dark:bg-(--hotel-primary)/10 dark:text-brand-400">
                    Draft
                  </span>
                </div>

                <p className="mt-1 text-[13px] text-(--text-secondary)">
                  See your branding as you customize it.
                </p>
              </div>

              {/* Preview card */}
              <div className="p-4">
                <div className="overflow-hidden rounded-xl border border-(--border) bg-(--surface-muted)">
                  <div
                    className="h-2 w-full transition-colors duration-300"
                    style={{ backgroundColor: form.primary_color }}
                  />

                  <div className="space-y-5 p-4">
                    <div className="flex items-center gap-3">
                      <div
                        className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-(--border) bg-(--surface)"
                      >
                        {previewLogo ? (
                          <img
                            src={previewLogo}
                            alt="Hotel logo"
                            className="h-full w-full object-contain p-1"
                          />
                        ) : (
                          <span
                            className="flex h-full w-full items-center justify-center text-3xl font-bold text-white"
                            style={{ backgroundColor: form.primary_color }}
                          >
                            {form.hotel_name.charAt(0).toUpperCase() || "H"}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-bold text-(--text-primary)">
                          {previewName}
                        </p>
                        <p className="text-[13px] text-(--text-secondary)">
                          Hotel workspace
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-(--text-muted)">
                        Brand elements
                      </p>

                      <div className="flex gap-2">
                        <div
                          className="h-9 flex-1 rounded-lg transition-colors duration-300"
                          style={{ backgroundColor: form.primary_color }}
                        />
                        <div
                          className="h-9 flex-1 rounded-lg transition-colors duration-300"
                          style={{ backgroundColor: form.accent_color }}
                        />
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-(--border) pt-4">
                      <p className="text-[13px] font-semibold text-(--text-primary)">
                        Interface preview
                      </p>

                      <div className="flex items-center gap-2">
                        <div
                          className="flex h-8 flex-1 items-center justify-center rounded-lg text-[11px] font-semibold text-white transition-colors duration-300"
                          style={{ backgroundColor: form.primary_color }}
                        >
                          Primary action
                        </div>

                        <div
                          className="flex h-8 flex-1 items-center justify-center rounded-lg text-[11px] font-semibold text-white transition-colors duration-300"
                          style={{ backgroundColor: form.accent_color }}
                        >
                          Accent
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Branding summary */}
            <div className="rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card)">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-(--hotel-primary)" />
                <h3 className="text-sm font-bold text-(--text-primary)">
                  Brand summary
                </h3>
              </div>

              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] text-(--text-secondary)">
                    Hotel name
                  </span>
                  <span className="max-w-37.5 truncate text-[13px] font-semibold text-(--text-primary)">
                    {previewName}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] text-(--text-secondary)">
                    Theme preset
                  </span>
                  <span className="text-[13px] font-semibold capitalize text-(--text-primary)">
                    {form.theme_preset}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] text-(--text-secondary)">
                    Logo
                  </span>
                  <span className="text-[13px] font-semibold text-(--text-primary)">
                    {previewLogo ? "Available" : "Not uploaded"}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-brand-200/60 bg-brand-50/60 p-4 dark:border-brand-400/20 dark:bg-(--hotel-primary)/5">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-(--hotel-primary)" />

                <p className="text-[13px] leading-5 text-(--text-secondary)">
                  Your preview shows draft changes. Save your settings to
                  apply the updated branding to your hotel workspace.
                </p>
              </div>
            </div>
          </aside>
        </div>
      </form>
    </div>
  );
}
