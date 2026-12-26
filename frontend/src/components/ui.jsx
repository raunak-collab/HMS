/**
 * Shared UI component kit for HMS.
 *
 * Premium UI redesign — presentation only.
 * Public props, exports, event contracts and existing
 * component functionality are preserved.
 */

import { Children, useEffect, useId, useMemo, useRef, useState } from "react";
import { STATUS_TONE } from "../lib/format.js";
import { createPortal } from "react-dom";
import { useLayoutEffect } from "react";


/* ---------------------------------------
   1. Status badges
---------------------------------------- */

const TONES = {
  green: "hms-badge-green",
  amber: "hms-badge-amber",
  blue: "hms-badge-blue",
  violet: "hms-badge-violet",
  red: "hms-badge-red",
  slate: "border-(--border) bg-(--surface-muted) text-(--text-secondary)",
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
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-75" />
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
        <h1 className="text-xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
          {title}
        </h1>

        {subtitle && (
          <p className="mt-1.5 text-[15px] leading-relaxed text-(--text-secondary)">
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
        group relative isolate overflow-hidden rounded-2xl
        border border-(--border)
        bg-(--surface)
        shadow-(--shadow-card)
        transition-all duration-300 ease-out
        hover:-translate-y-0.5
        hover:border-(--border-accent)
        hover:shadow-(--shadow-card-hover)
        ${className}
      `}
    >
      {/* Tenant-brand accent */}
      <div
        className="
          pointer-events-none absolute inset-x-0 top-0
          h-0.5 origin-left scale-x-0 opacity-0
          transition-all duration-300
          group-hover:scale-x-100 group-hover:opacity-100
        "
        style={{
          background:
            "linear-gradient(90deg, var(--hotel-primary), var(--hotel-accent))",
        }}
      />

      {(title || actions) && (
        <header
          className="
            relative flex flex-wrap items-center justify-between
            gap-3 border-b border-(--border)
            bg-(--surface-muted)
            px-5 py-4
          "
        >
          {title && (
            <h2 className="text-[15px] font-bold tracking-tight text-(--text-primary)">
              {title}
            </h2>
          )}

          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}

      <div className="relative p-4 sm:p-5">{children}</div>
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
    border border-transparent
    bg-(--brand-button-bg)
    text-(--brand-button-text)
    shadow-sm
    hover:bg-(--brand-button-hover)
    hover:shadow-md
    active:scale-[0.98]
    disabled:opacity-50
  `,

    secondary: `
    hms-button-secondary
    border border-(--border)
    bg-(--surface)
    text-(--text-primary)
    shadow-sm
    active:scale-[0.98]
    disabled:opacity-60
  `,

    danger: `
    hms-button-danger
    border
    active:scale-[0.98]
    disabled:opacity-60
  `,

    ghost: `
    border border-transparent
    bg-transparent
    text-(--text-secondary)
    hover:border-(--border)
    hover:bg-(--surface-muted)
    hover:text-(--text-primary)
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
        focus-visible:ring-(--hotel-primary)
        focus-visible:ring-offset-2
        focus-visible:ring-offset-(--surface)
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
      <span className="mb-1.5 block text-[13px] font-semibold text-(--text-primary)">
        {label}

        {required && (
          <span className="ml-1 text-rose-500" aria-label="required">
            *
          </span>
        )}
      </span>

      {children}

      {hint && !error && (
        <span className="mt-1.5 block text-[13px] leading-relaxed text-(--text-secondary)">
          {hint}
        </span>
      )}

      {error && (
        <span
          className="mt-1.5 block text-xs font-medium text-rose-600"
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
  w-full min-w-0 rounded-xl
  border border-(--border)
  bg-(--surface)
  px-3.5 py-2.5
  text-sm text-(--text-primary)
  placeholder:text-(--text-muted)
  shadow-sm
  transition-all duration-200
  hover:border-(--border-accent)
  focus:border-(--hotel-primary)
  focus:outline-none
  focus:ring-4 focus:ring-(--focus-ring)
  disabled:cursor-not-allowed
  disabled:bg-(--surface-muted)
  disabled:text-(--text-muted)
  disabled:opacity-80
`;

export function Input({ className = "", ...props }) {
  return <input {...props} className={`${INPUT} ${className}`} />;
}

/**
 * Custom reusable dropdown.
 * Existing event.target.value contract is preserved.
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
  menuPlacement = "bottom",
  ...props
}) {
  const generatedId = useId();
  const listboxId = `select-listbox-${generatedId}`;

  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const isControlled = value !== undefined;

  const [internalValue, setInternalValue] = useState(
    defaultValue !== undefined ? String(defaultValue) : "",
  );

  const selectedValue = String(isControlled ? (value ?? "") : internalValue);

  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [dropdownPosition, setDropdownPosition] = useState(null);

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

  const options = useMemo(() => {
    return Children.toArray(children).flatMap((child) => {
      if (!child || typeof child !== "object") return [];

      if (child.type === "optgroup") {
        return Children.toArray(child.props.children)
          .filter((option) => option?.type === "option")
          .map((option) => ({
            value: getOptionValue(option),
            label: option.props.children,
            disabled: Boolean(option.props.disabled || child.props.disabled),
          }));
      }

      if (child.type !== "option") return [];

      return [
        {
          value: getOptionValue(child),
          label: child.props.children,
          disabled: Boolean(child.props.disabled),
        },
      ];
    });
  }, [children]);

  const selectedOption = options.find(
    (option) => option.value === selectedValue,
  );

  const enabledIndexes = options
    .map((option, index) => (option.disabled ? -1 : index))
    .filter((index) => index !== -1);

  // Calculate dropdown position relative to the viewport.
  function updateDropdownPosition() {
    const trigger = triggerRef.current;

    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();

    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth;

    const gap = 8;
    const viewportPadding = 8;

    const availableBelow = Math.max(
      0,
      viewportHeight - rect.bottom - gap - viewportPadding,
    );

    const availableAbove = Math.max(
      0,
      rect.top - gap - viewportPadding,
    );

    // Respect requested placement, but fall back if there is insufficient room.
    const placement =
      menuPlacement === "top"
        ? availableAbove >= Math.min(240, availableBelow) || availableAbove > availableBelow
          ? "top"
          : "bottom"
        : availableBelow >= Math.min(240, availableAbove) || availableBelow >= availableAbove
          ? "bottom"
          : "top";

    const maxHeight = Math.max(
      80,
      Math.min(240, placement === "top" ? availableAbove : availableBelow),
    );

    const width = Math.min(rect.width, viewportWidth - viewportPadding * 2);

    const left = Math.max(
      viewportPadding,
      Math.min(rect.left, viewportWidth - width - viewportPadding),
    );

    setDropdownPosition({
      left,
      width,
      placement,
      maxHeight,
      top:
        placement === "bottom"
          ? rect.bottom + gap
          : undefined,
      bottom:
        placement === "top"
          ? viewportHeight - rect.top + gap
          : undefined,
    });
  }

  // Keep dropdown attached to the trigger during page/container scrolling.
  useLayoutEffect(() => {
    if (!open) return;

    updateDropdownPosition();

    function handleViewportChange() {
      updateDropdownPosition();
    }

    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);

    window.visualViewport?.addEventListener(
      "resize",
      handleViewportChange,
    );

    window.visualViewport?.addEventListener(
      "scroll",
      handleViewportChange,
    );

    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);

      window.visualViewport?.removeEventListener(
        "resize",
        handleViewportChange,
      );

      window.visualViewport?.removeEventListener(
        "scroll",
        handleViewportChange,
      );
    };
  }, [open, menuPlacement]);

  // Close when clicking outside both trigger and portaled menu.
  useEffect(() => {
    if (!open) return;

    function handleOutsideClick(event) {
      const clickedTrigger = rootRef.current?.contains(event.target);
      const clickedMenu = menuRef.current?.contains(event.target);

      if (!clickedTrigger && !clickedMenu) {
        setOpen(false);
      }
    }

    function handleEscape(event) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  function openDropdown() {
    if (disabled) return;

    const selectedIndex = options.findIndex(
      (option) => option.value === selectedValue && !option.disabled,
    );

    setHighlightedIndex(
      selectedIndex >= 0 ? selectedIndex : (enabledIndexes[0] ?? 0),
    );

    // Calculate exact position BEFORE opening the dropdown.
    updateDropdownPosition();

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
        : (currentPosition + direction + enabledIndexes.length) %
        enabledIndexes.length;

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

    if ((event.key === "Enter" || event.key === " ") && !open) {
      event.preventDefault();
      openDropdown();
      return;
    }

    if (event.key === "Enter" && open) {
      event.preventDefault();
      selectOption(options[highlightedIndex]);
    }
  }

  const dropdown = (
    <div
      ref={menuRef}
      className={`
  fixed z-999
  origin-top overflow-hidden rounded-xl
  border border-(--border)
  bg-(--surface)
  shadow-[0_16px_40px_rgba(16,61,64,0.14)]

  transition-[opacity,transform,visibility]
  duration-200 ease-out
  will-change-[opacity,transform]

  ${open
          ? "visible translate-y-0 scale-100 opacity-100"
          : "invisible -translate-y-1 scale-[0.98] opacity-0 pointer-events-none"
        }
`}
      style={{
        position: "fixed",
        left: dropdownPosition?.left ?? 0,
        top:
          dropdownPosition?.placement === "bottom"
            ? dropdownPosition.top
            : "auto",
        bottom:
          dropdownPosition?.placement === "top"
            ? dropdownPosition.bottom
            : "auto",
        width: dropdownPosition?.width ?? 0,
        transformOrigin:
          dropdownPosition?.placement === "top" ? "bottom" : "top",
      }}
      aria-hidden={!open}
    >
      <div
        id={listboxId}
        role="listbox"
        aria-label={props["aria-label"] || "Options"}
        aria-activedescendant={`${listboxId}-option-${highlightedIndex}`}
        className="overflow-y-auto overscroll-contain p-1.5"
        style={{
          maxHeight: dropdownPosition?.maxHeight ?? 240,
        }}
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
                hms-select-option
                flex min-h-10 w-full items-center justify-between
                gap-3 rounded-lg px-3 py-2.5 text-left text-sm
                transition-colors duration-150
                ${selected
                  ? "font-semibold text-(--hotel-primary)"
                  : highlighted
                    ? "bg-(--surface-muted) text-(--text-primary)"
                    : "text-(--text-secondary)"
                }
                disabled:cursor-not-allowed disabled:opacity-40
              `}
            >
              <span className="min-w-0 flex-1 wrap-break-word">
                {option.label}
              </span>

              {selected && (
                <svg
                  className="h-4 w-4 shrink-0 text-(--hotel-primary)"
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
  );

  return (
    <div ref={rootRef} className="relative w-full min-w-0">
      {name && (
        <input
          type="hidden"
          name={name}
          value={selectedValue}
        />
      )}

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
        onClick={() => (open ? closeDropdown() : openDropdown())}
        onKeyDown={handleTriggerKeyDown}
        className={`
          flex min-h-11 w-full min-w-0 items-center justify-between
          gap-3 rounded-xl border border-(--border)
          bg-(--surface) px-3.5 py-2.5 text-left text-sm
          text-(--text-primary)
          shadow-[0_2px_6px_rgba(16,61,64,0.025)]
          transition-all duration-200 ease-out
          hms-select-trigger
          focus:outline-none
          focus:ring-4 focus:ring-(--focus-ring)
          disabled:cursor-not-allowed
          disabled:bg-(--surface-muted)
          disabled:text-(--text-secondary) disabled:opacity-80
          ${open ? "border-(--hotel-primary) ring-4 ring-(--focus-ring)" : ""}
          ${className}
        `}
        {...props}
      >
        <span
          className={`min-w-0 flex-1 truncate ${selectedOption
            ? "text-(--text-primary)"
            : "text-(--text-secondary)"
            }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>

        <svg
          className={`h-4 w-4 shrink-0 text-(--text-secondary) transition-transform duration-200 ${open ? "rotate-180 text-(--hotel-primary)" : ""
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

      {typeof document !== "undefined" &&
        createPortal(dropdown, document.body)}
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
        touch-pan-x rounded-xl border border-(--border)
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
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`
                            hms-table-row
                            ${onRowClick ? "cursor-pointer" : ""}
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
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-(--border) bg-(--surface-muted)/60 px-6 py-12 text-center">
      <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl border border-(--border) bg-(--surface) text-(--hotel-primary) shadow-sm">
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

      <p className="text-sm font-medium text-(--text-secondary)">{message}</p>

      {children && <div className="mt-4 flex justify-center">{children}</div>}
    </div>
  );
}

/* ---------------------------------------
   9. Modal
---------------------------------------- */

export function Modal({ open, title, onClose, children, footer, wide }) {
  if (!open) return null;

  return createPortal(
    <div className="hms-modal-backdrop fixed inset-0 z-100 flex items-start justify-center overflow-y-auto p-3 backdrop-blur-[5px] sm:items-center sm:p-5">
      <button
        type="button"
        aria-label="Close modal"
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`
                   hms-modal-panel
                   relative z-10 my-auto
                   overflow-hidden rounded-2xl
                   border border-(--border)
                   bg-(--surface)
                   animate-in fade-in zoom-in-95 duration-200
              ${wide ? "w-[96vw] max-w-360" : "w-[calc(100vw-2rem)] max-w-lg"}
            `}
      >
        <header className="flex items-center justify-between gap-3 border-b border-(--border) bg-(--surface-muted)/55 px-5 py-4">
          <h2 className="text-base font-bold tracking-tight text-(--text-primary)">
            {title}
          </h2>

          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Close"
            className="h-8 w-8 min-h-0 rounded-lg p-0 text-(--text-secondary) hover:text-(--text-primary)"
          >
            ✕
          </Button>
        </header>

        <div className="max-h-[70vh] overflow-y-auto px-5 py-5">{children}</div>

        {footer && (
          <footer className="flex flex-wrap justify-end gap-2 border-t border-(--border) bg-(--surface-muted)/55 px-5 py-4">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}

/* ---------------------------------------
   10. Detail value
---------------------------------------- */

export function Detail({ label, children, strong }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-(--border) py-2 last:border-0">
      <span className="text-sm text-(--text-secondary)">{label}</span>

      <span
        className={`
          text-right text-sm tabular-nums
          ${strong
            ? "font-bold text-(--text-primary)"
            : "font-medium text-(--text-secondary)"
          }
        `}
      >
        {children}
      </span>
    </div>
  );
}
