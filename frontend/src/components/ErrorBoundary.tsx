/**
 * Phantom Hunter — Error Boundary
 *
 * Catches React rendering errors and shows a styled fallback
 * instead of a white screen crash.
 */

import React from 'react';
import { colors, gradients, shadow } from '../styles/tokens';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

const button = (primary: boolean): React.CSSProperties => ({
  padding: '0.65rem 1.3rem', borderRadius: 999, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', color: colors.ink,
  background: primary ? colors.blue : colors.white, border: primary ? '1px solid transparent' : `1px solid ${colors.borderLight}`,
});

/** `page` names the view this boundary guards: one broken page then leaves the others working. */
type Props = { children: React.ReactNode; page?: string };

export default class ErrorBoundary extends React.Component<Props, ErrorBoundaryState> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[ErrorBoundary] Caught error:', error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', background: gradients.background, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Inter', system-ui, sans-serif", padding: '2rem' }}>
          <div role="alert" style={{ maxWidth: 480, background: colors.white, border: `1px solid ${colors.border}`, borderRadius: 22, boxShadow: shadow, padding: '2.25rem', textAlign: 'center' }}>
            <h2 style={{ color: colors.ink, fontSize: '1.4rem', fontWeight: 600, margin: '0 0 0.5rem 0' }}>Something went wrong</h2>
            <p style={{ color: colors.textMuted, fontSize: 15, margin: '0 0 1.5rem 0', lineHeight: 1.6 }}>
              {this.props.page ? `The ${this.props.page} page hit an error. The other pages still work.` : 'This page hit an error.'} Try again, or go to the Overview. Your data is safe on the server.
            </p>

            {this.state.error && (
              <pre style={{ background: colors.peachTint, borderRadius: 12, padding: '0.75rem', marginBottom: '1.5rem', color: colors.peachDeep, fontSize: 12.5, textAlign: 'left', overflow: 'auto', maxHeight: 120, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {this.state.error.message}
              </pre>
            )}

            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
              <button onClick={this.handleRetry} style={button(true)}>Try again</button>
              <button onClick={() => { window.location.href = `${import.meta.env.BASE_URL}phantom`; }} style={button(false)}>Go to the Overview</button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
