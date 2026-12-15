import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, ExternalLink, Trash2 } from 'lucide-react';
import type { OwnerTable } from '../types';
import { formatINR } from '../api';

interface QrCodeCardProps {
  table: OwnerTable;
  tenantSlug: string;
  onOpenMenu: (slug: string, qrToken: string) => void;
  onDelete: (tableId: number) => void;
}

export function QrCodeCard({ table, tenantSlug, onOpenMenu, onDelete }: QrCodeCardProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const relativePath = `/menu/${tenantSlug}/${table.qr_token}`;
  const fullUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${relativePath}` : relativePath;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(fullUrl, {
      width: 260,
      margin: 2,
      color: { dark: '#09090B', light: '#FAFAF9' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [fullUrl]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in sandboxed iframe
    }
  };

  const handleDownload = () => {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `tabletap-${tenantSlug}-table-${table.number}.png`;
    link.click();
  };

  return (
    <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-zinc-100 tabular-nums">
            Table {table.number}
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            {table.label} · {table.seats} seats
          </p>
        </div>
        <div className="text-right">
          {table.active_status ? (
            <div className="text-xs font-medium text-[#DEC086] tabular-nums">
              Occupied · {formatINR(table.active_total || 0)}
            </div>
          ) : (
            <div className="text-xs text-zinc-500">Available</div>
          )}
        </div>
      </div>

      {/* High-contrast light square strictly for reliable smartphone camera scanning */}
      <div className="flex items-center justify-center py-4 bg-[#09090B] border border-white/[0.06] rounded-lg">
        {dataUrl ? (
          <div className="p-2.5 bg-[#FAFAF9] rounded-lg">
            <img
              src={dataUrl}
              alt={`QR Code for Table ${table.number}`}
              className="w-36 h-36 object-contain"
            />
          </div>
        ) : (
          <div className="w-36 h-36 flex items-center justify-center text-xs text-zinc-500">
            Generating QR...
          </div>
        )}
      </div>

      <div className="text-[11px] font-mono text-zinc-500 truncate" title={relativePath}>
        {relativePath}
      </div>

      <div className="flex items-center gap-2 pt-2 border-t border-white/[0.06]">
        <button
          type="button"
          onClick={() => onOpenMenu(tenantSlug, table.qr_token)}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          Open Guest Menu
        </button>
        <button
          type="button"
          onClick={handleCopy}
          title="Copy QR link"
          className="inline-flex items-center justify-center p-2 text-zinc-400 hover:text-zinc-100 bg-white/[0.05] hover:bg-white/[0.1] rounded-lg transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={handleDownload}
          title="Download printable QR PNG"
          className="inline-flex items-center justify-center p-2 text-zinc-400 hover:text-zinc-100 bg-white/[0.05] hover:bg-white/[0.1] rounded-lg transition-colors cursor-pointer"
        >
          <Download className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(table.id)}
          disabled={Boolean(table.active_status)}
          title={table.active_status ? 'Settle active bill before removing' : 'Remove table'}
          className="inline-flex items-center justify-center p-2 text-zinc-500 hover:text-red-400 disabled:opacity-30 disabled:cursor-not-allowed bg-white/[0.05] hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
