import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Minus,
  Plus,
  ReceiptText,
  Search,
  ShoppingBag,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { apiRequest, formatINR } from '../api';
import type { MenuItem, PublicMenuResponse } from '../types';

const HERO_LOUNGE_IMAGE = '/src/assets/images/hero_luxury_lounge_1797345706997.jpg';

interface PublicMenuViewProps {
  tenantSlug: string;
  qrToken: string;
  onViewBill: () => void;
}

export function PublicMenuView({ tenantSlug, qrToken, onViewBill }: PublicMenuViewProps) {
  const [data, setData] = useState<PublicMenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<number | 'all'>('all');
  const [dietFilter, setDietFilter] = useState<'all' | 'veg'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<Record<number, number>>({});
  const [notes, setNotes] = useState('');
  const [showCartDrawer, setShowCartDrawer] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [orderBanner, setOrderBanner] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<number, boolean>>({});
  const [heroBroken, setHeroBroken] = useState(false);

  const fetchMenu = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<PublicMenuResponse>(
        `/api/public/menu/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(qrToken)}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dining menu');
    } finally {
      setLoading(false);
    }
  }, [tenantSlug, qrToken]);

  useEffect(() => {
    fetchMenu();
  }, [fetchMenu]);

  const itemMap = useMemo(() => {
    const map = new Map<number, MenuItem>();
    for (const item of data?.items || []) map.set(item.id, item);
    return map;
  }, [data]);

  const cartEntries = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([idStr, qty]) => {
        const item = itemMap.get(Number(idStr));
        return item ? { item, qty } : null;
      })
      .filter((e): e is { item: MenuItem; qty: number } => e !== null);
  }, [cart, itemMap]);

  const cartCount = useMemo(
    () => cartEntries.reduce((sum, entry) => sum + entry.qty, 0),
    [cartEntries]
  );

  const cartTotal = useMemo(
    () => cartEntries.reduce((sum, entry) => sum + entry.item.price * entry.qty, 0),
    [cartEntries]
  );

  const filteredCategories = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.categories
      .filter((cat) => selectedCategory === 'all' || cat.id === selectedCategory)
      .map((cat) => ({
        category: cat,
        items: data.items.filter((item) => {
          if (item.category_id !== cat.id) return false;
          if (dietFilter === 'veg' && !item.is_veg) return false;
          if (
            q &&
            !item.name.toLowerCase().includes(q) &&
            !item.description.toLowerCase().includes(q)
          ) {
            return false;
          }
          return true;
        }),
      }))
      .filter((group) => group.items.length > 0);
  }, [data, selectedCategory, dietFilter, searchQuery]);

  const adjustQty = (itemId: number, delta: number) => {
    setCart((prev) => {
      const next = (prev[itemId] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: Math.min(20, next) };
    });
  };

  const handlePlaceOrder = async () => {
    if (cartEntries.length === 0 || submitting) return;
    setSubmitting(true);
    setOrderBanner(null);
    try {
      await apiRequest(`/api/menu/${encodeURIComponent(qrToken)}/order`, {
        method: 'POST',
        body: {
          items: cartEntries.map(({ item, qty }) => ({ menu_item_id: item.id, quantity: qty })),
          notes: notes.trim(),
        },
      });
      setCart({});
      setNotes('');
      setShowCartDrawer(false);
      onViewBill();
    } catch (err) {
      setOrderBanner(err instanceof Error ? err.message : 'Could not send your order');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090B]">
        <div className="h-64 bg-[#121216] animate-pulse" />
        <div className="max-w-6xl mx-auto px-5 py-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-72 bg-[#121216] border border-white/[0.06] rounded-xl animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#121216] border border-white/10 rounded-2xl p-10 text-center space-y-4">
          <p className="text-xs text-[#C9A461] tracking-widest">Vespera Hospitality</p>
          <h1 className="font-editorial text-3xl font-semibold text-zinc-100">
            Digital Ordering Paused
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            {error || 'We could not locate this table menu. Please ask your host for assistance.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 pb-28">
      {/* Segregated Guest Header — Zero Staff/Admin links */}
      <header className="sticky top-0 z-30 bg-[#09090B]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between gap-6">
          <span className="font-editorial text-xl sm:text-2xl font-semibold tracking-tight text-zinc-100 truncate">
            {data.tenant.name}
          </span>

          <div className="flex items-center gap-5 shrink-0">
            <span className="hidden sm:inline text-xs text-zinc-400 tabular-nums whitespace-nowrap">
              Table {data.table.number} · {data.table.label}
            </span>
            <button
              type="button"
              onClick={onViewBill}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-[#DEC086] bg-white/[0.05] hover:bg-white/[0.1] border border-[#C9A461]/30 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ReceiptText className="w-3.5 h-3.5" />
              <span className="tabular-nums">
                Running Bill
                {data.active_session && data.active_session.total_amount > 0
                  ? ` · ${formatINR(data.active_session.total_amount)}`
                  : ''}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Atmospheric Full-Bleed Hospitality Hero */}
      <section className="relative h-64 sm:h-80 w-full overflow-hidden border-b border-white/[0.08]">
        {!heroBroken ? (
          <img
            src={HERO_LOUNGE_IMAGE}
            alt={data.tenant.name}
            referrerPolicy="no-referrer"
            onError={() => setHeroBroken(true)}
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#18181E] via-[#101014] to-[#09090B]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/65 to-[#09090B]/30" />

        <div className="absolute inset-0 max-w-6xl mx-auto px-5 sm:px-8 flex flex-col justify-end pb-8">
          <p className="text-xs font-medium text-[#DEC086] mb-2 tabular-nums">
            Table {data.table.number} · {data.table.label} · {data.tenant.cuisine_type}
          </p>
          <h1 className="font-editorial text-4xl sm:text-5xl font-semibold tracking-tight text-white [text-wrap:balance]">
            {data.tenant.name}
          </h1>
          <p className="text-sm text-zinc-300 mt-2 max-w-xl">
            Curated pours and kitchen plates prepared to order and delivered directly to your table.
          </p>
        </div>
      </section>

      <main className="max-w-6xl mx-auto px-5 sm:px-8 pt-8 space-y-10">
        {/* Search + Category & Dietary Controls */}
        <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#121216] border border-white/[0.08] rounded-lg overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-[#C9A461] text-[#09090B] font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Full Menu
              </button>
              {data.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedCategory === cat.id
                      ? 'bg-[#C9A461] text-[#09090B] font-semibold'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#121216] border border-white/[0.08] rounded-lg">
              <button
                type="button"
                onClick={() => setDietFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dietFilter === 'all'
                    ? 'bg-white/10 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setDietFilter('veg')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dietFilter === 'veg'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Vegetarian
              </button>
            </div>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search cocktails, wines, plates..."
              className="w-full pl-10 pr-3.5 py-2 text-sm bg-[#121216] border border-white/[0.08] text-zinc-100 placeholder:text-zinc-500 rounded-lg focus:outline-none focus:border-[#C9A461]"
            />
          </div>
        </section>

        {orderBanner && (
          <div className="p-4 text-sm text-red-300 bg-red-950/50 border border-red-500/30 rounded-xl">
            {orderBanner}
          </div>
        )}

        {/* Editorial Menu Sections */}
        {filteredCategories.length === 0 ? (
          <div className="bg-[#121216] border border-white/[0.08] rounded-2xl p-14 text-center space-y-2">
            <p className="font-editorial text-2xl text-zinc-100">No selections match your filter</p>
            <p className="text-xs text-zinc-400">Try clearing your search or switching categories.</p>
          </div>
        ) : (
          <div className="space-y-14">
            {filteredCategories.map(({ category, items }) => (
              <section key={category.id} className="space-y-6">
                <div className="flex items-baseline justify-between border-b border-white/[0.08] pb-3">
                  <h2 className="font-editorial text-3xl font-semibold text-zinc-100">
                    {category.name}
                  </h2>
                  <span className="text-xs text-zinc-500 tabular-nums">
                    {items.length} {items.length === 1 ? 'selection' : 'selections'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {items.map((item) => {
                    const qty = cart[item.id] || 0;
                    const showPhoto = Boolean(item.image_url) && !brokenImages[item.id];
                    return (
                      <article
                        key={item.id}
                        className="group bg-[#121216] border border-white/[0.08] hover:border-[#C9A461]/40 rounded-xl overflow-hidden flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5"
                      >
                        <div>
                          <div className="aspect-[4/3] w-full bg-[#18181E] overflow-hidden relative">
                            {showPhoto ? (
                              <img
                                src={item.image_url!}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                                }
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-zinc-500 bg-gradient-to-br from-[#18181E] to-[#101014]">
                                <UtensilsCrossed className="w-6 h-6 text-[#C9A461]/70" />
                                <span className="font-editorial text-lg text-zinc-300">
                                  Chef&apos;s Selection
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="p-5 space-y-2">
                            <div className="text-xs text-zinc-400">
                              <span
                                className={
                                  item.is_veg
                                    ? 'text-emerald-400 font-medium'
                                    : 'text-[#DEC086] font-medium'
                                }
                              >
                                {item.is_veg ? 'Vegetarian' : 'Signature Non-Veg'}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span>{category.name}</span>
                            </div>

                            <h3 className="text-base font-semibold text-zinc-100 leading-snug">
                              {item.name}
                            </h3>

                            {item.description && (
                              <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">
                                {item.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="px-5 pb-5 pt-3 flex items-center justify-between gap-3 border-t border-white/[0.06]">
                          <span className="font-mono text-base font-semibold text-zinc-100 tabular-nums">
                            {formatINR(item.price)}
                          </span>

                          {qty === 0 ? (
                            <button
                              type="button"
                              onClick={() => adjustQty(item.id, 1)}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-2 bg-[#1A1A22] border border-[#C9A461]/50 text-zinc-100 rounded-lg p-1">
                              <button
                                type="button"
                                aria-label={`Remove one ${item.name}`}
                                onClick={() => adjustQty(item.id, -1)}
                                className="w-7 h-7 inline-flex items-center justify-center rounded hover:bg-white/10 transition-colors cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="font-mono text-xs font-semibold w-5 text-center tabular-nums text-[#DEC086]">
                                {qty}
                              </span>
                              <button
                                type="button"
                                aria-label={`Add one ${item.name}`}
                                onClick={() => adjustQty(item.id, 1)}
                                className="w-7 h-7 inline-flex items-center justify-center rounded hover:bg-white/10 transition-colors cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {/* Compact Sticky Bottom Order Bar */}
      {cartCount > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-[#121216]/95 backdrop-blur-md border-t border-[#C9A461]/30">
          <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setShowCartDrawer(true)}
              className="text-left cursor-pointer"
            >
              <div className="text-xs text-zinc-400 tabular-nums">
                {cartCount} {cartCount === 1 ? 'selection' : 'selections'} · Table {data.table.number}
              </div>
              <div className="font-mono font-bold text-[#DEC086] text-base tabular-nums">
                {formatINR(cartTotal)}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setShowCartDrawer(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              Review Order
            </button>
          </div>
        </div>
      )}

      {/* Slide-Over Luxury Order Drawer */}
      {showCartDrawer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-end">
          <div className="bg-[#121216] w-full sm:max-w-md h-[88vh] sm:h-full border-t sm:border-t-0 sm:border-l border-white/10 flex flex-col justify-between overflow-hidden rounded-t-2xl sm:rounded-none">
            <div className="px-6 py-5 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <h2 className="font-editorial text-2xl font-semibold text-zinc-100">
                  Your Table Selection
                </h2>
                <p className="text-xs text-zinc-400 tabular-nums">
                  {data.tenant.name} · Table {data.table.number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCartDrawer(false)}
                className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-6">
              <ul className="divide-y divide-white/[0.06]">
                {cartEntries.map(({ item, qty }) => (
                  <li key={item.id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-100 truncate">{item.name}</p>
                      <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5">
                        {formatINR(item.price)} each
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="inline-flex items-center gap-1.5 bg-[#09090B] border border-white/10 rounded-lg p-0.5">
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, -1)}
                          className="w-7 h-7 inline-flex items-center justify-center text-zinc-300 hover:bg-white/10 rounded cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono text-xs font-semibold w-5 text-center tabular-nums text-[#DEC086]">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, 1)}
                          className="w-7 h-7 inline-flex items-center justify-center text-zinc-300 hover:bg-white/10 rounded cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="font-mono text-sm font-semibold text-zinc-100 w-16 text-right tabular-nums">
                        {formatINR(item.price * qty)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>

              <div>
                <label
                  htmlFor="guest-notes"
                  className="block text-xs font-medium text-zinc-300 mb-2"
                >
                  Dietary preferences or bar note (optional)
                </label>
                <input
                  id="guest-notes"
                  type="text"
                  maxLength={240}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Medium rare, less ice, allergy note"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#09090B] border border-white/10 text-zinc-100 placeholder:text-zinc-500 rounded-lg focus:outline-none focus:border-[#C9A461]"
                />
              </div>
            </div>

            <div className="px-6 py-5 bg-[#0C0C0F] border-t border-white/[0.08] space-y-4">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-zinc-400">Order Subtotal</span>
                <span className="font-mono text-xl font-bold text-[#DEC086] tabular-nums">
                  {formatINR(cartTotal)}
                </span>
              </div>
              <button
                type="button"
                disabled={submitting || cartEntries.length === 0}
                onClick={handlePlaceOrder}
                className="w-full py-3 px-4 text-sm font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                {submitting ? 'Sending to Kitchen...' : `Place Order · ${formatINR(cartTotal)}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
