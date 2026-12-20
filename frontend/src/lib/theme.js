const DEFAULT_PRIMARY = "#358D8C";
const DEFAULT_ACCENT = "#50AAA7";

const WHITE = "#FFFFFF";
const BLACK = "#000000";

function normalizeHexColor(value, fallback) {
    if (typeof value !== "string") return fallback;

    let hex = value.trim().replace(/^#/, "");

    if (/^[0-9a-fA-F]{3}$/.test(hex)) {
        hex = hex.split("").map((char) => char + char).join("");
    }

    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return fallback;

    return `#${hex.toUpperCase()}`;
}

function hexToRgb(hex) {
    const normalized = normalizeHexColor(hex, WHITE);

    return {
        r: parseInt(normalized.slice(1, 3), 16),
        g: parseInt(normalized.slice(3, 5), 16),
        b: parseInt(normalized.slice(5, 7), 16),
    };
}

function rgbToHex({ r, g, b }) {
    const channel = (value) =>
        Math.round(Math.min(255, Math.max(0, value)))
            .toString(16)
            .padStart(2, "0");

    return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

function mixColors(first, second, amount = 0.5) {
    const a = hexToRgb(first);
    const b = hexToRgb(second);
    const ratio = Math.min(1, Math.max(0, amount));

    return rgbToHex({
        r: a.r + (b.r - a.r) * ratio,
        g: a.g + (b.g - a.g) * ratio,
        b: a.b + (b.b - a.b) * ratio,
    });
}

function getRelativeLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);

    const linearize = (value) => {
        const channel = value / 255;

        return channel <= 0.04045
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4;
    };

    return (
        0.2126 * linearize(r) +
        0.7152 * linearize(g) +
        0.0722 * linearize(b)
    );
}

function getContrastRatio(first, second) {
    const a = getRelativeLuminance(first);
    const b = getRelativeLuminance(second);

    return (
        (Math.max(a, b) + 0.05) /
        (Math.min(a, b) + 0.05)
    );
}

function getContrastText(background) {
    const dark = "#101719";
    const light = "#FFFFFF";

    return getContrastRatio(background, dark) >=
        getContrastRatio(background, light)
        ? dark
        : light;
}

function createPalette(baseColor) {
    const base = normalizeHexColor(baseColor, DEFAULT_PRIMARY);

    return {
        50: mixColors(base, WHITE, 0.95),
        100: mixColors(base, WHITE, 0.88),
        200: mixColors(base, WHITE, 0.75),
        300: mixColors(base, WHITE, 0.58),
        400: mixColors(base, WHITE, 0.32),
        500: base,
        600: mixColors(base, BLACK, 0.14),
        700: mixColors(base, BLACK, 0.28),
        800: mixColors(base, BLACK, 0.43),
        900: mixColors(base, BLACK, 0.58),
        950: mixColors(base, BLACK, 0.72),
    };
}

function toRgba(hex, alpha = 0.3) {
    const { r, g, b } = hexToRgb(hex);

    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function buildTheme(primaryColor, accentColor, mode) {
    const primary = createPalette(primaryColor);
    const accent = createPalette(accentColor);
    const isDark = mode === "dark";

    // Main workspace and component surface hierarchy.

    // Premium branded workspace and surface hierarchy.
    const surfaces = isDark
        ? {
            // Deep brand-tinted workspace instead of plain black.
            appBg: mixColors(
                mixColors("#101719", primary[950], 0.30),
                accent[950],
                0.16
            ),

            surface: mixColors("#1B2528", primary[950], 0.20),
            surfaceMuted: mixColors(
                mixColors("#253236", primary[900], 0.24),
                accent[950],
                0.16
            ),
            surfaceRaised: mixColors("#303F43", primary[900], 0.22),
            surfaceDark: mixColors("#080F11", primary[950], 0.34),
            surfaceHover: mixColors(
                mixColors("#35474B", primary[800], 0.20),
                accent[900],
                0.18
            ),

            sidebarBg: mixColors("#172326", primary[900], 0.38),
            headerBg: mixColors("#0C1416", primary[950], 0.34),
            footerBg: mixColors("#080F11", primary[950], 0.38),
        }
        : {
            // Soft premium pastel workspace:
            // Primary + Accent blended into a subtle tinted background.
            appBg: mixColors(
                mixColors("#E8EFF0", primary[100], 0.42),
                accent[100],
                0.32
            ),

            // Cards remain brighter than the workspace.
            surface: mixColors("#FFFFFF", primary[50], 0.12),

            // Secondary containers get a visible brand tint.
            surfaceMuted: mixColors(
                mixColors("#EDF3F4", primary[100], 0.48),
                accent[100],
                0.26
            ),

            surfaceRaised: mixColors("#FFFFFF", accent[50], 0.10),

            surfaceDark: mixColors(primary[950], accent[950], 0.16),

            surfaceHover: mixColors(
                mixColors(primary[100], accent[100], 0.48),
                "#FFFFFF",
                0.20
            ),

            // Dark branded application shell.
            sidebarBg: mixColors(primary[800], accent[900], 0.30),
            headerBg: mixColors(primary[950], accent[950], 0.20),
            footerBg: mixColors(primary[950], accent[950], 0.08),
        };

    const brandButton = isDark ? primary[500] : primary[700];
    const accentButton = isDark ? accent[500] : accent[700];

    const text = isDark
        ? {
            primary: "#F4F8F8",
            secondary: "#C2CFD1",
            muted: "#96A7AA",
            inverse: "#101719",
        }
        : {
            primary: "#172326",
            secondary: "#526268",
            muted: "#718087",
            inverse: "#FFFFFF",
        };

    const sidebarText = "#FFFFFF";

    const sidebarMuted = isDark
        ? "rgba(238, 247, 247, 0.70)"
        : "rgba(255, 255, 255, 0.76)";

    const sidebarHover = isDark
        ? "rgba(255, 255, 255, 0.09)"
        : "rgba(255, 255, 255, 0.12)";

    const activeBackground = isDark
        ? mixColors(primary[600], accent[700], 0.35)
        : mixColors(primary[500], accent[500], 0.28);

    const activeText = "#FFFFFF";

    const border = isDark
        ? mixColors("#3A494D", primary[800], 0.28)
        : mixColors("#D6E1E2", primary[100], 0.30);

    const borderStrong = isDark
        ? mixColors("#536469", primary[700], 0.28)
        : mixColors("#B9C9CB", primary[200], 0.30);

    const properties = {
        "--hotel-primary": primary[500],
        "--hotel-accent": accent[500],

        // Main application surfaces.
        "--app-bg": surfaces.appBg,
        "--surface": surfaces.surface,
        "--surface-muted": surfaces.surfaceMuted,
        "--surface-raised": surfaces.surfaceRaised,
        "--surface-dark": surfaces.surfaceDark,
        "--surface-hover": surfaces.surfaceHover,

        // Dedicated application shell surfaces.
        "--sidebar-bg": surfaces.sidebarBg,
        "--header-bg": surfaces.headerBg,
        "--footer-bg": surfaces.footerBg,

        "--sidebar-text": sidebarText,
        "--sidebar-muted": sidebarMuted,
        "--sidebar-hover": sidebarHover,
        "--sidebar-active-bg": activeBackground,
        "--sidebar-active-text": activeText,

        // Typography.
        "--text-primary": text.primary,
        "--text-secondary": text.secondary,
        "--text-muted": text.muted,
        "--text-inverse": text.inverse,

        // Borders.
        "--border": border,
        "--border-strong": borderStrong,

        "--border-accent": mixColors(
            isDark ? primary[500] : primary[300],
            accent[500],
            0.42
        ),

        "--sidebar-border": toRgba(
            isDark ? "#FFFFFF" : "#FFFFFF",
            isDark ? 0.10 : 0.16
        ),

        "--header-border": isDark
            ? toRgba("#FFFFFF", 0.09)
            : toRgba(primary[900], 0.20),

        "--header-surface": isDark
            ? mixColors(surfaces.surface, surfaces.headerBg, 0.32)
            : mixColors(surfaces.surface, surfaces.appBg, 0.30),

        "--header-glow-primary": toRgba(primary[500], isDark ? 0.16 : 0.10),
        "--header-glow-accent": toRgba(accent[500], isDark ? 0.13 : 0.09),

        "--header-shadow": isDark
            ? "0 8px 28px rgba(0,0,0,0.18)"
            : "0 8px 28px rgba(30,60,65,0.055)",

        "--footer-border": isDark
            ? toRgba("#FFFFFF", 0.08)
            : toRgba(primary[900], 0.18),

        // Primary and secondary buttons.
        "--brand-button-bg": brandButton,
        "--brand-button-hover": isDark ? primary[400] : primary[800],
        "--brand-button-text": getContrastText(brandButton),

        "--accent-button-bg": accentButton,
        "--accent-button-hover": isDark ? accent[400] : accent[800],
        "--accent-button-text": getContrastText(accentButton),

        // Brand-tinted component backgrounds.
        "--surface-brand": isDark
            ? mixColors(primary[900], surfaces.surfaceRaised, 0.30)
            : primary[50],

        "--surface-accent": isDark
            ? mixColors(accent[900], surfaces.surfaceRaised, 0.30)
            : accent[50],

        "--focus-ring": toRgba(accent[400], isDark ? 0.82 : 0.72),

        // Elevation.
        "--shadow-card": isDark
            ? "0 2px 12px rgba(0,0,0,0.24), 0 8px 24px rgba(0,0,0,0.12)"
            : "0 2px 6px rgba(20,35,38,0.035), 0 12px 28px rgba(20,35,38,0.065)",

        "--shadow-card-hover": isDark
            ? "0 14px 34px rgba(0,0,0,0.34)"
            : "0 14px 34px rgba(20,35,38,0.12)",

        "--shadow-dropdown": isDark
            ? "0 16px 40px rgba(0,0,0,0.48)"
            : "0 16px 40px rgba(20,35,38,0.16)",

        "--shadow-premium": isDark
            ? "0 20px 52px rgba(0,0,0,0.40)"
            : "0 20px 52px rgba(20,35,38,0.14)",
    };

    // Generate all tenant-specific primary shades.
    for (const [shade, color] of Object.entries(primary)) {
        properties[`--hotel-primary-${shade}`] = color;
    }

    // Generate all tenant-specific accent shades.
    for (const [shade, color] of Object.entries(accent)) {
        properties[`--hotel-accent-${shade}`] = color;
    }

    return properties;
}

export function createHotelTheme(
    primaryColor = DEFAULT_PRIMARY,
    accentColor = DEFAULT_ACCENT,
    mode = "light"
) {
    const primary = normalizeHexColor(primaryColor, DEFAULT_PRIMARY);
    const accent = normalizeHexColor(accentColor, DEFAULT_ACCENT);
    const normalizedMode = mode === "dark" ? "dark" : "light";

    return buildTheme(primary, accent, normalizedMode);
}

export function applyHotelTheme(
    root,
    primaryColor = DEFAULT_PRIMARY,
    accentColor = DEFAULT_ACCENT,
    mode = "light"
) {
    if (!root || typeof root.style?.setProperty !== "function") {
        return;
    }

    const normalizedMode = mode === "dark" ? "dark" : "light";

    const theme = createHotelTheme(
        primaryColor,
        accentColor,
        normalizedMode
    );

    for (const [property, value] of Object.entries(theme)) {
        root.style.setProperty(property, value);
    }

    root.dataset.hmsTheme = normalizedMode;
    root.style.colorScheme = normalizedMode;
}