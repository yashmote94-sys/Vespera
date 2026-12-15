import { useCallback, useEffect, useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, KeyRound, LogOut, RefreshCw } from 'lucide-react';
import { apiRequest, formatINR, formatOrderStatus, formatRelativeTime } from '../api';
import { BrandLogo } from '../components/BrandLogo';
import { ChangePasswordModal } from '../components/ChangePasswordModal';
import type { AuthUser, CashierSession } from '../types';

interface CashierDashboardProps {
  token: string;
  user: AuthUser;
  onNavigate: (path: string) => void;
  onTokenRotated: (nextToken: string) => void;
  onLogout: () => void;
}

export function CashierDashboard({
  token,
  user,
  onNavigate,
  onTokenRotated,
  onLogout,
}: CashierDashboardProps) {
  const [activeSessions, setActiveSessions] = useState<CashierSession[]>([]);
  const [settledToday, setSettledToday] = useState<CashierSession[]>([]);
  const [tab, setTab] = useState<'open' | 'settled'>('open');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmSession, setConfirmSession] = useState<CashierSession | null>(null);
  const [settleMethod, setSettleMethod] = useState<'cash' | 'online'>('cash');
  const [busy, setBusy] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await apiRequest<{
        active_sessions: CashierSession[];
        settled_today: CashierSession[];
      }>('/api/cashier/sessions', { token });
      setActiveSessions(res.active_sessions);
      setSettledToday(res.settled_today);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load table tabs');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchSessions();
    const timer = window.setInterval(fetchSessions, 5000);
    return () => window.clearInterval(timer);
  }, [fetchSessions]);

  const handleConfirmSettle = async () => {
    if (!confirmSession || busy) return;
    setBusy(true);
    try {
      await apiRequest(`/api/staff/sessions/${confirmSession.id}/cash-settle`, {
        method: 'POST',
        token,
        body: { method: settleMethod },
      });
      setConfirmSession(null);
      await fetchSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not settle bill');
    } finally {
      setBusy(false);
    }
  };

  const openTotal = activeSessions.reduce((sum, s) => sum + Number(s.total_amount), 0);
  const settledTotal = settledToday.reduce((sum, s) => sum + Number(s.total_amount), 0);

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      <header className="bg-[#0C0C0F] border-b border-white/[0.08] sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <BrandLogo size="sm" />

          {/* Strictly segregated nav: Cashiers only access Settlement */}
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
            {user.role === 'bar_owner' && (
              <button
                type="button"
                onClick={() => onNavigate('/staff/waiter')}
                className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Kitchen Dispatch
              </button>
            )}
            <span className="text-[#DEC086] font-semibold whitespace-nowrap shrink-0">
              Cashier Settlement
            </span>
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
              {user.tenant_name} · Billing &amp; Settlement · {user.name}
            </p>
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-white mt-1">
              Cashier Terminal
            </h1>
          </div>

          <button
            type="button"
            onClick={fetchSessions}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-300 bg-[#121216] border border-white/10 hover:border-white/20 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Folios
          </button>
        </div>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
            <p className="text-xs text-zinc-400">Open Table Folios</p>
            <p className="font-mono text-2xl font-bold text-zinc-100 mt-1.5 tabular-nums">
              {activeSessions.length}
            </p>
          </div>
          <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
            <p className="text-xs text-zinc-400">Unsettled Balance</p>
            <p className="font-mono text-2xl font-bold text-[#DEC086] mt-1.5 tabular-nums">
              {formatINR(openTotal)}
            </p>
          </div>
          <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5">
            <p className="text-xs text-zinc-400">Settled Today ({settledToday.length} bills)</p>
            <p className="font-mono text-2xl font-bold text-emerald-400 mt-1.5 tabular-nums">
              {formatINR(settledTotal)}
            </p>
          </div>
        </section>

        <div className="flex items-center gap-1 p-1 bg-[#121216] border border-white/[0.08] rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setTab('open')}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
              tab === 'open'
                ? 'bg-[#C9A461] text-[#09090B] font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Open Folios ({activeSessions.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('settled')}
            className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
              tab === 'settled'
                ? 'bg-[#C9A461] text-[#09090B] font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Settled Today ({settledToday.length})
          </button>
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
                className="h-60 bg-[#121216] border border-white/[0.08] rounded-xl animate-pulse"
              />
            ))}
          </div>
        ) : tab === 'open' ? (
          activeSessions.length === 0 ? (
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-14 text-center space-y-2">
              <p className="font-editorial text-2xl text-zinc-100">All tables are settled</p>
              <p className="text-xs text-zinc-400">
                Active table folios appear here automatically once guests order.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {activeSessions.map((session) => {
                const isAwaiting = session.status === 'awaiting_settlement';
                return (
                  <article
                    key={session.id}
                    className="bg-[#121216] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between gap-5"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/[0.06]">
                        <div>
                          <h2 className="text-base font-bold text-zinc-100 tabular-nums">
                            Table {session.table_number}
                          </h2>
                          <p className="text-xs text-zinc-400 mt-0.5">
                            {session.table_label} · Opened {formatRelativeTime(session.opened_at)}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold whitespace-nowrap ${
                            isAwaiting ? 'text-amber-400' : 'text-[#DEC086]'
                          }`}
                        >
                          {isAwaiting
                            ? session.pending_reference
                              ? 'UTR submitted'
                              : session.payment_request_method === 'cash'
                                ? 'Cash requested'
                                : 'Awaiting settlement'
                            : 'Open folio'}
                        </span>
                      </div>

                      {session.pending_reference && (
                        <div className="px-3 py-2 bg-[#C9A461]/10 border border-[#C9A461]/30 rounded-lg text-xs">
                          <span className="text-zinc-400">Guest UPI / Ref: </span>
                          <span className="font-mono font-semibold text-[#DEC086] break-all">
                            {session.pending_reference}
                          </span>
                        </div>
                      )}

                      <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                        {session.orders.map((ord) => {
                          const st = formatOrderStatus(ord.status);
                          return (
                            <div key={ord.id} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] text-zinc-500">
                                <span className="font-mono">Order #{ord.id}</span>
                                <span className={st.colorClass}>{st.label}</span>
                              </div>
                              {ord.items.map((item) => (
                                <div
                                  key={item.id}
                                  className={`flex items-center justify-between text-xs ${
                                    ord.status === 'cancelled'
                                      ? 'line-through text-zinc-500'
                                      : 'text-zinc-300'
                                  }`}
                                >
                                  <span>
                                    {item.quantity}× {item.name}
                                  </span>
                                  <span className="font-mono tabular-nums text-zinc-200">
                                    {formatINR(item.unit_price * item.quantity)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-4 border-t border-white/[0.06] space-y-3">
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs text-zinc-400">Total Due</span>
                        <span className="font-mono text-xl font-bold text-[#DEC086] tabular-nums">
                          {formatINR(session.total_amount)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setConfirmSession(session);
                          setSettleMethod(
                            session.payment_request_method === 'online' ? 'online' : 'cash'
                          );
                        }}
                        className="w-full py-2.5 px-4 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Settle &amp; Close Folio
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : settledToday.length === 0 ? (
          <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-12 text-center">
            <p className="text-sm text-zinc-400">No settled folios recorded today yet.</p>
          </div>
        ) : (
          <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.08] bg-[#16161C] text-xs font-medium text-zinc-400">
                    <th className="py-3 px-5">Folio</th>
                    <th className="py-3 px-5">Table</th>
                    <th className="py-3 px-5">Orders</th>
                    <th className="py-3 px-5">Method</th>
                    <th className="py-3 px-5">Closed</th>
                    <th className="py-3 px-5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-sm">
                  {settledToday.map((s) => (
                    <tr key={s.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-5 font-mono text-xs text-zinc-400 tabular-nums">
                        #{s.id}
                      </td>
                      <td className="py-3.5 px-5 font-medium text-zinc-100 tabular-nums">
                        Table {s.table_number} ·{' '}
                        <span className="font-normal text-zinc-400">{s.table_label}</span>
                      </td>
                      <td className="py-3.5 px-5 text-zinc-300 tabular-nums">{s.orders.length}</td>
                      <td className="py-3.5 px-5 text-zinc-300 capitalize">
                        {s.paid_method || 'cash'}
                      </td>
                      <td className="py-3.5 px-5 text-xs text-zinc-400">
                        {s.closed_at ? formatRelativeTime(s.closed_at) : '—'}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                        {formatINR(s.total_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {confirmSession && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#121216] max-w-md w-full rounded-xl border border-[#C9A461]/30 overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-white/[0.08]">
              <h3 className="text-base font-bold text-zinc-100 tabular-nums">
                Settle Table {confirmSession.table_number}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Confirm payment receipt to close this table folio.
              </p>
            </div>

            <div className="p-6 space-y-5">
              <div className="flex items-baseline justify-between py-3.5 px-4 bg-[#09090B] border border-white/[0.08] rounded-lg">
                <span className="text-xs text-zinc-400">Amount to collect</span>
                <span className="font-mono text-2xl font-bold text-[#DEC086] tabular-nums">
                  {formatINR(confirmSession.total_amount)}
                </span>
              </div>

              {confirmSession.pending_reference && (
                <div className="p-3.5 bg-[#C9A461]/10 border border-[#C9A461]/30 rounded-lg text-xs space-y-1">
                  <p className="text-zinc-300 font-medium">Guest Submitted Payment Reference</p>
                  <p className="font-mono text-[#DEC086] font-semibold break-all">
                    {confirmSession.pending_reference}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Verify this UTR in your venue UPI / bank app before confirming.
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <span className="block text-xs font-medium text-zinc-300">Payment Method</span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSettleMethod('cash')}
                    className={`p-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      settleMethod === 'cash'
                        ? 'border-[#C9A461] bg-[#C9A461]/15 text-[#DEC086]'
                        : 'border-white/10 text-zinc-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <Banknote className="w-4 h-4" />
                    Cash Received
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettleMethod('online')}
                    className={`p-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      settleMethod === 'online'
                        ? 'border-[#C9A461] bg-[#C9A461]/15 text-[#DEC086]'
                        : 'border-white/10 text-zinc-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <CreditCard className="w-4 h-4" />
                    UPI / Card POS
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmSession(null)}
                  className="flex-1 py-2.5 px-4 text-xs font-medium text-zinc-300 bg-white/5 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmSettle}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {busy ? 'Settling...' : 'Confirm Settled'}
                </button>
              </div>
            </div>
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
