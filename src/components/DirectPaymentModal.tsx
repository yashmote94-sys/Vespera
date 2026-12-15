import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { formatINR } from '../api';
import { buildUpiUri } from './PaymentReceivingEditor';
import type { PaymentReceivingProfile } from '../types';

interface DirectPaymentModalProps {
  eyebrow: string;
  heading: string;
  amount: number;
  transactionNote: string;
  profile: PaymentReceivingProfile;
  paymentMode: string;
  busy: boolean;
  onClose: () => void;
  onSubmitReference: (utrReference: string, method: string) => Promise<void>;
  onSimulateTestConfirm?: () => Promise<void>;
}

export function DirectPaymentModal({
  eyebrow,
  heading,
  amount,
  transactionNote,
  profile,
  paymentMode,
  busy,
  onClose,
  onSubmitReference,
  onSimulateTestConfirm,
}: DirectPaymentModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [utr, setUtr] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const hasUpi = Boolean(profile.upi_id && profile.upi_id.includes('@'));
  const hasBank = Boolean(profile.bank_account_number && profile.bank_ifsc);
  const safePaymentLink =
    profile.payment_link_url && profile.payment_link_url.startsWith('https://')
      ? profile.payment_link_url
      : '';

  const upiUri = hasUpi
    ? buildUpiUri(profile.upi_id, profile.display_name || heading, amount, transactionNote)
    : '';

  useEffect(() => {
    if (!upiUri) {
      setQrUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(upiUri, {
      width: 220,
      margin: 2,
      color: { dark: '#09090B', light: '#FAF8F5' },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {
        if (active) setQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [upiUri]);

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in restricted frames
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = utr.trim();
    if (!/^[a-zA-Z0-9._-]{6,40}$/.test(cleaned)) {
      setLocalError('Enter a valid 6–40 character UPI UTR or transaction reference number.');
      return;
    }
    setLocalError(null);
    await onSubmitReference(cleaned, hasUpi ? 'upi' : hasBank ? 'bank_transfer' : 'payment_link');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#121216] max-w-lg w-full rounded-2xl border border-[#C9A461]/35 overflow-hidden shadow-2xl my-auto">
        <div className="px-6 py-5 bg-[#18181E] border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-[#DEC086] truncate">{eyebrow}</p>
            <h3 className="font-editorial text-2xl font-semibold text-white truncate">{heading}</h3>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-xl font-bold text-[#DEC086] tabular-nums">
              {formatINR(amount)}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg hover:bg-white/[0.08] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {profile.instructions && (
            <p className="text-xs text-zinc-300 leading-relaxed bg-[#09090B] border border-white/[0.08] rounded-lg p-3.5">
              {profile.instructions}
            </p>
          )}

          {!hasUpi && !hasBank && !safePaymentLink ? (
            <div className="p-5 bg-[#09090B] border border-white/[0.08] rounded-xl text-center space-y-2">
              <p className="text-sm font-semibold text-zinc-100">
                Digital receiving options not configured yet
              </p>
              <p className="text-xs text-zinc-400">
                The payee has not added a UPI ID, bank account, or payment link yet.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* UPI QR Block */}
              {hasUpi && (
                <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#DEC086]">
                      <Smartphone className="w-3.5 h-3.5" />
                      Scan &amp; Pay via UPI
                    </span>
                    <span className="text-[11px] text-zinc-500">GPay · PhonePe · Paytm</span>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {qrUrl && (
                      <div className="bg-[#FAF8F5] rounded-xl p-2.5 shrink-0">
                        <img
                          src={qrUrl}
                          alt={`UPI QR for ${profile.upi_id}`}
                          className="w-36 h-36 object-contain"
                        />
                      </div>
                    )}
                    <div className="flex-1 min-w-0 space-y-2.5 text-center sm:text-left">
                      <div>
                        <p className="text-xs text-zinc-400">Payee</p>
                        <p className="text-sm font-semibold text-zinc-100 truncate">
                          {profile.display_name || heading}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-zinc-400">UPI ID</p>
                        <div className="flex items-center justify-center sm:justify-start gap-2 mt-0.5">
                          <span className="font-mono text-xs text-[#DEC086] break-all">
                            {profile.upi_id}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyValue('upi', profile.upi_id)}
                            className="p-1 text-zinc-400 hover:text-zinc-100 rounded cursor-pointer"
                            title="Copy UPI ID"
                          >
                            {copiedKey === 'upi' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                      <a
                        href={upiUri}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors"
                      >
                        Open UPI App
                      </a>
                    </div>
                  </div>
                </div>
              )}

              {/* Hosted Payment Link */}
              {safePaymentLink && (
                <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-100">Hosted Card / NetBanking Link</p>
                    <p className="text-[11px] font-mono text-zinc-500 truncate mt-0.5">
                      {safePaymentLink}
                    </p>
                  </div>
                  <a
                    href={safePaymentLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Open Link</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              {/* Bank Transfer Details */}
              {hasBank && (
                <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[#DEC086]">
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Bank Transfer (NEFT / IMPS)</span>
                  </div>
                  <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-zinc-300">
                    <div>
                      <span className="text-zinc-500 block text-[11px]">Account Holder</span>
                      <span className="font-medium text-zinc-100">
                        {profile.bank_account_holder || profile.display_name}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500 block text-[11px]">Bank</span>
                      <span className="font-medium text-zinc-100">{profile.bank_name || '—'}</span>
                    </div>
                    <div>
                      <span className="text-zinc-500 block text-[11px]">Account Number</span>
                      <button
                        type="button"
                        onClick={() => copyValue('acc', profile.bank_account_number)}
                        className="inline-flex items-center gap-1.5 font-mono text-zinc-100 hover:text-[#DEC086] cursor-pointer"
                      >
                        <span>{profile.bank_account_number}</span>
                        {copiedKey === 'acc' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3 text-zinc-500" />
                        )}
                      </button>
                    </div>
                    <div>
                      <span className="text-zinc-500 block text-[11px]">IFSC / Routing</span>
                      <button
                        type="button"
                        onClick={() => copyValue('ifsc', profile.bank_ifsc)}
                        className="inline-flex items-center gap-1.5 font-mono text-zinc-100 hover:text-[#DEC086] cursor-pointer"
                      >
                        <span>{profile.bank_ifsc}</span>
                        {copiedKey === 'ifsc' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3 text-zinc-500" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Submit UTR / Reference Form */}
              <form onSubmit={handleSubmit} className="space-y-3 pt-2 border-t border-white/[0.08]">
                <div>
                  <label className="block text-xs font-medium text-zinc-200 mb-1.5">
                    After paying, enter your UPI UTR / Payment Reference ID
                  </label>
                  <input
                    type="text"
                    required
                    value={utr}
                    onChange={(e) => setUtr(e.target.value)}
                    placeholder="e.g. 434918273645"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
                  />
                </div>
                {localError && <p className="text-xs text-red-400">{localError}</p>}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {busy ? 'Submitting Reference...' : 'Submit Payment Reference'}
                </button>
              </form>
            </div>
          )}

          {/* Optional Sandbox Instant Confirm in Test Mode */}
          {paymentMode !== 'live' && onSimulateTestConfirm && (
            <div className="pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2 text-[11px] text-zinc-400">
                <ShieldCheck className="w-4 h-4 text-[#C9A461] shrink-0 mt-0.5" />
                <span>Preview test mode active: simulate instant settlement without a real transfer.</span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onSimulateTestConfirm}
                className="px-3.5 py-2 text-xs font-medium text-zinc-200 bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Simulate Instant Pay
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
