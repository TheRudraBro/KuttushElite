import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Badge, PriceTag } from '@/components/ui/misc';
import { SafeImg } from '@/components/common/SafeImg';
import { useUIStore } from '@/store/ui';
import { useCatalogStore } from '@/store/catalog';
import { useCartStore, type NewCartItem } from '@/store/cart';
import { basePrice, breakdown } from '@/lib/pricing';
import { orderedSizes } from '@/lib/filters';
import { customizeSchema, type CustomizeValues } from '@/lib/validation';
import { EDITION_LABEL, KIT_LABEL, SLEEVE_LABEL } from '@/lib/constants';
import { cn, errMessage, formatBDT } from '@/lib/utils';
import type { CartItem, NameNumber, Product } from '@/lib/types';

const toNameNumber = (v: Pick<CustomizeValues, 'mode' | 'importedId' | 'customName' | 'customNumber'>): NameNumber =>
  v.mode === 'imported' ? { mode: 'imported', id: v.importedId ?? '' }
  : v.mode === 'custom' ? { mode: 'custom', name: (v.customName ?? '').trim(), number: (v.customNumber ?? '').trim() }
  : { mode: 'none' };

const optionCard = (on: boolean, disabled = false) =>
  cn('rounded-lg border p-3 text-left transition-colors', on ? 'border-foreground bg-secondary ring-1 ring-foreground' : 'border-border hover:border-foreground/50', disabled && 'cursor-not-allowed opacity-40 hover:border-border');

export function CustomizeModal() {
  const { customize, closeCustomize } = useUIStore();
  const products = useCatalogStore((s) => s.products);
  const cartItems = useCartStore((s) => s.items);
  const product = customize ? products.find((p) => p.id === customize.productId) : undefined;
  const editItem = customize?.editLineId ? cartItems.find((i) => i.lineId === customize.editLineId) : undefined;
  return (
    <Dialog open={!!customize && !!product} onOpenChange={(o) => !o && closeCustomize()}>
      <DialogContent className="max-h-[92dvh] max-w-5xl overflow-y-auto p-0">
        {product && <Configurator key={`${product.id}:${editItem?.lineId ?? 'new'}`} product={product} editItem={editItem} onClose={closeCustomize} />}
      </DialogContent>
    </Dialog>
  );
}

function Configurator({ product, editItem, onClose }: { product: Product; editItem?: CartItem; onClose: () => void }) {
  const { settings, players, patches } = useCatalogStore();
  const cart = useCartStore();
  const nav = useNavigate();
  const [img, setImg] = useState(0);
  const [busy, setBusy] = useState(false);
  const sizes = orderedSizes(product, settings);

  const form = useForm<CustomizeValues>({
    resolver: zodResolver(customizeSchema),
    mode: 'onChange',
    defaultValues: {
      sleeve: editItem?.sleeve ?? product.sleeveOptions[0] ?? 'half',
      size: editItem?.size ?? '',
      mode: editItem?.nameNumber.mode ?? 'none',
      importedId: editItem?.nameNumber.mode === 'imported' ? editItem.nameNumber.id : '',
      customName: editItem?.nameNumber.mode === 'custom' ? editItem.nameNumber.name : '',
      customNumber: editItem?.nameNumber.mode === 'custom' ? editItem.nameNumber.number : '',
      patchIds: editItem?.patchIds ?? [],
      quantity: editItem?.quantity ?? 1,
    },
  });
  const v = form.watch();
  const errors = form.formState.errors;
  const nameNumber = toNameNumber(v);
  const bd = useMemo(() => breakdown(product, settings, players, patches, { sleeve: v.sleeve, nameNumber, patchIds: v.patchIds }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [product, settings, players, patches, v.sleeve, v.mode, v.importedId, v.customName, v.customNumber, v.patchIds]);
  const stock = v.size ? product.sizesAndStock[v.size] ?? 0 : 0;
  const maxQty = Math.max(1, Math.min(10, stock || 10));

  const submit = form.handleSubmit(
    async (vals) => {
      const item: NewCartItem = {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        image: product.images[0] ?? '',
        edition: product.edition,
        sleeve: vals.sleeve,
        size: vals.size,
        quantity: vals.quantity,
        nameNumber: toNameNumber(vals),
        patchIds: vals.patchIds,
      };

      const others = cart.items
        .filter((i) => i.productId === product.id && i.size === vals.size && i.lineId !== editItem?.lineId)
        .reduce((a, i) => a + i.quantity, 0);
      const available = product.sizesAndStock[vals.size] ?? 0;

      if (others + vals.quantity > available) {
        toast.error(
          available <= 0
            ? `Size ${vals.size} is sold out.`
            : `Only ${available} left in size ${vals.size}${others ? ` (${others} already in your cart)` : ''}.`
        );
        return;
      }

      setBusy(true);
      try {
        if (editItem) await cart.replace(editItem.lineId, item);
        else await cart.add(item);
        toast.success(editItem ? 'Cart updated' : 'Added to cart', {
          action: { label: 'View cart', onClick: () => nav('/cart') },
        });
        onClose();
      } catch (e) {
        toast.error(errMessage(e));
      } finally {
        setBusy(false);
      }
    },
    (formErrors) => {
      if (formErrors.size) {
        document.getElementById('size-h')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast.error('Please choose a size first.');
      } else if (formErrors.importedId) {
        toast.error(formErrors.importedId.message || 'Please select a player.');
      } else if (formErrors.customName || formErrors.customNumber) {
        toast.error('Please check your custom name and number.');
      }
    }
  );

  const total = bd.unit * v.quantity;
  const pl = v.mode === 'imported' ? players.find((x) => x.id === v.importedId) : undefined;
  const preview = v.mode === 'custom' ? { name: v.customName ?? '', number: v.customNumber ?? '' } : pl ? { name: pl.playerName, number: pl.playerNumber } : null;
  const sleeveInfo = (s: 'half' | 'full') => basePrice(product, settings, s);

  return (
    <form onSubmit={submit} className="grid md:grid-cols-[1fr_1.05fr]" noValidate>
      {/* Gallery */}
      <div className="bg-secondary p-3.5 md:sticky md:top-0 md:h-[min(92vh,820px)] md:p-6">
        <div className="h-56 overflow-hidden rounded-media bg-background sm:h-72 md:aspect-auto md:h-[calc(100%-5.5rem)]">
          <SafeImg src={product.images[img]} alt={product.name} loading="eager" className="h-full w-full object-contain" />
        </div>
        {product.images.length > 1 && (
          <div className="mt-2.5 flex gap-2 overflow-x-auto md:mt-3">
            {product.images.map((src, i) => (
              <button type="button" key={src} onClick={() => setImg(i)} aria-label={`Show image ${i + 1}`} aria-current={i === img}
                className={cn('h-14 w-12 shrink-0 overflow-hidden rounded-media border-2 bg-background md:h-16 md:w-14', i === img ? 'border-foreground' : 'border-transparent')}>
                <SafeImg src={src} className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Options */}
      <div className="flex flex-col">
        <div className="flex-1 space-y-6 p-4 sm:p-6 md:space-y-7 md:p-8">
          <div className="pr-8">
            <p className="text-sm font-semibold text-muted-foreground">{product.clubOrCountry}</p>
            <DialogTitle className="mt-1 text-xl leading-tight sm:text-3xl">{product.name}</DialogTitle>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 sm:gap-2">
              <Badge>{EDITION_LABEL[product.edition]}</Badge><Badge>{KIT_LABEL[product.kitType]} kit</Badge><Badge>Season {product.season}</Badge>
            </div>
            <Link to={`/product/${product.slug}`} onClick={onClose} className="mt-2.5 inline-block text-sm font-medium underline underline-offset-4">View full details and reviews</Link>
          </div>

          {/* Sleeve */}
          <section aria-labelledby="sleeve-h">
            <h3 id="sleeve-h" className="mb-2.5 text-sm font-bold">Sleeve</h3>
            <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-labelledby="sleeve-h">
              {(['half', 'full'] as const).filter((s) => product.sleeveOptions.includes(s)).map((s) => {
                const { list, price } = sleeveInfo(s);
                return (
                  <button type="button" key={s} role="radio" aria-checked={v.sleeve === s} onClick={() => form.setValue('sleeve', s, { shouldValidate: true })} className={optionCard(v.sleeve === s)}>
                    <span className="block text-sm font-semibold">{SLEEVE_LABEL[s]}</span>
                    <PriceTag price={price} list={list} size="sm" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* Size */}
          <section aria-labelledby="size-h">
            <div className="mb-2.5 flex items-baseline justify-between">
              <h3 id="size-h" className="text-sm font-bold">
                Size <span className="text-danger">*</span>
              </h3>
              {errors.size ? (
                <span role="alert" className="text-xs font-semibold text-danger">Choose a size to continue</span>
              ) : !v.size ? (
                <span className="text-xs text-muted-foreground">Select a size</span>
              ) : (
                <span className="text-xs font-semibold text-foreground">Selected: {v.size}</span>
              )}
            </div>
            <div
              className={cn(
                'grid grid-cols-5 gap-1.5 rounded-lg sm:gap-2',
                errors.size && 'p-1.5 ring-1 ring-danger/60'
              )}
              role="radiogroup"
              aria-labelledby="size-h"
            >
              {sizes.map((s) => {
                const n = product.sizesAndStock[s] ?? 0;
                return (
                  <button type="button" key={s} role="radio" aria-checked={v.size === s} disabled={n <= 0} onClick={() => { form.setValue('size', s, { shouldValidate: true }); if (v.quantity > n) form.setValue('quantity', Math.max(1, n)); }}
                    className={cn(optionCard(v.size === s, n <= 0), 'px-1 py-2 text-center sm:py-2.5')} aria-label={`Size ${s}, ${n <= 0 ? 'sold out' : `${n} in stock`}`}>
                    <span className={cn('block text-sm font-bold', n <= 0 && 'line-through')}>{s}</span>
                    <span className={cn('block text-[10px] sm:text-[11px]', n > 0 && n <= 3 ? 'font-semibold text-warning' : 'text-muted-foreground')}>{n <= 0 ? 'Sold out' : n <= 3 ? `${n} left` : `${n} stock`}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Name & number */}
          <section aria-labelledby="nn-h">
            <h3 id="nn-h" className="mb-2.5 text-sm font-bold">Name and number</h3>
            <div className="space-y-2" role="radiogroup" aria-labelledby="nn-h">
              {([
                { m: 'none', t: 'No name and number', d: 'Plain back', p: 'Free' },
                { m: 'imported', t: 'Imported player name and number', d: 'Pick a player print', p: players.length ? `From ${formatBDT(Math.min(...players.map((x) => x.price)))}` : 'Unavailable' },
                { m: 'custom', t: 'Custom name and number', d: 'Print your own', p: formatBDT(settings.customNameNumberPrice) },
              ] as const).map((o) => (
                <button type="button" key={o.m} role="radio" aria-checked={v.mode === o.m} disabled={o.m === 'imported' && !players.length}
                  onClick={() => form.setValue('mode', o.m, { shouldValidate: true })} className={cn(optionCard(v.mode === o.m, o.m === 'imported' && !players.length), 'flex w-full items-center justify-between gap-3')}>
                  <span><span className="block text-sm font-semibold">{o.t}</span><span className="block text-xs text-muted-foreground">{o.d}</span></span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{o.p}</span>
                </button>
              ))}
            </div>

            {v.mode === 'imported' && (
              <div className="mt-3">
                <div className="grid grid-cols-2 gap-2">
                  {players.map((pl) => {
                    const featured = pl.teams?.includes(product.clubOrCountry);
                    return (
                      <button type="button" key={pl.id} role="radio" aria-checked={v.importedId === pl.id} onClick={() => form.setValue('importedId', pl.id, { shouldValidate: true })} className={optionCard(v.importedId === pl.id)}>
                        <span className="block text-sm font-semibold">{pl.playerName} {pl.playerNumber}</span>
                        <span className="flex items-center justify-between text-xs text-muted-foreground"><span>{featured ? 'Matches this team' : formatBDT(pl.price)}</span>{featured && <span className="font-semibold text-foreground">{formatBDT(pl.price)}</span>}</span>
                      </button>
                    );
                  })}
                </div>
                {errors.importedId && <p role="alert" className="mt-1.5 text-xs font-medium text-danger">{errors.importedId.message}</p>}
              </div>
            )}

            {v.mode === 'custom' && (
              <div className="mt-3 grid grid-cols-[1fr_96px] gap-3">
                <div>
                  <label htmlFor="cn" className="mb-1.5 block text-xs font-semibold">Name</label>
                  <Controller control={form.control} name="customName" render={({ field }) => (
                    <Input id="cn" {...field} value={field.value ?? ''} maxLength={12} placeholder="e.g. SAKIB" autoComplete="off" aria-invalid={!!errors.customName} className="uppercase" />
                  )} />
                  {errors.customName && <p role="alert" className="mt-1.5 text-xs font-medium text-danger">{errors.customName.message}</p>}
                </div>
                <div>
                  <label htmlFor="cnum" className="mb-1.5 block text-xs font-semibold">Number</label>
                  <Controller control={form.control} name="customNumber" render={({ field }) => (
                    <Input id="cnum" {...field} value={field.value ?? ''} inputMode="numeric" maxLength={2} placeholder="10" autoComplete="off" aria-invalid={!!errors.customNumber}
                      onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))} />
                  )} />
                  {errors.customNumber && <p role="alert" className="mt-1.5 text-xs font-medium text-danger">{errors.customNumber.message}</p>}
                </div>
              </div>
            )}
            {preview && (
              <div className="mt-3 rounded-lg bg-foreground px-4 py-3 text-center text-background" aria-hidden>
                <p className="display text-lg">{preview.name.toUpperCase() || 'NAME'}</p>
                <p className="display-wide text-5xl">{preview.number || '00'}</p>
              </div>
            )}
          </section>

          {/* Patches */}
          {patches.length > 0 && (
            <section aria-labelledby="patch-h">
              <h3 id="patch-h" className="mb-1 text-sm font-bold">Patches</h3>
              <p className="mb-3 text-xs text-muted-foreground">Choose as many as you like.</p>
              <div className="space-y-2">
                {patches.map((pa) => {
                  const on = v.patchIds.includes(pa.id);
                  return (
                    <label key={pa.id} className={cn(optionCard(on), 'flex cursor-pointer items-center gap-3')}>
                      <input type="checkbox" className="peer sr-only" checked={on}
                        onChange={() => form.setValue('patchIds', on ? v.patchIds.filter((x) => x !== pa.id) : [...v.patchIds, pa.id], { shouldValidate: true })} />
                      <SafeImg src={pa.image} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                      <span className="min-w-0 flex-1 text-sm font-semibold">{pa.name}</span>
                      <span className="text-sm tabular-nums text-muted-foreground">+{formatBDT(pa.price)}</span>
                      <span className={cn('flex h-5 w-5 items-center justify-center rounded border', on ? 'border-foreground bg-foreground text-background' : 'border-border')} aria-hidden>{on && <Check className="h-3.5 w-3.5" />}</span>
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {/* Quantity */}
          <section aria-labelledby="qty-h" className="flex items-center justify-between">
            <h3 id="qty-h" className="text-sm font-bold">Quantity</h3>
            <div className="inline-flex items-center rounded-full border border-border">
              <button type="button" aria-label="Decrease quantity" className="flex h-10 w-10 items-center justify-center disabled:opacity-40" disabled={v.quantity <= 1} onClick={() => form.setValue('quantity', v.quantity - 1)}><Minus className="h-4 w-4" /></button>
              <output aria-live="polite" className="w-8 text-center text-sm font-semibold tabular-nums">{v.quantity}</output>
              <button type="button" aria-label="Increase quantity" className="flex h-10 w-10 items-center justify-center disabled:opacity-40" disabled={v.quantity >= maxQty} onClick={() => form.setValue('quantity', v.quantity + 1)}><Plus className="h-4 w-4" /></button>
            </div>
          </section>
        </div>

        {/* Live price + CTA */}
        <div className="sticky bottom-0 z-10 border-t border-border bg-background p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-5 md:px-8">
          <dl className="mb-3 space-y-1 text-sm" aria-live="polite">
            {bd.lines.map((l, i) => (
              <div key={`${l.label}-${i}`} className="flex justify-between gap-4"><dt className="text-muted-foreground">{l.label}</dt><dd className="tabular-nums">{formatBDT(l.amount)}</dd></div>
            ))}
            {v.quantity > 1 && <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Per jersey x {v.quantity}</dt><dd className="tabular-nums">{formatBDT(bd.unit)}</dd></div>}
            <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-bold"><dt>Total</dt><dd className="tabular-nums">{formatBDT(total)}</dd></div>
          </dl>
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!bd.valid}>
            {editItem ? 'Update cart item' : 'Add to cart'}
          </Button>
        </div>
      </div>
    </form>
  );
}