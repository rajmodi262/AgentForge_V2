/**
 * Phantom Hunter — Design Tokens
 *
 * Single source of truth for all colors, typography, spacing, and
 * component styles. Change once here → updates everywhere.
 */

// ─────────── Colors ───────────
// Palette: Powder Blue #8DB9F0, Soft Lavender White #E9E8F8, Warm Sunset Peach #F5B69E.
// The three are pastels (about 2:1 on white), so they are fills only; text uses ink or the deep shades.
export const colors = {
  // The palette
  blue: '#8DB9F0',
  lavender: '#E9E8F8',
  peach: '#F5B69E',
  ink: '#1F2147',
  blueDeep: '#2F5FA8',   // text-safe shade of the blue
  peachDeep: '#A3452A',  // text-safe shade of the peach
  blueTint: 'rgba(141,185,240,0.22)',
  peachTint: 'rgba(245,182,158,0.28)',

  // Brand (old names kept so every page keeps working)
  primary: '#8DB9F0',
  primaryDark: '#2F5FA8',
  primaryGlow: 'rgba(141,185,240,0.25)',
  secondary: '#2F5FA8',
  accent: '#F5B69E',

  // Semantic: "good" is the deep blue, "warning" and "bad" are the deep peach
  cyan: '#2F5FA8',
  emerald: '#2F5FA8',
  amber: '#A3452A',
  rose: '#A3452A',
  error: '#A3452A',

  // Neutrals
  white: '#FFFFFF',
  text: '#1F2147',
  textMuted: '#4A4D78',
  textDim: '#5E6189',
  textDark: '#6B6E9E',

  // Surfaces
  bg: '#E9E8F8',
  bgPage: '#E9E8F8',
  bgCard: 'rgba(255,255,255,0.8)',   // frosted glass over the glowing page
  bgCardHover: '#F6F5FD',
  bgInput: '#F6F5FD',
  border: 'rgba(31,33,71,0.08)',
  borderLight: 'rgba(31,33,71,0.12)',
  borderHover: 'rgba(31,33,71,0.2)',

  // Status
  successBg: 'rgba(141,185,240,0.25)',
  successText: '#2F5FA8',
  errorBg: 'rgba(245,182,158,0.35)',
  errorText: '#A3452A',
  warningBg: 'rgba(245,182,158,0.25)',
  warningText: '#A3452A',
} as const;

export const shadow = '0 1px 2px rgba(31,33,71,0.04), 0 8px 24px rgba(31,33,71,0.06)';

// ─────────── Gradients ───────────
export const gradients = {
  primary: 'linear-gradient(135deg, #8DB9F0, #7AA8E6)',
  hero: 'linear-gradient(135deg, #1F2147, #2F5FA8)',
  bar: 'linear-gradient(90deg, #8DB9F0, #2F5FA8)',
  glass: 'linear-gradient(135deg, rgba(255,255,255,0.9), rgba(255,255,255,0.7))',
  background: 'linear-gradient(180deg, #DCE7F8 0%, #E9E8F8 360px)',
} as const;

// ─────────── Typography ───────────
export const typography = {
  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
  fontFamilyMono: "'JetBrains Mono', 'Fira Code', monospace",

  // Sizes
  h1: '1.6rem',
  h2: '1.2rem',
  h3: '0.95rem',
  body: '0.85rem',
  small: '0.8rem',
  sm: '0.8rem', // Alias for small
  xs: '0.75rem',
  xxs: '0.7rem',

  // Weights
  bold: 700,
  semibold: 600,
  medium: 500,
  regular: 400,
  normal: 400,
} as const;

// ─────────── Spacing ───────────
export const spacing = {
  xs: '0.25rem',
  sm: '0.5rem',
  md: '0.75rem',
  lg: '1rem',
  xl: '1.25rem',
  xxl: '2rem',
  page: '2rem 2.5rem',
} as const;

// ─────────── Radii ───────────
export const radii = {
  sm: '0.4rem',
  md: '0.75rem',
  lg: '22px',
  pill: '999px',
  full: '50%',
} as const;

// ─────────── Component Styles ───────────

export const cardStyle: React.CSSProperties = {
  background: colors.bgCard,
  border: `1px solid ${colors.border}`,
  borderRadius: radii.lg,
  padding: spacing.xl,
  boxShadow: shadow,
};

export const metricStyle: React.CSSProperties = {
  fontSize: '1.8rem',
  fontWeight: typography.bold,
  margin: '0.5rem 0 0.2rem',
};

export const labelStyle: React.CSSProperties = {
  color: colors.textDim,
  fontSize: typography.xs,
  textTransform: 'uppercase' as const,
  letterSpacing: '0.05em',
};

export const selectStyle: React.CSSProperties = {
  padding: '0.4rem 0.6rem',
  background: colors.bgInput,
  border: `1px solid ${colors.borderLight}`,
  borderRadius: radii.sm,
  color: colors.text,
  fontSize: typography.small,
};

export const buttonPrimary: React.CSSProperties = {
  padding: '0.4rem 0.8rem',
  background: colors.blue,
  border: 'none',
  borderRadius: radii.pill,
  color: colors.ink,
  fontSize: typography.small,
  fontWeight: typography.semibold,
  cursor: 'pointer',
};

export const buttonGhost: React.CSSProperties = {
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  fontSize: '0.9rem',
  padding: '0 0.2rem',
};

export const tableHeaderStyle: React.CSSProperties = {
  padding: spacing.md,
  textAlign: 'left' as const,
  color: colors.textDim,
  fontWeight: typography.medium,
  fontSize: typography.xs,
  textTransform: 'uppercase' as const,
};

export const tableCellStyle: React.CSSProperties = {
  padding: '0.6rem 0.75rem',
};

export const statusBadge = (status: string): React.CSSProperties => ({
  padding: '0.15rem 0.5rem',
  borderRadius: radii.pill,
  fontSize: typography.xxs,
  fontWeight: typography.semibold,
  background: status === 'success' ? colors.successBg
    : status === 'error' ? colors.errorBg
    : colors.warningBg,
  color: status === 'success' ? colors.successText
    : status === 'error' ? colors.errorText
    : colors.warningText,
});

export const pageHeader: React.CSSProperties = {
  fontSize: typography.h1,
  fontWeight: typography.bold,
  margin: '0 0 0.3rem',
};

export const pageSubtitle: React.CSSProperties = {
  color: colors.textDim,
  fontSize: typography.body,
  margin: '0 0 2rem',
};
