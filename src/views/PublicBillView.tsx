import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  CreditCard,
  RefreshCw,
} from 'lucide-react';
import { apiRequest, formatINR, formatOrderStatus, formatRelativeTime } from '../api';
import { DirectPaymentModal } from '../components/DirectPaymentModal';
import type { OrderStatus, PublicBillResponse } from '../types';

interface PublicBillViewProps {
  tenantSlug: string;
  qrToken: string;
  onBackToMenu: () => void;
}

const PROGRESS_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'pending', label: 'Received' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'served', label: 'Served' },
];

function stepIndexFor(status: OrderStatus): number {
  if (status === 'pending') return 0;
  if (status === 'accepted' || status === 'preparing') return 1;
  if (status === 'ready') return 2;
  if (status === 'served') return 3;
  return -1;
}

export function PublicBillView({ tenantSlug, qrToken, onBackToMenu }: PublicBillViewProps) {
  const [data, setData] = useState<PublicBillResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [checkoutOrder, setCheckoutOrder] = useState<{
    gateway_order_id: string;
    amount: number;
    currency: string;
  } | null>(null);

  const fetchBill = useCallback(async () => {
    try {
      const res = await apiRequest<PublicBillResponse>(
        `/api/public/bill/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(qrToken)}`
      );
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load running bill');
    } finally {
      setLoading(false);
    }
  }, [tenantSlug, qrToken]);

  useEffect(() => {
    fetchBill();
    const timer = window.setInterval(fetchBill, 5000);
    return () => window.clearInterval(timer);
  }, [fetchBill]);

  const handlePayOnline = async () => {
    if (!data?.session || busy) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await apiRequest<{
        gateway_order_id: string;
        amount: number;
        currency: string;
        payment_mode: string;
      }>('/api/payments/initiate', {
        method: 'POST',
        body: { session_id: data.session.id, qr_token: qrToken },
      });
      setCheckoutOrder(res);
      await fetchBill();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to initiate payment');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitUtrReference = async (utrReference: string) => {
    if (!data?.session || busy) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/public/payments/submit-reference', {
        method: 'POST',
        body: {
          session_id: data.session.id,
          qr_token: qrToken,
          utr_reference: utrReference,
        },
      });
      setCheckoutOrder(null);
      setStatusMessage(res.message);
      await fetchBill();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not submit payment reference');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmTestPayment = async () => {
    if (!checkoutOrder || busy) return;
    setBusy(true);
    try {
      await apiRequest('/api/payments/confirm-test', {
        method: 'POST',
        body: { gateway_order_id: checkoutOrder.gateway_order_id },
      });
      setCheckoutOrder(null);
      setStatusMessage('Payment verified. Thank you for dining with us.');
      await fetchBill();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Payment confirmation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestCash = async () => {
    if (!data?.session || busy) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/public/session/${data.session.id}/request-cash`,
        {
          method: 'POST',
          body: { qr_token: qrToken },
        }
      );
      setStatusMessage(res.message);
      await fetchBill();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not request cash settlement');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center p-6">
        <p className="text-sm text-zinc-400">Loading your table folio...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#121216] border border-white/10 rounded-xl p-8 text-center space-y-4">
          <h1 className="font-editorial text-2xl font-semibold text-zinc-100">Bill Unavailable</h1>
          <p className="text-sm text-zinc-400">{error}</p>
          <button
            type="button"
            onClick={onBackToMenu}
            className="px-5 py-2.5 text-xs font-semibold text-[#09090B] bg-[#C9A461] rounded-lg cursor-pointer"
          >
            Return to Menu
          </button>
        </div>
      </div>
    );
  }

  const session = data.session;
  const isPaid = session?.status === 'paid' || session?.status === 'closed';
  const canPay = session && !isPaid && session.total_amount > 0;

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 pb-20">
      <header className="sticky top-0 z-20 bg-[#09090B]/95 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-2xl mx-auto px-5 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackToMenu}
            className="inline-flex items-center gap-2 text-xs font-medium text-zinc-300 hover:text-zinc-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Menu
          </button>
          <button
            type="button"
            onClick={fetchBill}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-[#DEC086] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-5 pt-10 space-y-8">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#DEC086] tabular-nums">
            {data.tenant.name} · Table {data.table.number} ({data.table.label})
          </p>
          <h1 className="font-editorial text-4xl font-semibold text-zinc-100">
            Table Folio &amp; Order Progress
          </h1>
        </div>

        {statusMessage && (
          <div className="p-4 text-sm text-[#F5E6C8] bg-[#C9A461]/10 border border-[#C9A461]/30 rounded-xl">
            {statusMessage}
          </div>
        )}

        {!session || data.orders.length === 0 ? (
          <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-12 text-center space-y-4">
            <p className="font-editorial text-2xl text-zinc-100">Your table folio is open</p>
            <p className="text-sm text-zinc-400">
              Explore the menu to place your first round of drinks or plates.
            </p>
            <button
              type="button"
              onClick={onBackToMenu}
              className="px-5 py-2.5 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors cursor-pointer"
            >
              Explore Menu
            </button>
          </div>
        ) : (
          <>
            {isPaid && (
              <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-5 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-emerald-200">
                    Folio Settled — Thank you for dining with us
                  </h2>
                  <p className="text-xs text-emerald-300/80 mt-0.5 tabular-nums font-mono">
                    Paid {formatINR(session.total_amount)}
                    {data.payments[0]?.gateway_payment_id
                      ? ` · Ref ${data.payments[0].gateway_payment_id}`
                      : ''}
                  </p>
                </div>
              </div>
            )}

            <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden">
              <div className="divide-y divide-white/[0.06]">
                {data.orders.map((order) => {
                  const statusInfo = formatOrderStatus(order.status);
                  const stepIdx = stepIndexFor(order.status);

                  return (
                    <div key={order.id} className="p-6 space-y-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-xs text-zinc-400 tabular-nums">
                          <span className="font-semibold text-zinc-100">Order #{order.id}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{formatRelativeTime(order.created_at)}</span>
                        </div>
                        <span className={`text-xs font-semibold ${statusInfo.colorClass}`}>
                          {statusInfo.label}
                        </span>
                      </div>

                      {/* Clean 4-step kitchen progress indicator */}
                      {stepIdx >= 0 && (
                        <div className="grid grid-cols-4 gap-2 pt-1">
                          {PROGRESS_STEPS.map((step, i) => (
                            <div key={step.key} className="space-y-1.5">
                              <div
                                className={`h-1 rounded-full ${
                                  i <= stepIdx ? 'bg-[#C9A461]' : 'bg-white/10'
                                }`}
                              />
                              <p
                                className={`text-[11px] ${
                                  i <= stepIdx ? 'text-zinc-200 font-medium' : 'text-zinc-500'
                                }`}
                              >
                                {step.label}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      <ul className="space-y-2.5 pt-1">
                        {order.items.map((item) => (
                          <li
                            key={item.id}
                            className={`flex items-center justify-between text-sm ${
                              order.status === 'cancelled'
                                ? 'line-through text-zinc-500'
                                : 'text-zinc-200'
                            }`}
                          >
                            <span>
                              <span className="font-mono text-xs text-[#DEC086] mr-2.5 tabular-nums">
                                {item.quantity}×
                              </span>
                              {item.name}
                            </span>
                            <span className="font-mono tabular-nums text-zinc-100">
                              {formatINR(item.unit_price * item.quantity)}
                            </span>
                          </li>
                        ))}
                      </ul>

                      {order.notes && (
                        <p className="text-xs text-zinc-400 italic">Note: {order.notes}</p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="px-6 py-5 bg-[#18181E] border-t border-white/[0.08] flex items-center justify-between">
                <div>
                  <span className="text-sm font-medium text-zinc-300">Grand Total</span>
                  <p className="text-xs text-zinc-500">Inclusive of applicable taxes</p>
                </div>
                <span className="font-mono text-2xl font-bold text-[#DEC086] tabular-nums">
                  {formatINR(session.total_amount)}
                </span>
              </div>
            </div>

            {canPay && (
              <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-6 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">Settle Folio</h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    {session.status === 'awaiting_settlement'
                      ? data.payments.some((p) => p.status === 'pending' && p.payer_reference)
                        ? `Reference ${data.payments.find((p) => p.status === 'pending' && p.payer_reference)?.payer_reference} submitted — awaiting cashier confirmation.`
                        : session.payment_request_method === 'cash'
                          ? 'Your server has been notified for cash settlement. You may also pay digitally below.'
                          : 'Digital settlement initiated — complete payment below or request tableside service.'
                      : data.payment_profile.has_digital_method
                        ? 'Pay directly to the venue via UPI QR, Payment Link, or Bank Transfer, or request tableside service.'
                        : 'Request your server at the table to settle your folio.'}
                  </p>
                </div>

                <div
                  className={`grid grid-cols-1 ${
                    data.payment_profile.accept_cash ? 'sm:grid-cols-2' : ''
                  } gap-3`}
                >
                  {(data.payment_profile.has_digital_method || data.payment_mode !== 'live') && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handlePayOnline}
                      className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" />
                      Pay via UPI / Online · {formatINR(session.total_amount)}
                    </button>
                  )}
                  {data.payment_profile.accept_cash && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRequestCash}
                      className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-semibold text-zinc-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Banknote className="w-4 h-4" />
                      Request Tableside Cash / POS
                    </button>
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={onBackToMenu}
              className="w-full py-3 px-4 text-xs font-medium text-zinc-300 bg-[#121216] border border-white/[0.08] hover:border-white/20 hover:text-zinc-100 rounded-lg transition-colors cursor-pointer"
            >
              {isPaid ? 'Begin a New Selection' : 'Add Another Round from Menu'}
            </button>
          </>
        )}
      </main>

      {checkoutOrder && (
        <DirectPaymentModal
          eyebrow={`Direct Venue Settlement · Table ${data.table.number}`}
          heading={data.payment_profile.display_name || data.tenant.name}
          amount={checkoutOrder.amount}
          transactionNote={`Vespera Table ${data.table.number} Folio`}
          profile={data.payment_profile}
          paymentMode={data.payment_mode}
          busy={busy}
          onClose={() => setCheckoutOrder(null)}
          onSubmitReference={handleSubmitUtrReference}
          onSimulateTestConfirm={
            data.payment_mode !== 'live' ? handleConfirmTestPayment : undefined
          }
        />
      )}
    </div>
  );
}
