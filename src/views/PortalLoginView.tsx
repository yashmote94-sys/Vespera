import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Lock, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api';
import { BrandLogo } from '../components/BrandLogo';
import type { AuthPortal, AuthUser, TenantSubscription } from '../types';

interface PortalLoginViewProps {
  portal: AuthPortal;
  onBackHome: () => void;
  onSwitchPortal: (path: string) => void;
  onLoginSuccess: (
    token: string,
    user: AuthUser,
    subscription: TenantSubscription | null
  ) => void;
}

const PORTAL_META: Record<
  AuthPortal,
  {
    eyebrow: string;
    title: string;
    subtitle: string;
    endpointNote: string;
    accounts: Array<{ label: string; email: string; venueSlug?: string; note: string }>;
  }
> = {
  owner: {
    eyebrow: 'Venue Owner Access',
    title: 'Owner Console Sign-In',
    subtitle:
      'Sign in to manage dining floor operations, menu catalog, QR tables, payout accounts, and your monthly venue license.',
    endpointNote: 'Restricted to registered Venue Owner accounts.',
    accounts: [
      {
        label: 'The Rusty Anchor',
        email: 'admin@rusty.com',
        note: 'Active Growth license',
      },
      {
        label: 'Cedar & Ember Kitchen',
        email: 'owner@cedarember.com',
        note: 'Expired Starter license (renewal flow)',
      },
    ],
  },
  staff: {
    eyebrow: 'Floor Operations Access',
    title: 'Waiter & Cashier Sign-In',
    subtitle:
      'Enter your assigned Venue Code and staff credentials. Waiters open Kitchen Dispatch; Cashiers open Settlement.',
    endpointNote: 'Requires your venue code and active staff account.',
    accounts: [
      {
        label: 'Waiter — The Rusty Anchor',
        email: 'waiter@rusty.com',
        venueSlug: 'rusty-anchor',
        note: 'Kitchen Dispatch access only',
      },
      {
        label: 'Cashier — The Rusty Anchor',
        email: 'cashier@rusty.com',
        venueSlug: 'rusty-anchor',
        note: 'Cashier Settlement access only',
      },
    ],
  },
  admin: {
    eyebrow: 'Platform Administration',
    title: 'Executive Admin Sign-In',
    subtitle:
      'Multi-venue governance console for onboarding properties, verifying subscription payouts, and auditing platform access.',
    endpointNote: 'Restricted strictly to authorized Platform Administrators.',
    accounts: [
      {
        label: 'Platform Administrator',
        email: 'super@tabletap.com',
        note: 'Full multi-venue oversight',
      },
    ],
  },
};

export function PortalLoginView({
  portal,
  onBackHome,
  onSwitchPortal,
  onLoginSuccess,
}: PortalLoginViewProps) {
  const meta = PORTAL_META[portal];
  const [venueSlug, setVenueSlug] = useState(portal === 'staff' ? '' : '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPreviewAccounts, setShowPreviewAccounts] = useState(false);
  const [allowPreviewAccounts, setAllowPreviewAccounts] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ show_demo_accounts: boolean }>('/api/public/config')
      .then((cfg) => setAllowPreviewAccounts(Boolean(cfg.show_demo_accounts)))
      .catch(() => setAllowPreviewAccounts(false));
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await apiRequest<{
        access_token: string;
        user: AuthUser;
        subscription: TenantSubscription | null;
      }>('/api/auth/login', {
        method: 'POST',
        body: {
          portal,
          venue_slug: portal === 'staff' ? venueSlug.trim().toLowerCase() : undefined,
          email: email.trim(),
          password,
        },
      });
      onLoginSuccess(res.access_token, res.user, res.subscription);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col">
      <header className="border-b border-white/[0.08] bg-[#09090B]">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={onBackHome}
            className="cursor-pointer whitespace-nowrap shrink-0"
          >
            <BrandLogo size="sm" />
          </button>

          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#121216] border border-white/10 rounded-2xl p-8 space-y-6">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium text-[#DEC086]">
              <Lock className="w-3.5 h-3.5" />
              <span>{meta.eyebrow}</span>
            </div>
            <h1 className="font-editorial text-3xl font-semibold text-white">{meta.title}</h1>
            <p className="text-xs text-zinc-400 leading-relaxed">{meta.subtitle}</p>
          </div>

          {error && (
            <div className="p-3.5 text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-lg leading-relaxed">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {portal === 'staff' && (
              <div>
                <label
                  htmlFor="portal-venue"
                  className="block text-xs font-medium text-zinc-300 mb-1.5"
                >
                  Venue Code
                </label>
                <input
                  id="portal-venue"
                  type="text"
                  required
                  value={venueSlug}
                  onChange={(e) => setVenueSlug(e.target.value)}
                  placeholder="Enter your venue code"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="portal-email"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Account Email
              </label>
              <input
                id="portal-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@venue.com"
                className="w-full px-3.5 py-2.5 text-sm bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
              />
            </div>

            <div>
              <label
                htmlFor="portal-password"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Password
              </label>
              <input
                id="portal-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 text-sm bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="pt-4 border-t border-white/[0.08] space-y-3">
            <div className="flex items-start gap-2 text-[11px] text-zinc-500">
              <ShieldCheck className="w-4 h-4 text-[#C9A461]/80 shrink-0 mt-0.5" />
              <span>
                {meta.endpointNote} Access locks automatically for 5 minutes after 5 failed
                attempts.
              </span>
            </div>

            {portal !== 'admin' && (
              <div className="text-xs text-zinc-400 flex items-center justify-between pt-1">
                <span>{portal === 'owner' ? 'Floor team member?' : 'Managing a venue?'}</span>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setEmail('');
                    setPassword('');
                    setVenueSlug('');
                    onSwitchPortal(portal === 'owner' ? '/login/staff' : '/login/owner');
                  }}
                  className="text-[#DEC086] hover:underline font-medium cursor-pointer"
                >
                  {portal === 'owner' ? 'Switch to Staff Sign-In' : 'Switch to Owner Sign-In'}
                </button>
              </div>
            )}

            {/* Preview Workspace Access (automatically hidden when PAYMENT_MODE=live) */}
            {allowPreviewAccounts && (
              <div className="pt-2 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowPreviewAccounts((v) => !v)}
                  className="w-full flex items-center justify-between text-xs text-zinc-500 hover:text-zinc-300 py-1 cursor-pointer"
                >
                  <span>Preview workspace credentials</span>
                  {showPreviewAccounts ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {showPreviewAccounts && (
                  <div className="mt-2 space-y-2">
                    {meta.accounts.map((acc) => (
                      <button
                        key={acc.email}
                        type="button"
                        onClick={() => {
                          setEmail(acc.email);
                          setPassword('password123');
                          if (acc.venueSlug) setVenueSlug(acc.venueSlug);
                          setError(null);
                        }}
                        className="w-full text-left p-3 rounded-lg bg-[#09090B] border border-white/[0.08] hover:border-[#C9A461]/40 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-zinc-200">{acc.label}</span>
                          <span className="text-[11px] font-mono text-[#DEC086]">{acc.email}</span>
                        </div>
                        <p className="text-[11px] text-zinc-500 mt-1">{acc.note}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
