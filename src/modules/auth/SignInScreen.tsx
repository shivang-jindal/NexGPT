import { useState } from 'react';
import { Loader2, LogIn, AlertTriangle, RotateCw, WifiOff } from 'lucide-react';
import { Button } from '@/shared/components/Button';
import { NexGPTLogo } from '@/shared/components/brand/NexGPTLogo';
import { useAuth } from './authContext';

/**
 * The gate screen.
 *
 * Reached only while signed out or unconfigured. Deliberately austere: no nav,
 * no data, nothing that would leak the shape of what is behind it.
 *
 * Sharp edges and monochrome, per the app's rules. Red is not used here — a
 * failed sign-in is a normal state, not a destructive action.
 */

const FIREBASE_VARS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
];

function SetupPanel() {
  const { retryConfiguration } = useAuth();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(FIREBASE_VARS.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="w-full max-w-lg border border-white/10 bg-surface">
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
        <AlertTriangle className="h-4 w-4 text-ink-400" />
        <p className="text-sm font-medium">Sign-in is not configured</p>
      </div>

      <div className="space-y-4 px-4 py-4 text-sm text-ink-300">
        <p>
          This build has no Firebase config, so it cannot verify who you are. Add these to
          <code className="mx-1 bg-surface-muted px-1 py-0.5 text-[12px] text-ink-100">.env.local</code>
          and rebuild:
        </p>

        <div className="relative border border-white/10 bg-surface-muted">
          <pre className="overflow-x-auto px-3 py-2.5 text-[12px] leading-relaxed text-ink-200">
            {FIREBASE_VARS.map((v) => `${v}=`).join('\n')}
          </pre>
          <button
            type="button"
            onClick={copy}
            className="absolute right-2 top-2 border border-white/10 bg-surface px-2 py-1 text-[11px] text-ink-300 hover:text-ink-100"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <p className="text-[13px] text-ink-400">
          These are public web-config values — Firebase publishes them in every client. Never put
          an Admin SDK key or a service-account JSON here; those bypass the security rules.
        </p>

        <Button onClick={retryConfiguration} className="w-full">
          <RotateCw className="mr-2 h-4 w-4" />
          Retry
        </Button>
      </div>
    </div>
  );
}

function SignInPanel() {
  const { signIn, signInFallback, signingIn, error } = useAuth();

  return (
    <div className="w-full max-w-sm space-y-4">
      <div className="space-y-1 text-center">
        <h1 className="text-lg font-semibold">Sign in to continue</h1>
        <p className="text-sm text-ink-400">
          NexGPT keeps your records under your own account.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 border border-white/10 bg-surface px-3 py-2.5 text-[13px] text-ink-200">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" />
          <span>{error}</span>
        </div>
      )}

      <Button onClick={signIn} disabled={signingIn} className="w-full">
        {signingIn ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Signing in...
          </>
        ) : (
          <>
            <LogIn className="mr-2 h-4 w-4" />
            Continue with Google
          </>
        )}
      </Button>

      {/* The popup path is preferred; this exists because a blocked popup is a
          real failure mode in an Electron shell, not a hypothetical one. */}
      <button
        type="button"
        onClick={signInFallback}
        disabled={signingIn}
        className="w-full text-center text-[13px] text-ink-500 underline-offset-2 hover:text-ink-300 hover:underline disabled:opacity-50"
      >
        Use the full-page sign-in instead
      </button>
    </div>
  );
}

export default function SignInScreen() {
  const { status } = useAuth();

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-soft px-4 py-12">
      <div className="flex w-full max-w-lg flex-col items-center gap-8">
        <div className="flex flex-col items-center gap-3">
          <NexGPTLogo size={48} />
          <p className="text-sm font-medium tracking-wide text-ink-200">NexGPT</p>
        </div>

        {status === 'unconfigured' ? <SetupPanel /> : <SignInPanel />}
      </div>
    </div>
  );
}

/** First-paint state, before Firebase has reported anything. */
export function AuthBootScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-soft">
      <div className="flex flex-col items-center gap-4">
        <NexGPTLogo size={40} />
        <Loader2 className="h-5 w-5 animate-spin text-ink-500" />
      </div>
    </div>
  );
}