import { SignIn, SignUp } from '@clerk/react';
import { useMemo } from 'react';
import { useAppearance } from '../../theme/appearance';

/** Clerk's components themed with the live SyncLab tokens (theme and accent aware). */
function useClerkAppearance() {
  const resolved = useAppearance((s) => s.resolved);
  const accent = useAppearance((s) => s.accent);
  return useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(`--${name}`).trim();
    return {
      variables: {
        colorPrimary: v('accent'),
        colorPrimaryForeground: v('on-fill'),
        colorDanger: v('danger'),
        colorSuccess: v('success'),
        colorBackground: v('surface'),
        colorForeground: v('fg'),
        colorMutedForeground: v('fg-secondary'),
        colorInput: v('surface'),
        colorInputForeground: v('fg'),
        colorBorder: v('border-strong'),
        colorRing: v('focus-ring'),
        fontFamily: v('font-sans') || 'system-ui, sans-serif',
        borderRadius: '10px',
      },
      elements: {
        rootBox: { width: '100%' },
        cardBox: { width: '100%', boxShadow: 'none', border: 'none' },
        card: { boxShadow: 'none', border: 'none', padding: 0, background: 'transparent' },
        header: { display: 'none' },
        footer: { background: 'transparent' },
      },
    };
    // Recompute when the theme or accent changes; the CSS variables change with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved, accent]);
}

export function ClerkSignInPanel({ next }: { next: string }) {
  const appearance = useClerkAppearance();
  return (
    <SignIn
      routing="hash"
      signUpUrl="/register"
      forceRedirectUrl={next}
      signUpForceRedirectUrl={next}
      appearance={appearance}
    />
  );
}

export function ClerkSignUpPanel({ next }: { next: string }) {
  const appearance = useClerkAppearance();
  return (
    <SignUp
      routing="hash"
      signInUrl="/login"
      forceRedirectUrl={next}
      signInForceRedirectUrl={next}
      appearance={appearance}
    />
  );
}
