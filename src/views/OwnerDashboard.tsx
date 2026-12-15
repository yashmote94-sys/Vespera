import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CreditCard,
  KeyRound,
  LogOut,
  Plus,
  QrCode,
  ReceiptText,
  RefreshCw,
  Shield,
  Trash2,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import {
  apiRequest,
  formatINR,
  formatOrderStatus,
  formatRelativeTime,
  formatShortDate,
} from '../api';
import { BrandLogo } from '../components/BrandLogo';
import { ChangePasswordModal } from '../components/ChangePasswordModal';
import { DirectPaymentModal } from '../components/DirectPaymentModal';
import { PaymentReceivingEditor } from '../components/PaymentReceivingEditor';
import { QrCodeCard } from '../components/QrCodeCard';
import type {
  AuditLogEntry,
  AuthUser,
  MenuCategory,
  MenuItem,
  OwnerStats,
  OwnerTable,
  PaymentReceivingProfile,
  StaffMember,
  SubscriptionInvoice,
  SubscriptionPlan,
  TenantSubscription,
} from '../types';

interface OwnerDashboardProps {
  token: string;
  user: AuthUser;
  initialSubscription: TenantSubscription | null;
  onNavigate: (path: string) => void;
  onOpenCustomerMenu: (slug: string, qrToken: string) => void;
  onTokenRotated: (nextToken: string) => void;
  onLogout: () => void;
}

type OwnerSection = 'overview' | 'menu' | 'tables' | 'staff' | 'payouts' | 'billing' | 'security';

export function OwnerDashboard({
  token,
  user,
  initialSubscription,
  onNavigate,
  onOpenCustomerMenu,
  onTokenRotated,
  onLogout,
}: OwnerDashboardProps) {
  const [subscription, setSubscription] = useState<TenantSubscription | null>(initialSubscription);
  const [section, setSection] = useState<OwnerSection>(
    initialSubscription && !initialSubscription.is_entitled ? 'billing' : 'overview'
  );
  const [stats, setStats] = useState<OwnerStats | null>(null);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<OwnerTable[]>([]);
  const [tenantSlug, setTenantSlug] = useState<string>(user.tenant_slug || '');
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [invoices, setInvoices] = useState<SubscriptionInvoice[]>([]);
  const [usage, setUsage] = useState<{ tables_used: number; staff_used: number }>({
    tables_used: 0,
    staff_used: 0,
  });
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [venuePaymentProfile, setVenuePaymentProfile] = useState<PaymentReceivingProfile | null>(null);
  const [platformPaymentProfile, setPlatformPaymentProfile] =
    useState<PaymentReceivingProfile | null>(null);
  const [paymentMode, setPaymentMode] = useState<string>('test');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [showPasswordModal, setShowPasswordModal] = useState(false);

  // Monthly subscription checkout modal
  const [pendingSubCheckout, setPendingSubCheckout] = useState<{
    gateway_order_id: string;
    plan_code: string;
    plan_name: string;
    amount_inr: number;
  } | null>(null);

  // Forms
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newItem, setNewItem] = useState({
    category_id: '',
    name: '',
    description: '',
    price: '',
    is_veg: true,
  });
  const [newTable, setNewTable] = useState({ number: '', label: 'Main Floor', seats: '4' });
  const [newStaff, setNewStaff] = useState({
    name: '',
    email: '',
    password: '',
    role: 'waiter' as 'waiter' | 'cashier',
  });
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [subRes, statsRes, menuRes, tablesRes, staffRes, logsRes, payProfileRes] =
        await Promise.all([
          apiRequest<{
            subscription: TenantSubscription | null;
            usage: { tables_used: number; staff_used: number };
            plans: SubscriptionPlan[];
            invoices: SubscriptionInvoice[];
            platform_payment_profile: PaymentReceivingProfile;
            payment_mode: string;
          }>('/api/owner/subscription', { token }),
          apiRequest<OwnerStats>('/api/owner/stats', { token }),
          apiRequest<{ categories: MenuCategory[]; items: MenuItem[] }>('/api/owner/menu', { token }),
          apiRequest<{ tenant_slug: string; tables: OwnerTable[] }>('/api/owner/tables', { token }),
          apiRequest<StaffMember[]>('/api/owner/staff', { token }),
          apiRequest<AuditLogEntry[]>('/api/owner/audit-logs', { token }),
          apiRequest<PaymentReceivingProfile>('/api/owner/payment-settings', { token }),
        ]);
      setSubscription(subRes.subscription);
      setUsage(subRes.usage);
      setPlans(subRes.plans);
      setInvoices(subRes.invoices);
      setPlatformPaymentProfile(subRes.platform_payment_profile);
      setPaymentMode(subRes.payment_mode || 'test');
      setStats(statsRes);
      setCategories(menuRes.categories);
      setItems(menuRes.items);
      setTables(tablesRes.tables);
      setTenantSlug(tablesRes.tenant_slug);
      setStaff(staffRes);
      setAuditLogs(logsRes);
      setVenuePaymentProfile(payProfileRes);
      setNewItem((prev) => ({
        ...prev,
        category_id: prev.category_id || String(menuRes.categories[0]?.id || ''),
      }));
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load venue console',
      });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const isEntitled = Boolean(subscription?.is_entitled);

  const handleStartPlanCheckout = async (planCode: string) => {
    if (busy) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiRequest<{
        gateway_order_id: string;
        plan_code: string;
        plan_name: string;
        amount_inr: number;
      }>('/api/owner/subscription/initiate', {
        method: 'POST',
        token,
        body: { plan_code: planCode },
      });
      setPendingSubCheckout(res);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to start monthly checkout',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSubPayment = async () => {
    if (!pendingSubCheckout || busy) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ message: string; subscription: TenantSubscription }>(
        '/api/owner/subscription/confirm-test',
        {
          method: 'POST',
          token,
          body: { gateway_order_id: pendingSubCheckout.gateway_order_id },
        }
      );
      setPendingSubCheckout(null);
      setSubscription(res.subscription);
      setBanner({ type: 'success', text: res.message });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Subscription payment failed',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitSubReference = async (utrReference: string, method: string) => {
    if (!pendingSubCheckout || busy) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/owner/subscription/submit-reference', {
        method: 'POST',
        token,
        body: {
          gateway_order_id: pendingSubCheckout.gateway_order_id,
          utr_reference: utrReference,
          payment_method: method,
        },
      });
      setPendingSubCheckout(null);
      setBanner({ type: 'success', text: res.message });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not submit payment reference',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSavePaymentProfile = async (payload: {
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
      const updated = await apiRequest<PaymentReceivingProfile>('/api/owner/payment-settings', {
        method: 'PUT',
        token,
        body: payload,
      });
      setVenuePaymentProfile(updated);
      setBanner({
        type: 'success',
        text: 'Venue payment receiving options saved and live on all guest table folios.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save payment receiving options',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim() || busy) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiRequest('/api/owner/categories', {
        method: 'POST',
        token,
        body: { name: newCategoryName.trim() },
      });
      setNewCategoryName('');
      setBanner({ type: 'success', text: 'Menu category created.' });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to add category',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!newItem.name.trim() || !newItem.price || !newItem.category_id || busy) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiRequest('/api/owner/items', {
        method: 'POST',
        token,
        body: {
          category_id: Number(newItem.category_id),
          name: newItem.name.trim(),
          description: newItem.description.trim(),
          price: Number(newItem.price),
          is_veg: newItem.is_veg,
        },
      });
      setNewItem((prev) => ({ ...prev, name: '', description: '', price: '' }));
      setBanner({ type: 'success', text: 'Menu item added to guest QR menus.' });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to add menu item',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAvailability = async (item: MenuItem) => {
    try {
      await apiRequest(`/api/owner/items/${item.id}`, {
        method: 'PUT',
        token,
        body: { is_available: !item.is_available },
      });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update item',
      });
    }
  };

  const handleDeleteItem = async (itemId: number) => {
    try {
      await apiRequest(`/api/owner/items/${itemId}`, { method: 'DELETE', token });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete item',
      });
    }
  };

  const handleAddTable = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTable.number.trim() || busy) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiRequest('/api/owner/tables', {
        method: 'POST',
        token,
        body: {
          number: newTable.number.trim(),
          label: newTable.label.trim() || 'Main Floor',
          seats: Number(newTable.seats) || 4,
        },
      });
      setNewTable({ number: '', label: 'Main Floor', seats: '4' });
      setBanner({ type: 'success', text: 'Table added with scannable QR code.' });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to add table',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTable = async (tableId: number) => {
    setBanner(null);
    try {
      await apiRequest(`/api/owner/tables/${tableId}`, { method: 'DELETE', token });
      setBanner({ type: 'success', text: 'Table removed.' });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not delete table',
      });
    }
  };

  const handleAddStaff = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiRequest('/api/owner/staff', {
        method: 'POST',
        token,
        body: newStaff,
      });
      setNewStaff({ name: '', email: '', password: '', role: 'waiter' });
      setBanner({ type: 'success', text: 'Staff account provisioned.' });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to create staff account',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStaffStatus = async (staffId: number) => {
    try {
      await apiRequest(`/api/owner/staff/${staffId}/status`, { method: 'PUT', token });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update staff',
      });
    }
  };

  const navItems = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'menu', label: 'Menu Catalog', icon: UtensilsCrossed },
    { id: 'tables', label: 'Floor & QR Kits', icon: QrCode },
    { id: 'staff', label: 'Team & Roles', icon: Users },
    { id: 'payouts', label: 'Payout Accounts', icon: Wallet },
    { id: 'billing', label: 'Plan & Invoices', icon: CreditCard },
    { id: 'security', label: 'Access Audit', icon: Shield },
  ] as const;

  const avgCheck =
    stats && stats.total_orders > 0
      ? Math.round((stats.today_sales + stats.open_tab_value) / stats.total_orders)
      : 0;

  const maxItemRevenue =
    stats && stats.top_items.length > 0
      ? Math.max(...stats.top_items.map((i) => Number(i.revenue) || 0), 1)
      : 1;

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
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
              <p className="text-xs text-zinc-500">Venue Owner Console</p>
              <p className="text-sm font-semibold text-zinc-100 truncate">{user.tenant_name}</p>
              {subscription && (
                <p
                  className={`text-xs font-medium ${
                    subscription.is_entitled ? 'text-[#DEC086]' : 'text-red-400'
                  }`}
                >
                  {subscription.plan_name} ·{' '}
                  {subscription.is_entitled
                    ? `${subscription.days_remaining}d left`
                    : 'Expired'}
                </p>
              )}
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

            <div className="hidden lg:block pt-4 border-t border-white/[0.08] space-y-1">
              <p className="px-3 text-[11px] font-medium text-zinc-500 mb-2">Live Floor Consoles</p>
              <button
                type="button"
                disabled={!isEntitled}
                onClick={() => onNavigate('/staff/waiter')}
                className="w-full text-left px-3 py-2 text-xs text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] disabled:opacity-35 rounded-lg transition-colors cursor-pointer"
              >
                Kitchen &amp; Waiter Board
              </button>
              <button
                type="button"
                disabled={!isEntitled}
                onClick={() => onNavigate('/staff/cashier')}
                className="w-full text-left px-3 py-2 text-xs text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] disabled:opacity-35 rounded-lg transition-colors cursor-pointer"
              >
                Cashier Settlement
              </button>
            </div>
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
            <span>{user.tenant_name}</span>
            <span className="mx-2 text-zinc-600">/</span>
            <span className="font-semibold text-zinc-100 capitalize">
              {section === 'tables'
                ? 'Floor & QR Kits'
                : section === 'menu'
                  ? 'Menu Catalog'
                  : section === 'staff'
                    ? 'Team & Roles'
                    : section === 'payouts'
                      ? 'Payout Accounts'
                      : section === 'billing'
                        ? 'Plan & Invoices'
                        : section === 'security'
                          ? 'Access Audit'
                          : 'Executive Overview'}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={loadAll}
              title="Refresh live data"
              className="p-2 text-zinc-400 hover:text-zinc-100 bg-white/[0.05] hover:bg-white/[0.1] rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            {isEntitled && (
              <button
                type="button"
                onClick={() => onNavigate('/staff/cashier')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-300 bg-white/[0.05] hover:bg-white/[0.1] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <ReceiptText className="w-3.5 h-3.5" />
                Cashier Terminal
              </button>
            )}
            {tables[0] && isEntitled && (
              <button
                type="button"
                onClick={() => onOpenCustomerMenu(tenantSlug, tables[0].qr_token)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Live Guest Menu
              </button>
            )}
          </div>
        </header>

        <main className="p-6 max-w-6xl w-full space-y-6">
          {/* Subscription Expired Lockout Alert */}
          {!loading && subscription && !subscription.is_entitled && (
            <div className="p-5 bg-red-950/40 border border-red-500/35 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-red-200">
                    Monthly Venue Subscription Expired
                  </h2>
                  <p className="text-xs text-red-300/80 mt-0.5">
                    Guest QR menus and floor staff portals for {user.tenant_name} are paused until
                    you renew your monthly plan.
                  </p>
                </div>
              </div>
              {section !== 'billing' && (
                <button
                  type="button"
                  onClick={() => setSection('billing')}
                  className="px-4 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Renew Monthly Plan
                </button>
              )}
            </div>
          )}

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

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-28 bg-[#121216] border border-white/[0.08] rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : section === 'overview' && stats ? (
            <div className="space-y-6">
              {/* Payout Setup Guidance (shown only if venue hasn't added UPI/Bank/Link yet) */}
              {venuePaymentProfile && !venuePaymentProfile.has_digital_method && (
                <div className="p-4 bg-[#15151B] border border-[#C9A461]/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-[#DEC086]">
                      Complete Digital Payout Setup
                    </p>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Add your venue UPI ID, bank account, or payment link so guests can settle bills
                      directly into your account.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('payouts')}
                    className="px-4 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Configure Payout Accounts
                  </button>
                </div>
              )}

              {/* Executive KPI Strip */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Settled Revenue Today</p>
                  <p className="font-mono text-2xl font-bold text-emerald-400 mt-1.5 tabular-nums">
                    {formatINR(stats.today_sales)}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-1 tabular-nums">
                    Direct venue settlement
                  </p>
                </div>
                <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Active Open Folios</p>
                  <p className="font-mono text-2xl font-bold text-[#DEC086] mt-1.5 tabular-nums">
                    {formatINR(stats.open_tab_value)}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-1 tabular-nums">
                    {stats.active_tables} of {stats.total_tables} tables occupied
                  </p>
                </div>
                <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Average Order Value</p>
                  <p className="font-mono text-2xl font-bold text-zinc-100 mt-1.5 tabular-nums">
                    {formatINR(avgCheck)}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-1 tabular-nums">
                    Across {stats.total_orders} orders today
                  </p>
                </div>
                <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Live Kitchen Dispatch</p>
                  <p className="font-mono text-2xl font-bold text-zinc-100 mt-1.5 tabular-nums">
                    {stats.pending_orders}
                    <span className="text-xs font-sans font-normal text-zinc-400 ml-1.5">
                      active tickets
                    </span>
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-1">
                    {stats.pending_orders > 0 ? 'In progress on floor' : 'Kitchen queue clear'}
                  </p>
                </div>
              </section>

              {/* Live Dining Floor Occupancy Matrix */}
              <section className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">Live Floor Occupancy</h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Real-time dining table status and active folio balances across all zones
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('tables')}
                    className="text-xs font-medium text-[#DEC086] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Manage Floor &amp; QR
                  </button>
                </div>

                {tables.length === 0 ? (
                  <p className="p-6 text-xs text-zinc-500">
                    No dining tables configured yet. Add tables under Floor &amp; QR Kits.
                  </p>
                ) : (
                  <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {tables.map((tbl) => {
                      const isAwaiting = tbl.active_status === 'awaiting_settlement';
                      const isOccupied = Boolean(tbl.active_status);
                      return (
                        <div
                          key={tbl.id}
                          className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                            isAwaiting
                              ? 'bg-[#181511] border-amber-500/35'
                              : isOccupied
                                ? 'bg-[#16161C] border-[#C9A461]/40'
                                : 'bg-[#09090B] border-white/[0.07]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-zinc-100 tabular-nums">
                                Table {tbl.number}
                              </p>
                              <p className="text-[11px] text-zinc-500">
                                {tbl.label} · {tbl.seats} seats
                              </p>
                            </div>
                            <span
                              className={`text-[11px] font-semibold whitespace-nowrap ${
                                isAwaiting
                                  ? 'text-amber-400'
                                  : isOccupied
                                    ? 'text-[#DEC086]'
                                    : 'text-emerald-400'
                              }`}
                            >
                              {isAwaiting ? 'Awaiting bill' : isOccupied ? 'Dining' : 'Available'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                            <span className="font-mono text-xs font-semibold text-zinc-200 tabular-nums">
                              {tbl.active_total && tbl.active_total > 0
                                ? formatINR(tbl.active_total)
                                : '—'}
                            </span>
                            {isEntitled && (
                              <button
                                type="button"
                                onClick={() => onOpenCustomerMenu(tenantSlug, tbl.qr_token)}
                                className="text-[11px] font-medium text-zinc-400 hover:text-[#DEC086] transition-colors cursor-pointer"
                              >
                                Open Menu →
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/[0.08]">
                    <h2 className="text-sm font-semibold text-zinc-100">
                      Top Performing Dishes &amp; Pours
                    </h2>
                  </div>
                  {stats.top_items.length === 0 ? (
                    <p className="p-6 text-xs text-zinc-500">No sales recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-white/[0.06]">
                      {stats.top_items.map((item) => {
                        const pct = Math.max(
                          6,
                          Math.round((Number(item.revenue) / maxItemRevenue) * 100)
                        );
                        return (
                          <div key={item.name} className="px-5 py-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-4 text-sm">
                              <span className="font-medium text-zinc-200 truncate">{item.name}</span>
                              <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
                                <span className="text-xs text-zinc-500">{item.qty_sold} sold</span>
                                <span className="font-semibold text-[#DEC086]">
                                  {formatINR(item.revenue)}
                                </span>
                              </div>
                            </div>
                            <div className="h-1 bg-white/[0.06] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#C9A461] rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-zinc-100">Recent Kitchen Tickets</h2>
                    <button
                      type="button"
                      disabled={!isEntitled}
                      onClick={() => onNavigate('/staff/waiter')}
                      className="text-xs font-medium text-[#DEC086] hover:underline disabled:opacity-40 cursor-pointer"
                    >
                      Open Kitchen Dispatch
                    </button>
                  </div>
                  {stats.recent_orders.length === 0 ? (
                    <p className="p-6 text-xs text-zinc-500">No orders yet.</p>
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/[0.06] text-xs text-zinc-500">
                          <th className="py-2.5 px-5 font-medium">Table &amp; Ticket</th>
                          <th className="py-2.5 px-5 font-medium">Status</th>
                          <th className="py-2.5 px-5 font-medium text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06] text-sm">
                        {stats.recent_orders.map((ord) => {
                          const st = formatOrderStatus(ord.status);
                          return (
                            <tr key={ord.id} className="hover:bg-white/[0.02]">
                              <td className="py-3 px-5">
                                <span className="font-medium text-zinc-200 tabular-nums">
                                  Table {ord.table_number}
                                </span>
                                <span className="text-xs text-zinc-500 ml-2 tabular-nums">
                                  #{ord.id} · {formatRelativeTime(ord.created_at)}
                                </span>
                              </td>
                              <td className={`py-3 px-5 text-xs font-semibold ${st.colorClass}`}>
                                {st.label}
                              </td>
                              <td className="py-3 px-5 text-right font-mono font-semibold text-zinc-100 tabular-nums">
                                {formatINR(ord.total)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </section>
              </div>
            </div>
          ) : section === 'menu' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleAddCategory}
                  className="lg:col-span-4 bg-[#121216] border border-white/[0.08] rounded-xl p-5 space-y-4 self-start"
                >
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">Add Category</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Organize Signature Drinks, Mains, or Small Plates.
                    </p>
                  </div>
                  <input
                    type="text"
                    required
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Category name"
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                  <button
                    type="submit"
                    disabled={busy || !isEntitled}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-semibold text-zinc-100 bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Create Category
                  </button>
                </form>

                <form
                  onSubmit={handleAddItem}
                  className="lg:col-span-8 bg-[#121216] border border-white/[0.08] rounded-xl p-5 space-y-4"
                >
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">Add Menu Selection</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Published instantaneously across all guest table QR menus.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      required
                      value={newItem.name}
                      onChange={(e) => setNewItem((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Dish or cocktail name"
                      className="px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                    />
                    <select
                      required
                      value={newItem.category_id}
                      onChange={(e) => setNewItem((p) => ({ ...p, category_id: e.target.value }))}
                      className="px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      required
                      min="0"
                      step="1"
                      value={newItem.price}
                      onChange={(e) => setNewItem((p) => ({ ...p, price: e.target.value }))}
                      placeholder="Price (₹)"
                      className="px-3.5 py-2 text-sm font-mono bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                    <input
                      type="text"
                      value={newItem.description}
                      onChange={(e) => setNewItem((p) => ({ ...p, description: e.target.value }))}
                      placeholder="Tasting notes or ingredients"
                      className="sm:col-span-7 px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                    />
                    <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newItem.is_veg}
                        onChange={(e) => setNewItem((p) => ({ ...p, is_veg: e.target.checked }))}
                        className="rounded border-white/20 bg-[#09090B] accent-[#C9A461]"
                      />
                      Vegetarian
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !isEntitled || categories.length === 0}
                      className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Selection
                    </button>
                  </div>
                </form>
              </div>

              <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-white/[0.08] bg-[#16161C] text-xs font-medium text-zinc-400">
                        <th className="py-3 px-5">Selection</th>
                        <th className="py-3 px-5">Category</th>
                        <th className="py-3 px-5 text-right">Price</th>
                        <th className="py-3 px-5">Availability</th>
                        <th className="py-3 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06] text-sm">
                      {items.map((item) => {
                        const catName =
                          categories.find((c) => c.id === item.category_id)?.name || '—';
                        return (
                          <tr key={item.id} className="hover:bg-white/[0.02]">
                            <td className="py-3.5 px-5">
                              <p className="font-medium text-zinc-100">
                                {item.name}{' '}
                                <span className="text-xs font-normal text-zinc-500">
                                  · {item.is_veg ? 'Veg' : 'Non-veg'}
                                </span>
                              </p>
                              {item.description && (
                                <p className="text-xs text-zinc-500 line-clamp-1">
                                  {item.description}
                                </p>
                              )}
                            </td>
                            <td className="py-3.5 px-5 text-zinc-400">{catName}</td>
                            <td className="py-3.5 px-5 text-right font-mono font-semibold text-[#DEC086] tabular-nums">
                              {formatINR(item.price)}
                            </td>
                            <td className="py-3.5 px-5">
                              <span
                                className={`text-xs font-semibold ${
                                  item.is_available ? 'text-emerald-400' : 'text-red-400'
                                }`}
                              >
                                {item.is_available ? 'In stock' : 'Sold out'}
                              </span>
                            </td>
                            <td className="py-3.5 px-5 text-right">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={!isEntitled}
                                  onClick={() => handleToggleAvailability(item)}
                                  className="px-2.5 py-1 text-xs font-medium text-zinc-300 bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  {item.is_available ? 'Mark Sold Out' : 'Mark Available'}
                                </button>
                                <button
                                  type="button"
                                  disabled={!isEntitled}
                                  onClick={() => handleDeleteItem(item.id)}
                                  title="Delete selection"
                                  className="p-1.5 text-zinc-500 hover:text-red-400 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : section === 'tables' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                <span>
                  Plan Capacity:{' '}
                  <strong className="font-mono text-zinc-100 tabular-nums">
                    {usage.tables_used} /{' '}
                    {subscription && subscription.max_tables >= 999
                      ? 'Unlimited'
                      : subscription?.max_tables || 10}{' '}
                    tables
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setSection('billing')}
                  className="text-[#DEC086] hover:underline cursor-pointer"
                >
                  Manage Plan Limits
                </button>
              </div>

              <form
                onSubmit={handleAddTable}
                className="bg-[#121216] border border-white/[0.08] rounded-xl p-5 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
              >
                <div className="flex-1">
                  <label className="block text-xs text-zinc-400 mb-1">Table Number</label>
                  <input
                    type="text"
                    required
                    value={newTable.number}
                    onChange={(e) => setNewTable((p) => ({ ...p, number: e.target.value }))}
                    placeholder="e.g. 15"
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-xs text-zinc-400 mb-1">Dining Zone</label>
                  <input
                    type="text"
                    value={newTable.label}
                    onChange={(e) => setNewTable((p) => ({ ...p, label: e.target.value }))}
                    placeholder="e.g. Velvet Lounge"
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                <div className="w-full sm:w-28">
                  <label className="block text-xs text-zinc-400 mb-1">Seats</label>
                  <input
                    type="number"
                    min="1"
                    max="24"
                    value={newTable.seats}
                    onChange={(e) => setNewTable((p) => ({ ...p, seats: e.target.value }))}
                    className="w-full px-3.5 py-2 text-sm font-mono bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !isEntitled}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Table &amp; QR
                </button>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {tables.map((t) => (
                  <QrCodeCard
                    key={t.id}
                    table={t}
                    tenantSlug={tenantSlug}
                    onOpenMenu={onOpenCustomerMenu}
                    onDelete={handleDeleteTable}
                  />
                ))}
              </div>
            </div>
          ) : section === 'staff' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                <span>
                  Staff Venue Code for Floor Login:{' '}
                  <strong className="font-mono text-[#DEC086]">{tenantSlug}</strong> · Plan
                  Capacity:{' '}
                  <strong className="font-mono text-zinc-100 tabular-nums">
                    {usage.staff_used} /{' '}
                    {subscription && subscription.max_staff >= 999
                      ? 'Unlimited'
                      : subscription?.max_staff || 5}
                  </strong>
                </span>
              </div>

              <form
                onSubmit={handleAddStaff}
                className="bg-[#121216] border border-white/[0.08] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
              >
                <div className="sm:col-span-3">
                  <label className="block text-xs text-zinc-400 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={newStaff.name}
                    onChange={(e) => setNewStaff((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Staff name"
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs text-zinc-400 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={newStaff.email}
                    onChange={(e) => setNewStaff((p) => ({ ...p, email: e.target.value }))}
                    placeholder="staff@venue.com"
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-zinc-400 mb-1">Password (8+)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newStaff.password}
                    onChange={(e) => setNewStaff((p) => ({ ...p, password: e.target.value }))}
                    placeholder="Min 8 chars"
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-zinc-400 mb-1">Segregated Role</label>
                  <select
                    value={newStaff.role}
                    onChange={(e) =>
                      setNewStaff((p) => ({ ...p, role: e.target.value as 'waiter' | 'cashier' }))
                    }
                    className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  >
                    <option value="waiter">Waiter (Kitchen only)</option>
                    <option value="cashier">Cashier (Billing only)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={busy || !isEntitled}
                  className="sm:col-span-2 py-2 px-4 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Add Staff
                </button>
              </form>

              <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-[#16161C] text-xs font-medium text-zinc-400">
                      <th className="py-3 px-5">Team Member</th>
                      <th className="py-3 px-5">Email</th>
                      <th className="py-3 px-5">Role</th>
                      <th className="py-3 px-5">Status</th>
                      <th className="py-3 px-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-sm">
                    {staff.map((member) => (
                      <tr key={member.id} className="hover:bg-white/[0.02]">
                        <td className="py-3.5 px-5 font-medium text-zinc-100">{member.name}</td>
                        <td className="py-3.5 px-5 font-mono text-xs text-zinc-400">
                          {member.email}
                        </td>
                        <td className="py-3.5 px-5 text-zinc-300 capitalize">
                          {member.role.replace('_', ' ')}
                        </td>
                        <td className="py-3.5 px-5">
                          <span
                            className={`text-xs font-semibold ${
                              member.is_active ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {member.is_active ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          {member.id !== user.id ? (
                            <button
                              type="button"
                              disabled={!isEntitled}
                              onClick={() => handleToggleStaffStatus(member.id)}
                              className="px-3 py-1 text-xs font-medium text-zinc-300 bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                            >
                              {member.is_active ? 'Revoke Access' : 'Reactivate'}
                            </button>
                          ) : (
                            <span className="text-xs text-zinc-500">Owner</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : section === 'payouts' && venuePaymentProfile ? (
            <PaymentReceivingEditor
              profile={venuePaymentProfile}
              title="Guest Payment Receiving Options"
              subtitle="Add your own UPI ID, bank account, or hosted payment link so guests pay dining bills directly to your venue account."
              allowCashToggle
              saving={busy}
              onSave={handleSavePaymentProfile}
            />
          ) : section === 'billing' ? (
            <div className="space-y-8">
              {/* Current Monthly Plan Summary */}
              {subscription && (
                <section className="bg-[#121216] border border-white/[0.08] rounded-xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-5 space-y-1.5">
                    <p className="text-xs text-[#DEC086] font-medium">Current Monthly License</p>
                    <h2 className="font-editorial text-3xl font-semibold text-white">
                      {subscription.plan_name} Plan
                    </h2>
                    <p className="text-xs text-zinc-400 tabular-nums">
                      <span className="font-mono text-zinc-200">
                        {formatINR(subscription.monthly_price_inr)}/month
                      </span>
                      {' · '}
                      <span
                        className={
                          subscription.is_entitled
                            ? 'text-emerald-400 font-semibold'
                            : 'text-red-400 font-semibold'
                        }
                      >
                        {subscription.is_entitled
                          ? `Active (${subscription.days_remaining} days remaining)`
                          : 'Expired — Renewal required'}
                      </span>
                    </p>
                    <p className="text-xs text-zinc-500">
                      Cycle ends {formatShortDate(subscription.current_period_end)}
                    </p>
                  </div>

                  <div className="lg:col-span-4 space-y-3">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-zinc-400">Dining Tables</span>
                        <span className="font-mono text-zinc-200 tabular-nums">
                          {usage.tables_used} /{' '}
                          {subscription.max_tables >= 999 ? '∞' : subscription.max_tables}
                        </span>
                      </div>
                      <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#C9A461] rounded-full"
                          style={{
                            width: `${Math.min(
                              100,
                              subscription.max_tables >= 999
                                ? 15
                                : (usage.tables_used / subscription.max_tables) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-zinc-400">Staff Accounts</span>
                        <span className="font-mono text-zinc-200 tabular-nums">
                          {usage.staff_used} /{' '}
                          {subscription.max_staff >= 999 ? '∞' : subscription.max_staff}
                        </span>
                      </div>
                      <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#C9A461] rounded-full"
                          style={{
                            width: `${Math.min(
                              100,
                              subscription.max_staff >= 999
                                ? 15
                                : (usage.staff_used / subscription.max_staff) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-3 flex lg:justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStartPlanCheckout(subscription.plan_code)}
                      className="w-full lg:w-auto px-5 py-2.5 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {subscription.is_entitled ? 'Renew 30 Days Now' : 'Pay & Reactivate Venue'}
                    </button>
                  </div>
                </section>
              )}

              {/* Plan Tier Selector */}
              <section className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">Monthly Subscription Tiers</h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Switch or renew your monthly plan at any time. Activating a plan extends service
                    for 30 days immediately.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {plans.map((plan) => {
                    const isCurrent = subscription?.plan_code === plan.code;
                    return (
                      <article
                        key={plan.id}
                        className={`rounded-xl p-6 flex flex-col justify-between gap-6 border ${
                          isCurrent
                            ? 'bg-[#16161C] border-[#C9A461]/60'
                            : 'bg-[#121216] border-white/[0.08]'
                        }`}
                      >
                        <div className="space-y-4">
                          <div>
                            <p className="text-xs text-[#DEC086]">{plan.tagline}</p>
                            <h4 className="font-editorial text-3xl font-semibold text-white mt-0.5">
                              {plan.name}
                            </h4>
                          </div>

                          <div className="pb-4 border-b border-white/[0.08]">
                            <span className="font-mono text-2xl font-bold text-zinc-100 tabular-nums">
                              {formatINR(plan.monthly_price_inr)}
                            </span>
                            <span className="text-xs text-zinc-400 ml-1">/ month</span>
                          </div>

                          <ul className="space-y-2">
                            {plan.features.map((feat) => (
                              <li key={feat} className="flex items-start gap-2 text-xs text-zinc-300">
                                <Check className="w-3.5 h-3.5 text-[#C9A461] shrink-0 mt-0.5" />
                                <span>{feat}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleStartPlanCheckout(plan.code)}
                          className={`w-full py-2.5 px-4 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                            isCurrent
                              ? 'text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086]'
                              : 'text-zinc-100 bg-white/[0.07] hover:bg-white/[0.12] border border-white/10'
                          }`}
                        >
                          {isCurrent
                            ? subscription?.is_entitled
                              ? `Renew ${plan.name} (₹${plan.monthly_price_inr})`
                              : `Reactivate ${plan.name}`
                            : `Switch to ${plan.name}`}
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Monthly Invoices History */}
              <section className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-white/[0.08]">
                  <h3 className="text-sm font-semibold text-zinc-100">Monthly Billing Invoices</h3>
                </div>
                {invoices.length === 0 ? (
                  <p className="p-6 text-xs text-zinc-500">No subscription invoices yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/[0.06] bg-[#16161C] text-xs text-zinc-400">
                          <th className="py-3 px-5 font-medium">Invoice</th>
                          <th className="py-3 px-5 font-medium">Plan</th>
                          <th className="py-3 px-5 font-medium">Billing Cycle</th>
                          <th className="py-3 px-5 font-medium">Status</th>
                          <th className="py-3 px-5 font-medium text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06] text-xs">
                        {invoices.map((inv) => (
                          <tr key={inv.id} className="hover:bg-white/[0.02]">
                            <td className="py-3.5 px-5 font-mono text-zinc-300 tabular-nums">
                              INV-{String(inv.id).padStart(4, '0')}
                              {inv.gateway_payment_id && (
                                <span className="block text-[11px] text-zinc-500">
                                  {inv.gateway_payment_id}
                                </span>
                              )}
                              {!inv.gateway_payment_id && inv.payer_reference && (
                                <span className="block text-[11px] text-[#DEC086]">
                                  UTR: {inv.payer_reference}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-5 font-medium text-zinc-100">
                              {inv.plan_name} Monthly
                            </td>
                            <td className="py-3.5 px-5 text-zinc-400">
                              {formatShortDate(inv.billing_period_start)} –{' '}
                              {formatShortDate(inv.billing_period_end)}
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
                                  ? 'Awaiting verification'
                                  : inv.status}
                              </span>
                            </td>
                            <td className="py-3.5 px-5 text-right font-mono font-semibold text-zinc-100 tabular-nums">
                              {formatINR(inv.amount_inr)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : (
            /* Venue Security Audit Log */
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">Venue Security &amp; Access Log</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Tracks staff sign-ins, failed portal attempts, password changes, bill settlements,
                    and subscription payments.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPasswordModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Rotate Owner Password
                </button>
              </div>

              <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
                {auditLogs.length === 0 ? (
                  <p className="p-8 text-xs text-zinc-500">No security events recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-white/[0.08] bg-[#16161C] text-xs text-zinc-400">
                          <th className="py-3 px-5 font-medium">Event</th>
                          <th className="py-3 px-5 font-medium">Actor</th>
                          <th className="py-3 px-5 font-medium">Detail</th>
                          <th className="py-3 px-5 font-medium text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06] text-xs">
                        {auditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-white/[0.02]">
                            <td className="py-3 px-5 font-mono text-[#DEC086]">{log.action}</td>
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
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Monthly Subscription Payment Modal (Uses Super Admin's Configured Receiving Options) */}
      {pendingSubCheckout && platformPaymentProfile && (
        <DirectPaymentModal
          eyebrow={`Monthly SaaS License · ${user.tenant_name}`}
          heading={`${pendingSubCheckout.plan_name} Plan`}
          amount={pendingSubCheckout.amount_inr}
          transactionNote={`Vespera ${pendingSubCheckout.plan_name} - ${user.tenant_slug || user.tenant_name}`}
          profile={platformPaymentProfile}
          paymentMode={paymentMode}
          busy={busy}
          onClose={() => setPendingSubCheckout(null)}
          onSubmitReference={handleSubmitSubReference}
          onSimulateTestConfirm={paymentMode !== 'live' ? handleConfirmSubPayment : undefined}
        />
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
