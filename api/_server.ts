import { createClient } from '@supabase/supabase-js';

export interface VariantCombination {
  options: Record<string, string>;
  price?: number;
  stock?: number;
  image_url?: string;
  description?: string;
}

export interface ProductOptionsMetadata {
  max_cart_qty?: number | null;
  max_buy_qty?: number | null;
  options_config?: {
    title?: string;
    groups?: Array<{
      name: string;
      kind?: 'color' | 'chip';
      values: Array<{
        label: string;
        delta?: number;
        default?: boolean;
        image_url?: string;
        description?: string;
        stock?: number;
      }>;
    }>;
    variants?: VariantCombination[];
  };
}

export function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL || '';
  const secretKey = process.env.SUPABASE_SECRET_KEY || '';
  if (!url || !secretKey) {
    throw new Error('Server Supabase configuration is missing.');
  }
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function findMatchingVariantCombination(
  variants: VariantCombination[] | undefined,
  selectedOptions: Record<string, string>
): VariantCombination | undefined {
  if (!Array.isArray(variants) || !variants.length) return undefined;
  return variants.find((combo) => {
    const entries = Object.entries(combo.options || {});
    if (!entries.length) return false;
    return entries.every(
      ([k, v]) =>
        (selectedOptions[k] ?? selectedOptions[k.trim()] ?? '').trim() ===
        String(v ?? '').trim()
    );
  });
}

export async function decrementOrderStock(
  supabaseAdmin: ReturnType<typeof getSupabaseAdmin>,
  items: Array<{ product_id: number | null; quantity: number; variant_label?: string | null }>
): Promise<void> {
  for (const item of items) {
    if (!item.product_id) continue;
    const { data: prod } = await supabaseAdmin
      .from('products')
      .select('stock, metadata')
      .eq('id', item.product_id)
      .single();
    if (!prod || typeof prod.stock !== 'number') continue;

    let nextStock = Math.max(0, prod.stock - item.quantity);
    let metadataChanged = false;
    const metadata = (
      prod.metadata && typeof prod.metadata === 'object'
        ? structuredClone(prod.metadata)
        : null
    ) as ProductOptionsMetadata | null;
    const config = metadata?.options_config;
    const labels = (item.variant_label || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (config && labels.length) {
      const groups = config.groups || [];
      const selectedOptions: Record<string, string> = {};
      groups.forEach((group, idx) => {
        const byOrder = labels[idx];
        const match =
          group.values.find((v) => v.label.trim() === byOrder) ||
          group.values.find((v) => labels.includes(v.label.trim()));
        if (match) {
          selectedOptions[group.name] = match.label;
          if (typeof match.stock === 'number' && Number.isFinite(match.stock)) {
            match.stock = Math.max(0, match.stock - item.quantity);
            metadataChanged = true;
          }
        }
      });

      const combo = findMatchingVariantCombination(config.variants, selectedOptions);
      if (combo && typeof combo.stock === 'number' && Number.isFinite(combo.stock)) {
        combo.stock = Math.max(0, combo.stock - item.quantity);
        metadataChanged = true;
        const allComboStocks = (config.variants || []).filter(
          (v) => typeof v.stock === 'number' && Number.isFinite(v.stock)
        );
        if (allComboStocks.length === (config.variants || []).length && allComboStocks.length > 0) {
          nextStock = allComboStocks.reduce((sum, v) => sum + Math.max(0, Number(v.stock || 0)), 0);
        }
      }
    }

    const updatePayload: { stock: number; metadata?: ProductOptionsMetadata } = { stock: nextStock };
    if (metadataChanged && metadata) {
      updatePayload.metadata = metadata;
    }
    await supabaseAdmin.from('products').update(updatePayload).eq('id', item.product_id);
  }
}
