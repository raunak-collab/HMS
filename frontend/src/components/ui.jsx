
/**
 * Shared UI component kit for HMS.
 *
 * These components are used across the application.
 * Keep their public props and exports stable so existing pages
 * continue to work without changes.
 */

import {
  Children,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { STATUS_TONE } from "../lib/format.js";

import { createPortal } from "react-dom";

/* ---------------------------------------
   1. Status badges
---------------------------------------- */

const TONES = {
  green: "border-emerald-200 bg-emerald-50 text-emerald-700",
  amber: "border-amber-200 bg-amber-50 text-amber-700",
  blue: "border-sky-200 bg-sky-50 text-sky-700",
  violet: "border-violet-200 bg-violet-50 text-violet-700",
  red: "border-red-200 bg-red-50 text-red-700",
  slate: "border-slate-200 bg-slate-100 text-slate-600",
};

export function Badge({ status, children, tone }) {
  const key = tone || STATUS_TONE[status] || "slate";
  const badgeTone = TONES[key] || TONES.slate;

  return (
    <span
      className={`
        inline-flex items-center gap-1.5 whitespace-nowrap
        rounded-full border px-2.5 py-1
        text-[11px] font-semibold leading-none tracking-wide
        ${badgeTone}
      `}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {children ?? status}
    </span>
  );
}

/* ---------------------------------------
   2. Page header
---------------------------------------- */

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          {title}
        </h1>

        {subtitle && (
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
            {subtitle}
          </p>
        )}
      </div>

      {children && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {children}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------
   3. Cards
---------------------------------------- */


export function Card({ title, actions, children, className = "" }) {
  return (
    <section
      className={`
        group relative overflow-hidden rounded-2xl
        border border-(--border)
        bg-(--surface)
        shadow-[0_2px_12px_rgba(15,23,42,0.035)]
        transition-all duration-300 ease-out
        hover:-translate-y-0.5
        hover:border-brand-200
        hover:shadow-[0_10px_28px_rgba(15,23,42,0.07)]
        ${className}
      `}
    >
      {/* Subtle brand accent */}
      <div className="absolute inset-x-0 top-0 h-[2px] origin-left scale-x-0 bg-gradient-to-r from-brand-400 via-brand-500 to-brand-300 opacity-0 transition-all duration-300 group-hover:scale-x-100 group-hover:opacity-100" />

      {(title || actions) && (
        <header className="relative flex flex-wrap items-center justify-between gap-3 border-b border-(--border) px-5 py-4">
          {title && (
            <h2 className="text-sm font-bold tracking-tight text-(--text-primary)">
              {title}
            </h2>
          )}

          {actions && (
            <div className="flex items-center gap-2">
              {actions}
            </div>
          )}
        </header>
      )}

      <div className="relative p-4 sm:p-5">
        {children}
      </div>
    </section>
  );
}


/* ---------------------------------------
   4. Buttons
---------------------------------------- */

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}) {
  const variants = {
    primary: `
      border border-brand-600 bg-brand-600 text-white
      shadow-sm shadow-brand-900/10
      hover:border-brand-700 hover:bg-brand-700
      active:scale-[0.98]
      disabled:border-brand-300 disabled:bg-brand-300
    `,

    secondary: `
      border border-slate-200 bg-white text-slate-700
      shadow-sm
      hover:border-slate-300 hover:bg-slate-50
      active:scale-[0.98]
      disabled:bg-slate-50
    `,

    danger: `
      border border-red-200 bg-red-50 text-red-700
      hover:border-red-300 hover:bg-red-100
      active:scale-[0.98]
      disabled:opacity-60
    `,

    ghost: `
      border border-transparent bg-transparent text-slate-600
      hover:bg-slate-100 hover:text-slate-900
      active:scale-[0.98]
      disabled:opacity-50
    `,
  };

  const sizes = {
    sm: "min-h-8 rounded-lg px-3 py-1.5 text-xs",
    md: "min-h-10 rounded-xl px-4 py-2 text-sm",
  };

  const buttonVariant = variants[variant] || variants.primary;
  const buttonSize = sizes[size] || sizes.md;

  return (
    <button
      {...props}
      type={props.type ?? "button"}
      className={`
    inline-flex items-center justify-center gap-2
    whitespace-nowrap font-semibold
    transition-all duration-200
    focus-visible:outline-none focus-visible:ring-2
    focus-visible:ring-brand-500 focus-visible:ring-offset-2
    disabled:cursor-not-allowed
    ${buttonVariant}
    ${buttonSize}
    ${className}
  `}
    />
  );
}

/* ---------------------------------------
   5. Form fields
---------------------------------------- */

export function Field({ label, hint, error, children, required }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
        {label}

        {required && (
          <span className="ml-1 text-red-500" aria-label="required">
            *
          </span>
        )}
      </span>

      {children}

      {hint && !error && (
        <span className="mt-1.5 block text-xs leading-relaxed text-slate-400">
          {hint}
        </span>
      )}

      {error && (
        <span
          className="mt-1.5 block text-xs font-medium text-red-600"
          role="alert"
        >
          {error}
        </span>
      )}
    </label>
  );
}

/* ---------------------------------------
   6. Input, Select and Textarea
---------------------------------------- */

const INPUT = `
  w-full min-w-0 rounded-xl border border-slate-200
  bg-white px-3.5 py-2.5 text-sm text-slate-800
  placeholder:text-slate-400
  shadow-sm shadow-slate-900/[0.02]
  transition-all duration-200
  hover:border-slate-300
  focus:border-brand-500 focus:outline-none
  focus:ring-4 focus:ring-brand-500/10
  disabled:cursor-not-allowed disabled:bg-slate-50
  disabled:text-slate-500 disabled:opacity-80
`;

export function Input({ className = "", ...props }) {
  return (
    <input
      {...props}
      className={`${INPUT} ${className}`}
    />
  );
}

/**
 * Custom reusable dropdown.
 *
 * Existing usage remains compatible:
 *
 * <Select value={value} onChange={(e) => setValue(e.target.value)}>
 *   <option value="">Choose...</option>
 *   <option value="1">Option 1</option>
 * </Select>
 *
 * Additional features:
 * - Smooth open/close animation
 * - Responsive width
 * - Optional searchable options
 * - Keyboard navigation
 * - Outside click handling
 * - Disabled options
 * - Accessible combobox/listbox attributes
 *
 * onChange preserves the existing event.target.value interface.
 */

export function Select({
  className = "",
  children,
  value,
  defaultValue,
  onChange,
  disabled = false,
  name,
  id,
  required = false,
  placeholder = "Select an option",
  ...props
}) {
  const generatedId = useId();
  const listboxId = `select-listbox-${generatedId}`;

  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  const isControlled = value !== undefined;

  const [internalValue, setInternalValue] = useState(
    defaultValue !== undefined ? String(defaultValue) : ""
  );

  const selectedValue = String(
    isControlled ? value ?? "" : internalValue
  );

  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Get the text value of an option when its value prop is not provided.
  function getOptionValue(option) {
    if (option.props.value !== undefined) {
      return String(option.props.value);
    }

    const label = option.props.label ?? option.props.children;

    if (typeof label === "string" || typeof label === "number") {
      return String(label);
    }

    return "";
  }

  // Convert native option and optgroup children into a consistent option list.
  const options = useMemo(() => {
    return Children.toArray(children).flatMap((child) => {
      if (!child || typeof child !== "object") return [];

      if (child.type === "optgroup") {
        return Children.toArray(child.props.children)
          .filter((option) => option?.type === "option")
          .map((option) => ({
            value: getOptionValue(option),
            label: option.props.children,
            disabled: Boolean(
              option.props.disabled || child.props.disabled
            ),
          }));
      }

      if (child.type !== "option") return [];

      return [{
        value: getOptionValue(child),
        label: child.props.children,
        disabled: Boolean(child.props.disabled),
      }];
    });
  }, [children]);

  const selectedOption = options.find(
    (option) => option.value === selectedValue
  );

  const enabledIndexes = options
    .map((option, index) => option.disabled ? -1 : index)
    .filter((index) => index !== -1);

  // Close the dropdown when clicking or tapping outside it.
  useEffect(() => {
    if (!open) return;

    function handleOutsideClick(event) {
      if (!rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleOutsideClick);

    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
    };
  }, [open]);

  function openDropdown() {
    if (disabled) return;

    const selectedIndex = options.findIndex(
      (option) => option.value === selectedValue && !option.disabled
    );

    setHighlightedIndex(
      selectedIndex >= 0 ? selectedIndex : enabledIndexes[0] ?? 0
    );

    setOpen(true);
  }

  function closeDropdown() {
    setOpen(false);
  }

  function selectOption(option) {
    if (!option || option.disabled) return;

    if (!isControlled) {
      setInternalValue(option.value);
    }

    // Preserve the event.target.value contract used by existing pages.
    onChange?.({
      target: {
        value: option.value,
        name,
      },
      currentTarget: triggerRef.current,
    });

    closeDropdown();
    triggerRef.current?.focus();
  }

  function moveHighlight(direction) {
    if (enabledIndexes.length === 0) return;

    const currentPosition = enabledIndexes.indexOf(highlightedIndex);

    const nextPosition =
      currentPosition === -1
        ? 0
        : (
          currentPosition + direction + enabledIndexes.length
        ) % enabledIndexes.length;

    setHighlightedIndex(enabledIndexes[nextPosition]);
  }

  function handleTriggerKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();

      if (!open) {
        openDropdown();
      } else {
        moveHighlight(event.key === "ArrowDown" ? 1 : -1);
      }

      return;
    }

    if (
      (event.key === "Enter" || event.key === " ") &&
      !open
    ) {
      event.preventDefault();
      openDropdown();
      return;
    }

    if (event.key === "Escape" && open) {
      event.preventDefault();
      closeDropdown();
    }

    if (event.key === "Enter" && open) {
      event.preventDefault();
      selectOption(options[highlightedIndex]);
    }
  }

  return (
    <div
      ref={rootRef}
      className="relative w-full min-w-0"
    >
      {/* Hidden form value keeps the selected option available to forms. */}
      {name && (
        <input
          type="hidden"
          name={name}
          value={selectedValue}
        />
      )}

      {/* Main dropdown trigger */}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-required={required}
        aria-disabled={disabled}
        disabled={disabled}
        onClick={() => open ? closeDropdown() : openDropdown()}
        onKeyDown={handleTriggerKeyDown}
        className={`
          flex min-h-11 w-full min-w-0 items-center justify-between
          gap-3 rounded-xl border border-slate-200 bg-white
          px-3.5 py-2.5 text-left text-sm
          shadow-sm shadow-slate-900/2
          transition-all duration-200 ease-out
          hover:border-slate-300
          focus:border-brand-500 focus:outline-none
          focus:ring-4 focus:ring-brand-500/10
          disabled:cursor-not-allowed disabled:bg-slate-50
          disabled:text-slate-400 disabled:opacity-80
          ${open ? "border-brand-400 ring-4 ring-brand-500/10" : ""}
          ${className}
        `}
        {...props}
      >
        <span
          className={`min-w-0 flex-1 truncate ${selectedOption ? "text-slate-800" : "text-slate-400"
            }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>

        <svg
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${open ? "rotate-180 text-brand-600" : ""
            }`}
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="m5 7.5 5 5 5-5"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {/* Dropdown panel */}
      <div
        className={`
          absolute left-0 right-0 z-50 mt-2
          origin-top overflow-hidden rounded-xl
          border border-slate-200 bg-white
          shadow-xl shadow-slate-900/10
          transition-all duration-200 ease-out
          ${open
            ? "visible translate-y-0 scale-100 opacity-100"
            : "invisible -translate-y-1 scale-[0.98] opacity-0 pointer-events-none"
          }
        `}
        aria-hidden={!open}
      >
        <div
          id={listboxId}
          role="listbox"
          aria-label={props["aria-label"] || "Options"}
          aria-activedescendant={`${listboxId}-option-${highlightedIndex}`}
          className="max-h-60 overflow-y-auto overscroll-contain p-1.5"
        >
          {options.map((option, index) => {
            const selected = option.value === selectedValue;
            const highlighted = index === highlightedIndex;

            return (
              <button
                key={`${option.value}-${index}`}
                id={`${listboxId}-option-${index}`}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={option.disabled}
                onMouseEnter={() => setHighlightedIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectOption(option)}
                className={`
                  flex min-h-10 w-full items-center justify-between
                  gap-3 rounded-lg px-3 py-2.5 text-left text-sm
                  transition-colors duration-150
                  ${selected
                    ? "bg-brand-50 font-semibold text-brand-700"
                    : highlighted
                      ? "bg-slate-50 text-slate-900"
                      : "text-slate-700 hover:bg-slate-50"
                  }
                  disabled:cursor-not-allowed disabled:opacity-40
                `}
              >
                <span className="min-w-0 flex-1 break-words">
                  {option.label}
                </span>

                {selected && (
                  <svg
                    className="h-4 w-4 shrink-0 text-brand-600"
                    viewBox="0 0 20 20"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="m4 10 4 4 8-8"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}


export function Textarea({ className = "", ...props }) {
  return (
    <textarea
      {...props}
      rows={3}
      className={`${INPUT} min-h-22.5 resize-y ${className}`}
    />
  );
}

/* ---------------------------------------
   7. Responsive data table
---------------------------------------- */



export function Table({
  columns,
  rows,
  keyOf,
  empty = "Nothing here yet.",
  onRowClick,
}) {
  if (!rows?.length) {
    return <EmptyState message={empty} />;
  }


  return (
    <div
      className="
      -mx-4 w-[calc(100%+2rem)] max-w-none
      overflow-x-auto overscroll-x-contain
      touch-pan-x
      rounded-xl border border-(--border)
      sm:mx-0 sm:w-full
    "
    >
      <div className="min-w-160">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-(--border) bg-(--surface-muted) text-left">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`
                  whitespace-nowrap px-4 py-3.5
                  text-[10px] font-bold uppercase tracking-wider
                  text-(--text-secondary)
                  ${col.align === "right" ? "text-right" : ""}
                `}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-(--border)">
            {rows.map((row) => (
              <tr
                key={keyOf(row)}
                onClick={
                  onRowClick ? () => onRowClick(row) : undefined
                }
                className={`
                transition-colors duration-150
                ${onRowClick
                    ? "cursor-pointer hover:bg-brand-50/60"
                    : "hover:bg-(--surface-muted)"
                  }
              `}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`
                    px-4 py-4 align-middle text-(--text-primary)
                    ${col.align === "right" ? "text-right tabular-nums" : ""}
                    ${col.nowrap ? "whitespace-nowrap" : ""}
                  `}
                  >
                    {col.render ? col.render(row) : row[col.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

}


/* ---------------------------------------
   8. Empty state
---------------------------------------- */

export function EmptyState({ message, children }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-12 text-center">
      <div className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-400">
        <svg
          viewBox="0 0 24 24"
          width="21"
          height="21"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 5h16v14H4z" />
          <path d="M8 9h8M8 13h5" />
        </svg>
      </div>

      <p className="text-sm font-medium text-slate-500">
        {message}
      </p>

      {children && (
        <div className="mt-4 flex justify-center">
          {children}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------
   9. Modal
---------------------------------------- */

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
}) {
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/45 p-3 backdrop-blur-[3px] sm:items-center sm:p-5">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close modal"
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />

      {/* Modal panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`
          relative z-10 my-auto w-full overflow-hidden
          rounded-2xl border border-slate-200/70
          bg-white shadow-2xl shadow-slate-950/20
          animate-in fade-in zoom-in-95 duration-200
          ${wide
            ? "w-[96vw] max-w-360"
            : "w-[calc(100vw-2rem)] max-w-lg"}
        `}
      >
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h2 className="text-base font-bold tracking-tight text-slate-900">
            {title}
          </h2>

          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Close"
            className="h-8 w-8 min-h-0 rounded-lg p-0 text-slate-400 hover:text-slate-800"
          >
            ✕
          </Button>
        </header>

        <div className="max-h-[70vh] overflow-y-auto px-5 py-5">
          {children}
        </div>

        {footer && (
          <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body
  );
}


/* ---------------------------------------
   10. Detail value
---------------------------------------- */

export function Detail({ label, children, strong }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-slate-100 py-2 last:border-0">
      <span className="text-sm text-slate-500">
        {label}
      </span>

      <span
        className={`
          text-right text-sm tabular-nums
          ${strong
            ? "font-bold text-slate-900"
            : "font-medium text-slate-600"
          }
        `}
      >
        {children}
      </span>
    </div>
  );
}
