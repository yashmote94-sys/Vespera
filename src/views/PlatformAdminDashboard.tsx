import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Building2,
  CreditCard,
  ExternalLink,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Wallet,
} from 'lucide-react';
import { apiRequest, formatINR, formatRelativeTime, formatShortDate } from '../api';
import { BrandLogo } from '../components/BrandLogo';
import { ChangePasswordModal } from '../components/ChangePasswordModal';
import { PaymentReceivingEditor } from '../components/PaymentReceivingEditor';
import type {
  AdminBar,
  AuditLogEntry,
  AuthUser,
  PaymentReceivingProfile,
  SubscriptionInvoice,
} from '../types';

interface PlatformAdminDashboardProps {
  token: string;
  user: AuthUser;
  onOpenCustomerMenu: (slug: string, qrToken: string) => void;
  onTokenRotated: (nextToken: string) => void;
  onLogout: () => void;
}

type AdminSection = 'venues' | 'payments' | 'payouts' | 'audit';

export function PlatformAdminDashboard({
  token,
  user,
  onOpenCustomerMenu,
  onTokenRotated,
  onLogout,
}: PlatformAdminDashboardProps) {
  const [bars, setBars] = useState<AdminBar[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [invoices, setInvoices] = useState<SubscriptionInvoice[]>([]);
  const [platformProfile, setPlatformProfile] = useState<PaymentReceivingProfile | null>(null);
  const [section, setSection] = useState<AdminSection>('venues');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired' | 'suspended'>(
    'all'
  );
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const [form, setForm] = useState({
    name: '',
    slug: '',
    cuisine_type: 'Fine Dining & Bar',
    owner_name: '',
    owner_email: '',
    owner_password: '',
    plan_code: 'growth',
  });

  const fetchAll = useCallback(async () => {
    try {
      const [barsRes, logsRes, invoicesRes, profileRes] = await Promise.all([
        apiRequest<AdminBar[]>('/api/admin/bars', { token }),
        apiRequest<AuditLogEntry[]>('/api/admin/audit-logs', { token }),
        apiRequest<SubscriptionInvoice[]>('/api/admin/invoices', { token }),
        apiRequest<PaymentReceivingProfile>('/api/admin/payment-settings', { token }),
      ]);
      setBars(barsRes);
      setAuditLogs(logsRes);
      setInvoices(invoicesRes);
      setPlatformProfile(profileRes);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load platform data',
      });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleSavePlatformProfile = async (payload: {
    display_name: string;
    upi_id: string;
    bank_account_holder: string;
    bank_name: string;
    bank_account_number: string;
    bank_ifsc: string;
    payment_link_url: string;
    accept_cash: boolean;
    instructions: string;
  }) => {
    setBusy(true);
    setBanner(null);
    try {
      const updated = await apiRequest<PaymentReceivingProfile>('/api/admin/payment-settings', {
        method: 'PUT',
        token,
        body: payload,
      });
      setPlatformProfile(updated);
      setBanner({
        type: 'success',
        text: 'Platform payout accounts updated. Venue owners see these details immediately at renewal.',
      });
      await fetchAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save receiving options',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReviewInvoice = async (invoiceId: number, action: 'approve' | 'reject') => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/invoices/${invoiceId}/review`, {
        method: 'POST',
        token,
        body: { action },
      });
      setBanner({ type: 'success', text: res.message });
      await fetchAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to review subscription payment',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async (tenantId: number) => {
    setBanner(null);
    try {
      await apiRequest(`/api/admin/bars/${tenantId}/status`, { method: 'PUT', token });
      await fetchAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update venue status',
      });
    }
  };

  const handleSubAction = async (tenantId: number, action: 'extend' | 'expire') => {
    setBanner(null);
    try {
      await apiRequest(`/api/admin/bars/${tenantId}/subscription`, {
        method: 'PUT',
        token,
        body: { action },
      });
      setBanner({
        type: 'success',
        text:
          action === 'extend'
            ? 'Monthly license extended by 30 days.'
            : 'Monthly license marked expired (property paused until renewed).',
      });
      await fetchAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update license',
      });
    }
  };

  const handleOnboardVenue = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiRequest('/api/admin/bars', {
        method: 'POST',
        token,
        body: form,
      });
      setForm({
        name: '',
        slug: '',
        cuisine_type: 'Fine Dining & Bar',
        owner_name: '',
        owner_email: '',
        owner_password: '',
        plan_code: 'growth',
      });
      setShowCreateModal(false);
      setBanner({
        type: 'success',
        text: 'Property onboarded with active monthly license, owner credentials, and initial Table QR.',
      });
      await fetchAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to onboard property',
      });
    } finally {
      setBusy(false);
    }
  };

  const filteredBars = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bars.filter((b) => {
      if (statusFilter === 'active' && (!b.is_active || !b.subscription?.is_entitled)) return false;
      if (statusFilter === 'expired' && b.subscription?.is_entitled) return false;
      if (statusFilter === 'suspended' && b.is_active) return false;
      if (
        q &&
        !b.name.toLowerCase().includes(q) &&
        !b.slug.toLowerCase().includes(q) &&
        !(b.owner_email || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [bars, search, statusFilter]);

  const metrics = useMemo(() => {
    const mrr = bars.reduce(
      (sum, b) =>
        b.is_active && b.subscription?.is_entitled
          ? sum + Number(b.subscription.monthly_price_inr)
          : sum,
      0
    );
    const activeSubs = bars.filter((b) => b.is_active && b.subscription?.is_entitled).length;
    const gmv = bars.reduce((sum, b) => sum + Number(b.total_revenue), 0);
    const pendingReviews = invoices.filter((i) => i.status === 'pending' && i.payer_reference).length;
    return { total: bars.length, activeSubs, mrr, arr: mrr * 12, gmv, pendingReviews };
  }, [bars, invoices]);

  const navItems = [
    { id: 'venues', label: 'Properties & Licenses', icon: Building2 },
    {
      id: 'payments',
      label:
        metrics.pendingReviews > 0
          ? `Payout Verification (${metrics.pendingReviews})`
          : 'Payout Verification',
      icon: CreditCard,
    },
    { id: 'payouts', label: 'Receiving Accounts', icon: Wallet },
    { id: 'audit', label: 'Security Audit', icon: Shield },
  ] as const;

  const sectionLabel =
    section === 'venues'
      ? 'Properties & Licenses'
      : section === 'payments'
        ? 'Payout Verification'
        : section === 'payouts'
          ? 'Receiving Accounts'
          : 'Security Audit';

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col lg:flex-row">
      {/* Executive Platform Sidebar */}
      <aside className="lg:w-64 bg-[#0C0C0F] border-b lg:border-b-0 lg:border-r border-white/[0.08] flex flex-col justify-between shrink-0">
        <div>
          <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.08]">
            <BrandLogo size="sm" />
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden text-xs font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              Sign Out
            </button>
          </div>

          <div className="px-4 py-5 space-y-6">
            <div className="px-2 space-y-1">
              <p className="text-xs text-zinc-500">Executive Governance</p>
              <p className="text-sm font-semibold text-zinc-100">Vespera Platform</p>
              <p className="text-xs font-mono text-[#DEC086] tabular-nums">
                {formatINR(metrics.mrr)}/mo MRR
              </p>
            </div>

            <nav className="flex lg:flex-col gap-1 overflow-x-auto">
              {navItems.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSection(id);
                    setBanner(null);
                  }}
                  className={`flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    section === id
                      ? 'bg-[#C9A461] text-[#09090B] font-semibold'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          </div>
        </div>

        <div className="hidden lg:flex items-center justify-between px-5 py-4 border-t border-white/[0.08] gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-zinc-200 truncate">{user.name}</p>
            <p className="text-[11px] text-zinc-500 truncate">{user.email}</p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowPasswordModal(true)}
              title="Update Password"
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] rounded-lg transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-[#0C0C0F] border-b border-white/[0.08] px-6 flex items-center justify-between gap-4">
          <div className="text-xs text-zinc-400 truncate">
            <span>Vespera Platform</span>
            <span className="mx-2 text-zinc-600">/</span>
            <span className="font-semibold text-zinc-100">{sectionLabel}</span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={fetchAll}
              title="Refresh platform data"
              className="p-2 text-zinc-400 hover:text-zinc-100 bg-white/[0.05] hover:bg-white/[0.1] rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Onboard Property
            </button>
          </div>
        </header>

        <main className="p-6 max-w-6xl w-full space-y-6">
          {banner && (
            <div
              className={`p-4 text-xs rounded-xl border ${
                banner.type === 'error'
                  ? 'text-red-300 bg-red-950/50 border-red-500/30'
                  : 'text-emerald-300 bg-emerald-950/40 border-emerald-500/30'
              }`}
            >
              {banner.text}
            </div>
          )}

          {/* Executive SaaS KPI Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
              <p className="text-xs text-zinc-400">Monthly Recurring Revenue</p>
              <p className="font-mono text-2xl font-bold text-[#DEC086] mt-1.5 tabular-nums">
                {formatINR(metrics.mrr)}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1 font-mono tabular-nums">
                ARR {formatINR(metrics.arr)}
              </p>
            </div>
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
              <p className="text-xs text-zinc-400">Active Licensed Venues</p>
              <p className="font-mono text-2xl font-bold text-emerald-400 mt-1.5 tabular-nums">
                {metrics.activeSubs} / {metrics.total}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">
                {metrics.total - metrics.activeSubs} paused or expired
              </p>
            </div>
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
              <p className="text-xs text-zinc-400">Payouts Awaiting Review</p>
              <p className="font-mono text-2xl font-bold text-zinc-100 mt-1.5 tabular-nums">
                {metrics.pendingReviews}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">
                {metrics.pendingReviews > 0 ? 'Owner UTRs ready to verify' : 'All invoices reconciled'}
              </p>
            </div>
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
              <p className="text-xs text-zinc-400">Platform Dining Volume</p>
              <p className="font-mono text-2xl font-bold text-zinc-100 mt-1.5 tabular-nums">
                {formatINR(metrics.gmv)}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">Settled guest folios</p>
            </div>
          </section>

          {section === 'venues' ? (
            <>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search property, slug, or owner..."
                    className="w-full pl-10 pr-3.5 py-2 text-sm bg-[#121216] border border-white/[0.08] text-zinc-100 placeholder:text-zinc-500 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#121216] border border-white/[0.08] rounded-lg w-fit">
                  {(['all', 'active', 'expired', 'suspended'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setStatusFilter(s)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                        statusFilter === s
                          ? 'bg-[#C9A461] text-[#09090B] font-semibold'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                {loading ? (
                  <div className="p-8 text-sm text-zinc-500">Loading properties...</div>
                ) : filteredBars.length === 0 ? (
                  <div className="p-10 text-center text-sm text-zinc-500">
                    No properties match your current filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/[0.08] bg-[#16161C] text-xs font-medium text-zinc-400">
                          <th className="py-3 px-5">Property</th>
                          <th className="py-3 px-5">License Tier</th>
                          <th className="py-3 px-5">Billing Status</th>
                          <th className="py-3 px-5 text-right">Dining GMV</th>
                          <th className="py-3 px-5">Access</th>
                          <th className="py-3 px-5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06] text-sm">
                        {filteredBars.map((bar) => {
                          const sub = bar.subscription;
                          const subEntitled = Boolean(sub?.is_entitled);
                          return (
                            <tr key={bar.id} className="hover:bg-white/[0.02]">
                              <td className="py-3.5 px-5">
                                <p className="font-semibold text-zinc-100">{bar.name}</p>
                                <p className="text-xs text-zinc-500 font-mono">
                                  {bar.slug} · {bar.owner_email || 'No owner'}
                                </p>
                              </td>
                              <td className="py-3.5 px-5">
                                {sub ? (
                                  <>
                                    <p className="font-medium text-zinc-200">{sub.plan_name}</p>
                                    <p className="text-xs font-mono text-[#DEC086] tabular-nums">
                                      {formatINR(sub.monthly_price_inr)}/mo
                                    </p>
                                  </>
                                ) : (
                                  <span className="text-xs text-zinc-500">—</span>
                                )}
                              </td>
                              <td className="py-3.5 px-5 text-xs">
                                {sub ? (
                                  <>
                                    <span
                                      className={`font-semibold ${
                                        subEntitled ? 'text-emerald-400' : 'text-red-400'
                                      }`}
                                    >
                                      {subEntitled
                                        ? `Active · ${sub.days_remaining}d left`
                                        : 'Expired'}
                                    </span>
                                    <span className="block text-zinc-500 mt-0.5">
                                      Ends {formatShortDate(sub.current_period_end)}
                                    </span>
                                  </>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="py-3.5 px-5 text-right font-mono font-semibold text-zinc-200 tabular-nums">
                                {formatINR(bar.total_revenue)}
                              </td>
                              <td className="py-3.5 px-5">
                                <span
                                  className={`text-xs font-semibold ${
                                    bar.is_active ? 'text-emerald-400' : 'text-red-400'
                                  }`}
                                >
                                  {bar.is_active ? 'Active' : 'Suspended'}
                                </span>
                              </td>
                              <td className="py-3.5 px-5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  {bar.sample_qr_token && bar.is_active && subEntitled && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenCustomerMenu(bar.slug, bar.sample_qr_token!)
                                      }
                                      title="Open guest menu"
                                      className="p-1.5 text-zinc-400 hover:text-zinc-100 bg-white/[0.05] hover:bg-white/[0.1] rounded-md transition-colors cursor-pointer"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSubAction(bar.id, subEntitled ? 'expire' : 'extend')
                                    }
                                    className="px-2.5 py-1 text-xs font-medium text-zinc-200 bg-white/[0.06] hover:bg-white/[0.12] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    {subEntitled ? 'Expire Plan' : 'Extend +30d'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleStatus(bar.id)}
                                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                      bar.is_active
                                        ? 'text-red-300 bg-red-950/60 hover:bg-red-900/60'
                                        : 'text-emerald-300 bg-emerald-950/60 hover:bg-emerald-900/60'
                                    }`}
                                  >
                                    {bar.is_active ? 'Suspend' : 'Activate'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : section === 'payments' ? (
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
              {invoices.length === 0 ? (
                <p className="p-8 text-xs text-zinc-500">No subscription invoices recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-white/[0.08] bg-[#16161C] text-xs text-zinc-400">
                        <th className="py-3 px-5 font-medium">Invoice &amp; Property</th>
                        <th className="py-3 px-5 font-medium">Plan</th>
                        <th className="py-3 px-5 font-medium">Owner UTR / Reference</th>
                        <th className="py-3 px-5 font-medium">Status</th>
                        <th className="py-3 px-5 font-medium text-right">Amount</th>
                        <th className="py-3 px-5 font-medium text-right">Verification</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] text-xs">
                      {invoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-white/[0.02]">
                          <td className="py-3.5 px-5">
                            <p className="font-semibold text-zinc-100">
                              {inv.tenant_name || `Property #${inv.tenant_id}`}
                            </p>
                            <p className="font-mono text-[11px] text-zinc-500">
                              INV-{String(inv.id).padStart(4, '0')} ·{' '}
                              {formatRelativeTime(inv.created_at)}
                            </p>
                          </td>
                          <td className="py-3.5 px-5 text-zinc-200">{inv.plan_name} Monthly</td>
                          <td className="py-3.5 px-5 font-mono text-[#DEC086]">
                            {inv.payer_reference || inv.gateway_payment_id || (
                              <span className="text-zinc-500 font-sans">No ref submitted yet</span>
                            )}
                          </td>
                          <td className="py-3.5 px-5">
                            <span
                              className={`font-semibold capitalize ${
                                inv.status === 'paid'
                                  ? 'text-emerald-400'
                                  : inv.status === 'pending'
                                    ? 'text-amber-400'
                                    : 'text-red-400'
                              }`}
                            >
                              {inv.status === 'pending' && inv.payer_reference
                                ? 'Awaiting approval'
                                : inv.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono font-semibold text-zinc-100 tabular-nums">
                            {formatINR(inv.amount_inr)}
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            {inv.status === 'pending' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleReviewInvoice(inv.id, 'approve')}
                                  className="px-2.5 py-1 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  Approve (+30d)
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleReviewInvoice(inv.id, 'reject')}
                                  className="px-2.5 py-1 text-xs font-medium text-red-300 bg-red-950/60 hover:bg-red-900/60 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span className="text-zinc-500">
                                {inv.paid_at ? `Settled ${formatShortDate(inv.paid_at)}` : 'Closed'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : section === 'payouts' && platformProfile ? (
            <PaymentReceivingEditor
              profile={platformProfile}
              title="Platform Subscription Receiving Accounts"
              subtitle="Configure your own UPI ID, bank account, or hosted payment link. Every restaurant owner sees these exact details when paying or renewing their monthly Vespera license."
              allowCashToggle={false}
              saving={busy}
              onSave={handleSavePlatformProfile}
            />
          ) : (
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-[#16161C] text-xs text-zinc-400">
                      <th className="py-3 px-5 font-medium">Event</th>
                      <th className="py-3 px-5 font-medium">Property</th>
                      <th className="py-3 px-5 font-medium">Actor</th>
                      <th className="py-3 px-5 font-medium">Detail</th>
                      <th className="py-3 px-5 font-medium text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-xs">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-5 font-mono text-[#DEC086]">{log.action}</td>
                        <td className="py-3 px-5 text-zinc-300">{log.tenant_name || 'Platform'}</td>
                        <td className="py-3 px-5 text-zinc-200">
                          {log.actor_email}{' '}
                          <span className="text-zinc-500">· {log.actor_role}</span>
                        </td>
                        <td className="py-3 px-5 text-zinc-400">{log.detail}</td>
                        <td className="py-3 px-5 text-right text-zinc-500 tabular-nums">
                          {formatRelativeTime(log.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Onboard New Property Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121216] max-w-lg w-full rounded-xl border border-white/10 overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-zinc-100">Onboard New Property</h2>
                <p className="text-xs text-zinc-400">
                  Provisions an isolated venue workspace, monthly license, owner login, and Table 01 QR.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-xs text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleOnboardVenue} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">Property Name</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Obsidian Cellar"
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">Venue Code (optional)</label>
                  <input
                    type="text"
                    value={form.slug}
                    onChange={(e) => setForm((p) => ({ ...p, slug: e.target.value }))}
                    placeholder="obsidian-cellar"
                    className="w-full px-3.5 py-2 text-sm font-mono bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">Concept / Cuisine</label>
                  <input
                    type="text"
                    value={form.cuisine_type}
                    onChange={(e) => setForm((p) => ({ ...p, cuisine_type: e.target.value }))}
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">Monthly License</label>
                  <select
                    value={form.plan_code}
                    onChange={(e) => setForm((p) => ({ ...p, plan_code: e.target.value }))}
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  >
                    <option value="starter">Starter — ₹1,499/mo</option>
                    <option value="growth">Growth — ₹3,499/mo</option>
                    <option value="signature">Signature — ₹6,999/mo</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">Owner Name</label>
                  <input
                    type="text"
                    required
                    value={form.owner_name}
                    onChange={(e) => setForm((p) => ({ ...p, owner_name: e.target.value }))}
                    placeholder="Full name"
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">Owner Email</label>
                  <input
                    type="email"
                    required
                    value={form.owner_email}
                    onChange={(e) => setForm((p) => ({ ...p, owner_email: e.target.value }))}
                    placeholder="owner@venue.com"
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-300 mb-1">
                  Initial Owner Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={form.owner_password}
                  onChange={(e) => setForm((p) => ({ ...p, owner_password: e.target.value }))}
                  placeholder="Strong password"
                  className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="flex-1 py-2.5 px-4 text-xs font-medium text-zinc-300 bg-white/5 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-2.5 px-4 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {busy ? 'Onboarding...' : 'Create Property'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showPasswordModal && (
        <ChangePasswordModal
          token={token}
          onClose={() => setShowPasswordModal(false)}
          onTokenRotated={onTokenRotated}
        />
      )}
    </div>
  );
}
