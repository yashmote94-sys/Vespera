import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, LogOut, RefreshCw } from 'lucide-react';
import { apiRequest, formatINR, formatOrderStatus, formatRelativeTime } from '../api';
import { BrandLogo } from '../components/BrandLogo';
import { ChangePasswordModal } from '../components/ChangePasswordModal';
import type { AuthUser, OrderStatus, StaffOrder } from '../types';

interface WaiterDashboardProps {
  token: string;
  user: AuthUser;
  onNavigate: (path: string) => void;
  onTokenRotated: (nextToken: string) => void;
  onLogout: () => void;
}

type FilterTab = 'active' | 'pending' | 'preparing' | 'ready' | 'history';

export function WaiterDashboard({
  token,
  user,
  onNavigate,
  onTokenRotated,
  onLogout,
}: WaiterDashboardProps) {
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [filter, setFilter] = useState<FilterTab>('active');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [showPasswordModal, setShowPasswordModal] = useState(false);

  const fetchOrders = useCallback(async () => {
    try {
      const qs = filter === 'history' ? '?history=true' : '';
      const res = await apiRequest<StaffOrder[]>(`/api/staff/orders${qs}`, { token });
      setOrders(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch orders');
    } finally {
      setLoading(false);
    }
  }, [token, filter]);

  useEffect(() => {
    fetchOrders();
    const timer = window.setInterval(fetchOrders, 5000);
    return () => window.clearInterval(timer);
  }, [fetchOrders]);

  const handleStatusChange = async (orderId: number, status: OrderStatus) => {
    setUpdatingId(orderId);
    try {
      await apiRequest(`/api/staff/orders/${orderId}/status`, {
        method: 'PUT',
        token,
        body: { status },
      });
      await fetchOrders();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update order status');
    } finally {
      setUpdatingId(null);
    }
  };

  const visibleOrders = useMemo(() => {
    if (filter === 'active') {
      return orders.filter((o) => ['pending', 'accepted', 'preparing', 'ready'].includes(o.status));
    }
    if (filter === 'history') return orders;
    if (filter === 'preparing') {
      return orders.filter((o) => o.status === 'accepted' || o.status === 'preparing');
    }
    return orders.filter((o) => o.status === filter);
  }, [orders, filter]);

  const counts = useMemo(() => {
    const pending = orders.filter((o) => o.status === 'pending').length;
    const preparing = orders.filter(
      (o) => o.status === 'accepted' || o.status === 'preparing'
    ).length;
    const ready = orders.filter((o) => o.status === 'ready').length;
    return { pending, preparing, ready, active: pending + preparing + ready };
  }, [orders]);

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      <header className="bg-[#0C0C0F] border-b border-white/[0.08] sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <BrandLogo size="sm" />

          {/* Strictly segregated nav: Waiters only see Kitchen Dispatch */}
          <nav className="flex items-center gap-6 text-xs font-medium text-zinc-400">
            {user.role === 'bar_owner' && (
              <button
                type="button"
                onClick={() => onNavigate('/owner/dashboard')}
                className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Executive Console
              </button>
            )}
            <span className="text-[#DEC086] font-semibold whitespace-nowrap shrink-0">
              Kitchen Dispatch
            </span>
            {user.role === 'bar_owner' && (
              <button
                type="button"
                onClick={() => onNavigate('/staff/cashier')}
                className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cashier Terminal
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowPasswordModal(true)}
              title="Update Password"
              className="p-2 text-zinc-400 hover:text-zinc-100 bg-white/[0.05] hover:bg-white/[0.1] rounded-lg transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-200 bg-white/[0.06] hover:bg-white/[0.12] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#DEC086]">
              {user.tenant_name} · Floor Service · {user.name}
            </p>
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-white mt-1">
              Active Order Queue
            </h1>
          </div>

          <button
            type="button"
            onClick={fetchOrders}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-300 bg-[#121216] border border-white/10 hover:border-white/20 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Queue
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#121216] border border-white/[0.08] rounded-lg w-fit overflow-x-auto max-w-full">
          {(
            [
              { id: 'active', label: `Active (${counts.active})` },
              { id: 'pending', label: `Received (${counts.pending})` },
              { id: 'preparing', label: `Preparing (${counts.preparing})` },
              { id: 'ready', label: `Ready (${counts.ready})` },
              { id: 'history', label: 'Last 24h' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                filter === tab.id
                  ? 'bg-[#C9A461] text-[#09090B] font-semibold'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-4 text-sm text-red-300 bg-red-950/50 border border-red-500/30 rounded-xl">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-52 bg-[#121216] border border-white/[0.08] rounded-xl animate-pulse"
              />
            ))}
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-14 text-center space-y-2">
            <p className="font-editorial text-2xl text-zinc-100">Queue is clear</p>
            <p className="text-xs text-zinc-400">
              Incoming guest orders from QR tables sync here automatically every 5 seconds.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {visibleOrders.map((order) => {
              const st = formatOrderStatus(order.status);
              const isBusy = updatingId === order.id;

              return (
                <article
                  key={order.id}
                  className="bg-[#121216] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between gap-5"
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/[0.06]">
                      <div>
                        <h2 className="text-base font-bold text-zinc-100 tabular-nums">
                          Table {order.table_number}
                        </h2>
                        <p className="text-xs text-zinc-400 tabular-nums mt-0.5">
                          Order #{order.id} · {order.table_label} ·{' '}
                          {formatRelativeTime(order.created_at)}
                        </p>
                      </div>
                      <span className={`text-xs font-semibold whitespace-nowrap ${st.colorClass}`}>
                        {st.label}
                      </span>
                    </div>

                    <ul className="space-y-2">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between text-sm text-zinc-200"
                        >
                          <span>
                            <span className="font-mono font-semibold text-[#DEC086] mr-2 tabular-nums">
                              {item.qty}×
                            </span>
                            {item.name}
                          </span>
                          <span className="font-mono text-xs text-zinc-500 tabular-nums">
                            {formatINR(item.unit_price * item.qty)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {order.notes && (
                      <div className="text-xs text-[#F5E6C8] bg-[#C9A461]/10 border border-[#C9A461]/30 rounded-lg px-3 py-2">
                        Guest note: {order.notes}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-white/[0.06] space-y-3">
                    <div className="flex items-center justify-between text-xs text-zinc-500">
                      <span>Ticket value</span>
                      <span className="font-mono font-semibold text-zinc-200 tabular-nums">
                        {formatINR(order.total)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {order.status === 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(order.id, 'preparing')}
                          className="flex-1 py-2 px-3 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Accept &amp; Fire
                        </button>
                      )}
                      {(order.status === 'accepted' || order.status === 'preparing') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(order.id, 'ready')}
                          className="flex-1 py-2 px-3 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Mark Ready
                        </button>
                      )}
                      {order.status === 'ready' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(order.id, 'served')}
                          className="flex-1 py-2 px-3 text-xs font-semibold text-[#09090B] bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Mark Served
                        </button>
                      )}
                      {['pending', 'accepted', 'preparing'].includes(order.status) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStatusChange(order.id, 'cancelled')}
                          className="py-2 px-3 text-xs font-medium text-red-300 bg-red-950/60 hover:bg-red-900/60 border border-red-500/20 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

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
