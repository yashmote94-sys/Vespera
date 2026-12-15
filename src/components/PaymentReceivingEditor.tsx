import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { Building2, Check, ExternalLink, QrCode, Save, Smartphone } from 'lucide-react';
import type { PaymentReceivingProfile } from '../types';

interface PaymentReceivingEditorProps {
  profile: PaymentReceivingProfile;
  title: string;
  subtitle: string;
  allowCashToggle?: boolean;
  saving?: boolean;
  onSave: (payload: {
    display_name: string;
    upi_id: string;
    bank_account_holder: string;
    bank_name: string;
    bank_account_number: string;
    bank_ifsc: string;
    payment_link_url: string;
    accept_cash: boolean;
    instructions: string;
  }) => Promise<void>;
}

export function buildUpiUri(upiId: string, payeeName: string, amount?: number, note?: string): string {
  const params = new URLSearchParams();
  params.set('pa', upiId.trim());
  params.set('pn', (payeeName || 'Vespera').trim());
  params.set('cu', 'INR');
  if (amount && amount > 0) {
    params.set('am', amount.toFixed(2));
  }
  if (note) {
    params.set('tn', note.slice(0, 60));
  }
  return `upi://pay?${params.toString()}`;
}

export function PaymentReceivingEditor({
  profile,
  title,
  subtitle,
  allowCashToggle = false,
  saving = false,
  onSave,
}: PaymentReceivingEditorProps) {
  const [form, setForm] = useState({
    display_name: profile.display_name || '',
    upi_id: profile.upi_id || '',
    bank_account_holder: profile.bank_account_holder || '',
    bank_name: profile.bank_name || '',
    bank_account_number: profile.bank_account_number || '',
    bank_ifsc: profile.bank_ifsc || '',
    payment_link_url: profile.payment_link_url || '',
    accept_cash: profile.accept_cash,
    instructions: profile.instructions || '',
  });
  const [previewQr, setPreviewQr] = useState<string>('');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm({
      display_name: profile.display_name || '',
      upi_id: profile.upi_id || '',
      bank_account_holder: profile.bank_account_holder || '',
      bank_name: profile.bank_name || '',
      bank_account_number: profile.bank_account_number || '',
      bank_ifsc: profile.bank_ifsc || '',
      payment_link_url: profile.payment_link_url || '',
      accept_cash: profile.accept_cash,
      instructions: profile.instructions || '',
    });
  }, [profile]);

  useEffect(() => {
    const trimmed = form.upi_id.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setPreviewQr('');
      return;
    }
    let active = true;
    const uri = buildUpiUri(trimmed, form.display_name || 'Vespera');
    QRCode.toDataURL(uri, {
      width: 200,
      margin: 2,
      color: { dark: '#09090B', light: '#FAF8F5' },
    })
      .then((url) => {
        if (active) setPreviewQr(url);
      })
      .catch(() => {
        if (active) setPreviewQr('');
      });
    return () => {
      active = false;
    };
  }, [form.upi_id, form.display_name]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavedNotice(false);
    await onSave(form);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-8 bg-[#121216] border border-white/[0.08] rounded-xl p-6 space-y-6"
      >
        <div>
          <h2 className="text-base font-semibold text-zinc-100">{title}</h2>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{subtitle}</p>
        </div>

        {/* UPI Instant Receiving */}
        <div className="space-y-4 pt-2 border-t border-white/[0.08]">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#DEC086]">
            <Smartphone className="w-4 h-4" />
            <span>UPI Instant QR &amp; VPA (Recommended)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-zinc-300 mb-1.5">Business / Payee Name</label>
              <input
                type="text"
                value={form.display_name}
                onChange={(e) => setForm((p) => ({ ...p, display_name: e.target.value }))}
                placeholder="e.g. The Rusty Anchor Hospitality"
                className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1.5">UPI ID (VPA)</label>
              <input
                type="text"
                value={form.upi_id}
                onChange={(e) => setForm((p) => ({ ...p, upi_id: e.target.value }))}
                placeholder="yourbusiness@okhdfcbank"
                className="w-full px-3.5 py-2 text-sm font-mono bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
              />
            </div>
          </div>
        </div>

        {/* Hosted Payment Link */}
        <div className="space-y-3 pt-4 border-t border-white/[0.08]">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#DEC086]">
            <ExternalLink className="w-4 h-4" />
            <span>Hosted Payment Link (Optional)</span>
          </div>
          <div>
            <label className="block text-xs text-zinc-300 mb-1.5">
              Razorpay.me, Stripe Payment Link, or Cashfree URL (must start with https://)
            </label>
            <input
              type="url"
              value={form.payment_link_url}
              onChange={(e) => setForm((p) => ({ ...p, payment_link_url: e.target.value }))}
              placeholder="https://razorpay.me/@yourvenue"
              className="w-full px-3.5 py-2 text-sm font-mono bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
            />
          </div>
        </div>

        {/* Direct Bank Transfer */}
        <div className="space-y-4 pt-4 border-t border-white/[0.08]">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#DEC086]">
            <Building2 className="w-4 h-4" />
            <span>Direct Bank Transfer — NEFT / IMPS (Optional)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-zinc-300 mb-1.5">Account Holder Name</label>
              <input
                type="text"
                value={form.bank_account_holder}
                onChange={(e) => setForm((p) => ({ ...p, bank_account_holder: e.target.value }))}
                placeholder="Account legal name"
                className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1.5">Bank Name</label>
              <input
                type="text"
                value={form.bank_name}
                onChange={(e) => setForm((p) => ({ ...p, bank_name: e.target.value }))}
                placeholder="e.g. HDFC Bank"
                className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1.5">Account Number</label>
              <input
                type="text"
                value={form.bank_account_number}
                onChange={(e) => setForm((p) => ({ ...p, bank_account_number: e.target.value }))}
                placeholder="Digits only"
                className="w-full px-3.5 py-2 text-sm font-mono bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1.5">IFSC / Routing Code</label>
              <input
                type="text"
                value={form.bank_ifsc}
                onChange={(e) =>
                  setForm((p) => ({ ...p, bank_ifsc: e.target.value.toUpperCase() }))
                }
                placeholder="e.g. HDFC0001234"
                className="w-full px-3.5 py-2 text-sm font-mono uppercase bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
              />
            </div>
          </div>
        </div>

        {/* Instructions & Cash Toggle */}
        <div className="space-y-4 pt-4 border-t border-white/[0.08]">
          <div>
            <label className="block text-xs text-zinc-300 mb-1.5">
              Payer Note / Verification Instructions
            </label>
            <textarea
              rows={2}
              value={form.instructions}
              onChange={(e) => setForm((p) => ({ ...p, instructions: e.target.value }))}
              placeholder="e.g. Pay via GPay, PhonePe, or Paytm and enter the 12-digit UTR number below."
              className="w-full px-3.5 py-2 text-sm bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-600 rounded-lg focus:outline-none focus:border-[#C9A461]"
            />
          </div>

          {allowCashToggle && (
            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.accept_cash}
                onChange={(e) => setForm((p) => ({ ...p, accept_cash: e.target.checked }))}
                className="rounded border-white/20 bg-[#09090B] accent-[#C9A461]"
              />
              <span>Allow guests to request Cash or Card POS settlement at the table</span>
            </label>
          )}
        </div>

        <div className="pt-2 flex items-center justify-between gap-4">
          <p className="text-[11px] text-zinc-500">
            Payments go directly to your configured account. No API secret keys are stored in the UI.
          </p>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {savedNotice ? (
              <>
                <Check className="w-4 h-4" />
                Saved
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Receiving Options'}
              </>
            )}
          </button>
        </div>
      </form>

      {/* Live UPI QR Preview Card */}
      <aside className="lg:col-span-4 bg-[#121216] border border-white/[0.08] rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#DEC086]">
          <QrCode className="w-4 h-4" />
          <span>Live Payer Preview</span>
        </div>

        {previewQr ? (
          <div className="space-y-4">
            <div className="bg-[#FAF8F5] rounded-xl p-4 flex items-center justify-center">
              <img
                src={previewQr}
                alt={`UPI QR code for ${form.upi_id}`}
                className="w-44 h-44 object-contain"
              />
            </div>
            <div className="space-y-1 text-center">
              <p className="text-sm font-semibold text-zinc-100">
                {form.display_name || 'Your Business'}
              </p>
              <p className="text-xs font-mono text-[#DEC086] break-all">{form.upi_id}</p>
              <p className="text-[11px] text-zinc-500 pt-1">
                At checkout, this QR code automatically pre-fills the exact amount due.
              </p>
            </div>
          </div>
        ) : (
          <div className="p-8 bg-[#09090B] border border-white/[0.06] rounded-xl text-center space-y-2">
            <QrCode className="w-8 h-8 text-zinc-600 mx-auto" />
            <p className="text-xs font-medium text-zinc-300">No UPI ID entered yet</p>
            <p className="text-[11px] text-zinc-500">
              Add your UPI VPA on the left to generate a live scannable payment QR code.
            </p>
          </div>
        )}

        <div className="pt-4 border-t border-white/[0.08] space-y-2 text-xs">
          <p className="text-zinc-400 font-medium">Active Receiving Channels</p>
          <div className="flex items-center justify-between text-zinc-300">
            <span>UPI QR &amp; VPA</span>
            <span className={form.upi_id.includes('@') ? 'text-emerald-400 font-semibold' : 'text-zinc-500'}>
              {form.upi_id.includes('@') ? 'Ready' : 'Not set'}
            </span>
          </div>
          <div className="flex items-center justify-between text-zinc-300">
            <span>Hosted Payment Link</span>
            <span
              className={
                form.payment_link_url.startsWith('https://')
                  ? 'text-emerald-400 font-semibold'
                  : 'text-zinc-500'
              }
            >
              {form.payment_link_url.startsWith('https://') ? 'Ready' : 'Not set'}
            </span>
          </div>
          <div className="flex items-center justify-between text-zinc-300">
            <span>Bank NEFT / IMPS</span>
            <span
              className={
                form.bank_account_number && form.bank_ifsc
                  ? 'text-emerald-400 font-semibold'
                  : 'text-zinc-500'
              }
            >
              {form.bank_account_number && form.bank_ifsc ? 'Ready' : 'Not set'}
            </span>
          </div>
          {allowCashToggle && (
            <div className="flex items-center justify-between text-zinc-300">
              <span>Tableside Cash / Card</span>
              <span className={form.accept_cash ? 'text-emerald-400 font-semibold' : 'text-zinc-500'}>
                {form.accept_cash ? 'Enabled' : 'Disabled'}
              </span>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
