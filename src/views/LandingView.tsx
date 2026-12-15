import { useEffect, useState } from 'react';
import { ArrowRight, Check, QrCode } from 'lucide-react';
import { apiRequest, formatINR } from '../api';
import { BrandLogo } from '../components/BrandLogo';
import type { SubscriptionPlan } from '../types';

const HERO_IMAGE = '/src/assets/images/hero_luxury_lounge_1797345706997.jpg';

interface LandingViewProps {
  onNavigate: (path: string) => void;
}

export function LandingView({ onNavigate }: LandingViewProps) {
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [heroBroken, setHeroBroken] = useState(false);

  useEffect(() => {
    apiRequest<SubscriptionPlan[]>('/api/public/plans')
      .then(setPlans)
      .catch(() => setPlans([]));
  }, []);

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      {/* Top Bar Contract: 3 clean zones */}
      <header className="sticky top-0 z-30 bg-[#09090B]/92 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="cursor-pointer whitespace-nowrap shrink-0"
          >
            <BrandLogo size="md" />
          </button>

          <nav className="hidden md:flex items-center gap-7 text-xs font-medium text-zinc-400">
            <a
              href="#capabilities"
              className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <button
              type="button"
              onClick={() => onNavigate('/menu/rusty-anchor/table_10_secret_xyz')}
              className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Guest Experience
            </button>
            <a
              href="#pricing"
              className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <button
              type="button"
              onClick={() => onNavigate('/login/staff')}
              className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Floor Staff
            </button>
          </nav>

          <button
            type="button"
            onClick={() => onNavigate('/login/owner')}
            className="px-4 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Venue Sign In
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-12 lg:py-20 space-y-24">
        {/* 2-Column Editorial Hero */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between gap-10 py-2">
            <div className="space-y-5">
              <p className="text-xs font-medium text-[#DEC086]">
                Hospitality Operating System for Fine Dining &amp; Lounges
              </p>
              <h1 className="font-editorial text-5xl sm:text-6xl font-semibold tracking-tight text-white leading-[1.05] [text-wrap:balance]">
                Seamless table service. Uncompromising floor control.
              </h1>
              <p className="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-xl">
                Vespera unites dark-editorial QR ordering, live kitchen ticket orchestration, direct
                UPI and bank settlement, and role-isolated portals for Owners, Waiters, and Cashiers.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => onNavigate('/login/owner')}
                className="inline-flex items-center gap-2 px-5 py-3 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Open Venue Console</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/menu/rusty-anchor/table_10_secret_xyz')}
                className="inline-flex items-center gap-2 px-5 py-3 text-xs font-medium text-zinc-200 bg-[#121216] hover:bg-[#18181E] border border-white/10 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <QrCode className="w-4 h-4 text-[#DEC086]" />
                <span>Preview Guest Menu</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 min-h-[340px] rounded-2xl overflow-hidden border border-white/10 bg-[#121216] relative">
            {!heroBroken ? (
              <img
                src={HERO_IMAGE}
                alt="Evening cocktail lounge operating on Vespera"
                referrerPolicy="no-referrer"
                onError={() => setHeroBroken(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#18181E] to-[#09090B]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#09090B]/90 via-transparent to-transparent" />
            <div className="absolute bottom-6 left-6 right-6 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs text-[#DEC086]">Contactless Tableside Hospitality</p>
                <p className="font-editorial text-2xl font-semibold text-white">
                  From first pour to final folio
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/bill/rusty-anchor/table_04_bar_main')}
                className="text-xs font-medium text-zinc-200 hover:text-[#DEC086] transition-colors whitespace-nowrap cursor-pointer"
              >
                Inspect Live Folio →
              </button>
            </div>
          </div>
        </section>

        {/* Asymmetric Commercial Capabilities Bento */}
        <section id="capabilities" className="space-y-8">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-medium text-[#DEC086]">Platform Architecture</p>
            <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-zinc-100 [text-wrap:balance]">
              Built for busy dining floors and strict financial accountability
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <article className="lg:col-span-7 bg-[#121216] border border-white/[0.08] rounded-xl p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <p className="text-xs text-zinc-500 font-mono">01 · Guest Dining</p>
                <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-white">
                  Editorial QR Menus &amp; Real-Time Table Folios
                </h3>
                <p className="text-sm text-zinc-400 leading-relaxed max-w-xl">
                  Guests scan their table crest to browse photography-led menus, send rounds directly
                  to the kitchen with dietary notes, track preparation progress live, and settle
                  without waiting for a bill folder.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-6 pt-4 border-t border-white/[0.06] text-xs text-zinc-400">
                <span>Zero app downloads</span>
                <span aria-hidden="true">·</span>
                <span>Live 4-stage order tracker</span>
                <span aria-hidden="true">·</span>
                <span>Isolated from staff portals</span>
              </div>
            </article>

            <article className="lg:col-span-5 bg-[#121216] border border-white/[0.08] rounded-xl p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <p className="text-xs text-zinc-500 font-mono">02 · Direct Settlement</p>
                <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-white">
                  Your Own UPI &amp; Bank Payouts
                </h3>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Every venue adds its own UPI ID, bank account, or hosted payment link. Vespera
                  generates exact-amount QR codes at checkout and routes UTR references straight to
                  the cashier desk.
                </p>
              </div>
              <div className="pt-4 border-t border-white/[0.06] text-xs text-zinc-400">
                100% direct-to-venue funds · Instant UTR matching
              </div>
            </article>

            <article className="lg:col-span-5 bg-[#121216] border border-white/[0.08] rounded-xl p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <p className="text-xs text-zinc-500 font-mono">03 · Role Segregation</p>
                <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-white">
                  Isolated Staff &amp; Cashier Terminals
                </h3>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Waiters operate strictly on the Kitchen Dispatch queue while Cashiers handle folio
                  reconciliation and shift ledgers—authenticated through venue-bound sign-in with
                  server-enforced access boundaries.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/login/staff')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#DEC086] hover:underline w-fit cursor-pointer"
              >
                <span>Open Floor Staff Portal</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </article>

            <article className="lg:col-span-7 bg-[#121216] border border-white/[0.08] rounded-xl p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <p className="text-xs text-zinc-500 font-mono">04 · Executive Control</p>
                <h3 className="font-editorial text-2xl sm:text-3xl font-semibold text-white">
                  Live Floor Telemetry, Menu Management &amp; Audit Logs
                </h3>
                <p className="text-sm text-zinc-400 leading-relaxed max-w-xl">
                  Monitor table occupancy, daily settled revenue, average check size, and top-selling
                  dishes in real time. Print table QR kits, provision staff roles, and review every
                  sign-in and settlement in one audit ledger.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/login/owner')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#DEC086] hover:underline w-fit cursor-pointer"
              >
                <span>Sign In to Owner Console</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </article>
          </div>
        </section>

        {/* Monthly Licensing Plans */}
        <section id="pricing" className="space-y-8 pt-2">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-medium text-[#DEC086]">Monthly Venue Licensing</p>
            <h2 className="font-editorial text-3xl sm:text-4xl font-semibold text-zinc-100">
              Predictable Monthly Plans Scaled to Your Floor
            </h2>
            <p className="text-sm text-zinc-400">
              Zero per-order commission. Keep 100% of your guest payments and manage your 30-day
              venue subscription directly inside the Owner Console.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {plans.map((plan) => {
              const highlighted = plan.code === 'growth';
              return (
                <article
                  key={plan.id}
                  className={`rounded-xl p-7 flex flex-col justify-between gap-6 border ${
                    highlighted
                      ? 'bg-[#15151B] border-[#C9A461]/50'
                      : 'bg-[#121216] border-white/[0.08]'
                  }`}
                >
                  <div className="space-y-5">
                    <div>
                      <p className="text-xs text-[#DEC086] font-medium">{plan.tagline}</p>
                      <h3 className="font-editorial text-3xl font-semibold text-white mt-1">
                        {plan.name}
                      </h3>
                    </div>

                    <div className="pb-5 border-b border-white/[0.08]">
                      <span className="font-mono text-3xl font-bold text-zinc-100 tabular-nums">
                        {formatINR(plan.monthly_price_inr)}
                      </span>
                      <span className="text-xs text-zinc-400 ml-1.5">/ month</span>
                    </div>

                    <ul className="space-y-2.5">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5 text-xs text-zinc-300">
                          <Check className="w-4 h-4 text-[#C9A461] shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate('/login/owner')}
                    className={`w-full py-2.5 px-4 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      highlighted
                        ? 'text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086]'
                        : 'text-zinc-100 bg-white/[0.07] hover:bg-white/[0.12] border border-white/10'
                    }`}
                  >
                    Get Started with {plan.name}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08] mt-16">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <span aria-hidden="true">·</span>
            <span>Hospitality Ordering &amp; Operations</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onNavigate('/login/owner')}
              className="hover:text-zinc-200 transition-colors cursor-pointer"
            >
              Owner Portal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/login/staff')}
              className="hover:text-zinc-200 transition-colors cursor-pointer"
            >
              Staff Portal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/login/admin')}
              className="hover:text-zinc-200 transition-colors cursor-pointer"
            >
              Platform Administration
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
