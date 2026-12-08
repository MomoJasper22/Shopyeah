import {
  supabase,
  getAccessToken,
  uploadSiteAsset,
  formatPeso,
  escapeHtml,
  showToast,
  type ProductRow,
  type OrderRow,
  type LandingContentRow,
  type Profile,
} from '../src/supabase';
import { initMobileRedirect, requireAdmin, signOutUser, getAuthPageUrl, isMobilePath } from '../src/auth';

let currentAdminProfile: Profile | null = null;
let adminProducts: ProductRow[] = [];
let adminOrders: OrderRow[] = [];
let cmsRows: LandingContentRow[] = [];

const CMS_SECTION_LABELS: Record<string, string> = {
  announcement: 'Announcement Bar',
  hero: 'Hero Banner Copy & Buttons',
  hero_card: 'Hero Featured Product Card',
  featured: 'Best Sellers Heading',
  discovery: 'Brand Discovery & About CTA',
  footer: 'Footer Copy',
};

function renderAdminIdentity(profile: Profile): void {
  const nameEl = document.getElementById('admin-sidebar-name');
  const emailEl = document.getElementById('admin-sidebar-email');
  const avatarEl = document.getElementById('admin-sidebar-avatar');
  const display = profile.full_name || profile.email.split('@')[0];
  const initials = display
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (nameEl) nameEl.textContent = display;
  if (emailEl) emailEl.textContent = profile.email;
  if (avatarEl) {
    avatarEl.innerHTML = profile.avatar_url
      ? `<img src="${escapeHtml(profile.avatar_url)}" alt="${escapeHtml(display)}">`
      : escapeHtml(initials || 'AD');
  }
}

/* ==========================================================================
   Admin Dashboard: Overview Stats, Products CRUD & Orders Management
   ========================================================================== */

async function loadDashboardData(): Promise<void> {
  const token = await getAccessToken();

  const [productsRes, apiRes] = await Promise.all([
    supabase.from('products').select('*').order('id', { ascending: true }),
    token
      ? fetch('/api/admin-actions', { headers: { Authorization: `Bearer ${token}` } }).catch(() => null)
      : Promise.resolve(null),
  ]);

  adminProducts = (productsRes.data || []) as ProductRow[];

  if (apiRes && apiRes.ok) {
    const json = (await apiRes.json()) as {
      stats: { totalProducts: number; totalOrders: number; paidRevenue: number; pendingOrders: number };
      orders: OrderRow[];
    };
    adminOrders = json.orders || [];
    updateStatsUI(json.stats);
  } else {
    const { data: ordersData } = await supabase
      .from('orders')
      .select('*, order_items(*)')
      .order('created_at', { ascending: false });
    adminOrders = (ordersData || []) as OrderRow[];
    const paidRevenue = adminOrders
      .filter((o) => o.order_status !== 'cancelled' && (o.payment_status === 'paid' || o.order_status === 'delivered'))
      .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    updateStatsUI({
      totalProducts: adminProducts.length,
      totalOrders: adminOrders.length,
      paidRevenue,
      pendingOrders: adminOrders.filter((o) => o.order_status === 'processing').length,
    });
  }

  renderProductsList();
  renderOrdersList();
}

function updateStatsUI(stats: {
  totalProducts: number;
  totalOrders: number;
  paidRevenue: number;
  pendingOrders: number;
}): void {
  const setText = (id: string, text: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('stat-total-products', String(stats.totalProducts));
  setText('stat-total-orders', String(stats.totalOrders));
  setText('stat-paid-revenue', formatPeso(stats.paidRevenue));
  setText('stat-pending-orders', String(stats.pendingOrders));
}

function renderProductsList(query = ''): void {
  const tbody = document.getElementById('admin-products-tbody');
  const mobileList = document.getElementById('admin-products-cards');
  const q = query.trim().toLowerCase();
  const filtered = q
    ? adminProducts.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          String(p.id) === q
      )
    : adminProducts;

  if (tbody) {
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--color-text-muted);padding:2rem;">No products found.</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map(
          (p) => `
          <tr>
            <td><img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="admin-thumb" /></td>
            <td>
              <strong>${escapeHtml(p.name)}</strong>
              <div style="font-size:0.75rem;color:var(--color-text-muted);">#${p.id}${p.metadata?.badge ? ` • ${escapeHtml(p.metadata.badge)}` : ''}</div>
            </td>
            <td>${escapeHtml(p.category)}</td>
            <td><strong>${formatPeso(p.price)}</strong></td>
            <td>${p.stock}</td>
            <td>
              <div class="admin-row-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-product="${p.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger-outline" data-delete-product="${p.id}">Delete</button>
              </div>
            </td>
          </tr>`
        )
        .join('');
    }
  }

  if (mobileList) {
    if (!filtered.length) {
      mobileList.innerHTML = `<p style="text-align:center;color:var(--color-text-muted);padding:1.5rem;">No products found.</p>`;
    } else {
      mobileList.innerHTML = filtered
        .map(
          (p) => `
          <article class="admin-mobile-card">
            <div class="admin-mobile-card-top">
              <img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="admin-thumb" />
              <div style="flex:1;min-width:0;">
                <div style="font-weight:700;font-size:0.9375rem;">${escapeHtml(p.name)}</div>
                <div style="font-size:0.78rem;color:var(--color-text-muted);">${escapeHtml(p.category)} • Stock: ${p.stock}</div>
                <div style="font-weight:800;color:var(--color-primary);margin-top:0.2rem;">${formatPeso(p.price)}</div>
              </div>
            </div>
            <div class="admin-mobile-card-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-product="${p.id}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger-outline" data-delete-product="${p.id}">Delete</button>
            </div>
          </article>`
        )
        .join('');
    }
  }

  document.querySelectorAll<HTMLButtonElement>('[data-edit-product]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = parseInt(btn.getAttribute('data-edit-product') || '', 10);
      const prod = adminProducts.find((p) => p.id === id);
      if (prod) openProductModal(prod);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-delete-product]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = parseInt(btn.getAttribute('data-delete-product') || '', 10);
      const prod = adminProducts.find((p) => p.id === id);
      if (!prod || !window.confirm(`Delete "${prod.name}"?`)) return;
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      showToast('Product deleted', 'success');
      await loadDashboardData();
    });
  });
}

function renderOrdersList(): void {
  const tbody = document.getElementById('admin-orders-tbody');
  const mobileList = document.getElementById('admin-orders-cards');

  const statusOptions = (current: string) =>
    ['processing', 'shipped', 'delivered', 'cancelled']
      .map(
        (st) =>
          `<option value="${st}" ${st === current ? 'selected' : ''}>${st.charAt(0).toUpperCase() + st.slice(1)}</option>`
      )
      .join('');

  if (tbody) {
    if (!adminOrders.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--color-text-muted);padding:2rem;">No orders placed yet.</td></tr>`;
    } else {
      tbody.innerHTML = adminOrders
        .map((o) => {
          const itemsSummary = (o.order_items || [])
            .map((i) => `${escapeHtml(i.product_name)} ×${i.quantity}`)
            .join(', ');
          return `
            <tr>
              <td>
                <strong>${escapeHtml(o.tracking_id)}</strong>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${new Date(o.created_at).toLocaleDateString('en-PH')}</div>
              </td>
              <td>
                <div><strong>${escapeHtml(o.customer_name)}</strong></div>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${escapeHtml(o.customer_phone)}</div>
              </td>
              <td style="max-width:240px;font-size:0.8rem;">${itemsSummary}</td>
              <td>
                <strong>${formatPeso(o.total_amount)}</strong>
                <div style="font-size:0.75rem;color:var(--color-text-muted);">${escapeHtml(o.payment_method.toUpperCase())} (${escapeHtml(o.payment_status)})</div>
              </td>
              <td>
                <select class="form-select" data-order-status="${o.id}" style="min-width:130px;padding:0.4rem 0.6rem;">
                  ${statusOptions(o.order_status)}
                </select>
              </td>
              <td>
                ${
                  o.paymongo_checkout_id && o.payment_status !== 'paid'
                    ? `<button type="button" class="btn btn-secondary btn-sm" data-sync-paymongo="${o.id}">Sync PayMongo</button>`
                    : '<span style="font-size:0.75rem;color:var(--color-text-muted);">—</span>'
                }
              </td>
            </tr>`;
        })
        .join('');
    }
  }

  if (mobileList) {
    if (!adminOrders.length) {
      mobileList.innerHTML = `<p style="text-align:center;color:var(--color-text-muted);padding:1.5rem;">No orders placed yet.</p>`;
    } else {
      mobileList.innerHTML = adminOrders
        .map(
          (o) => `
          <article class="admin-mobile-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.4rem;">
              <strong>${escapeHtml(o.tracking_id)}</strong>
              <span style="font-weight:800;color:var(--color-primary);">${formatPeso(o.total_amount)}</span>
            </div>
            <div style="font-size:0.82rem;margin-bottom:0.35rem;">${escapeHtml(o.customer_name)} • ${escapeHtml(o.payment_method.toUpperCase())} (${escapeHtml(o.payment_status)})</div>
            <div style="display:flex;gap:0.5rem;align-items:center;margin-top:0.5rem;">
              <select class="form-select" data-order-status="${o.id}" style="flex:1;padding:0.45rem 0.6rem;">
                ${statusOptions(o.order_status)}
              </select>
              ${
                o.paymongo_checkout_id && o.payment_status !== 'paid'
                  ? `<button type="button" class="btn btn-secondary btn-sm" data-sync-paymongo="${o.id}">Sync</button>`
                  : ''
              }
            </div>
          </article>`
        )
        .join('');
    }
  }

  document.querySelectorAll<HTMLSelectElement>('[data-order-status]').forEach((select) => {
    select.addEventListener('change', async () => {
      const orderId = select.getAttribute('data-order-status') || '';
      const orderStatus = select.value;
      const token = await getAccessToken();
      if (!token) return;

      const res = await fetch('/api/admin-actions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'update-order-status', orderId, orderStatus }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(err.error || 'Failed to update order status', 'error');
        return;
      }
      showToast('Order status updated!', 'success');
      await loadDashboardData();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-sync-paymongo]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const orderId = btn.getAttribute('data-sync-paymongo') || '';
      const token = await getAccessToken();
      if (!token) return;
      btn.disabled = true;
      const res = await fetch('/api/admin-actions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'sync-paymongo', orderId }),
      });
      const json = (await res.json().catch(() => ({}))) as { isPaid?: boolean; error?: string };
      btn.disabled = false;
      if (!res.ok) {
        showToast(json.error || 'Unable to sync PayMongo', 'error');
        return;
      }
      showToast(json.isPaid ? 'PayMongo confirmed PAID!' : 'Still pending on PayMongo.', 'info');
      await loadDashboardData();
    });
  });
}

function openProductModal(product: ProductRow | null): void {
  const modal = document.getElementById('admin-product-modal');
  const titleEl = document.getElementById('admin-product-modal-title');
  const form = document.getElementById('admin-product-form') as HTMLFormElement | null;
  if (!modal || !form) return;

  if (titleEl) titleEl.textContent = product ? `Edit Product #${product.id}` : 'Add New Product';

  const setVal = (id: string, value: string) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
    if (el) el.value = value;
  };

  setVal('prod-id', product ? String(product.id) : '');
  setVal('prod-name', product?.name || '');
  setVal('prod-category', product?.category || 'Smartphones');
  setVal('prod-price', product ? String(product.price) : '');
  setVal('prod-original-price', product?.metadata?.originalPrice ? String(product.metadata.originalPrice) : '');
  setVal('prod-badge', product?.metadata?.badge || '');
  setVal('prod-stock', product ? String(product.stock) : '50');
  setVal('prod-image-url', product?.image_url || '');
  setVal('prod-description', product?.description || '');
  setVal(
    'prod-options-json',
    product?.metadata?.options_config ? JSON.stringify(product.metadata.options_config, null, 2) : ''
  );

  modal.classList.add('is-active');
}

function initAdminDashboard(): void {
  const form = document.getElementById('admin-product-form') as HTMLFormElement | null;
  if (!form) return;

  const modal = document.getElementById('admin-product-modal');
  document.getElementById('admin-btn-new-product')?.addEventListener('click', () => openProductModal(null));
  document.getElementById('admin-modal-close')?.addEventListener('click', () => modal?.classList.remove('is-active'));
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('is-active');
  });

  document.getElementById('admin-product-search')?.addEventListener('input', (e) => {
    renderProductsList((e.target as HTMLInputElement).value);
  });

  // Image file upload to `site-assets`
  const fileInput = document.getElementById('prod-image-file') as HTMLInputElement | null;
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      showToast('Uploading image to site-assets…', 'info');
      const url = await uploadSiteAsset(file, 'products');
      const urlInput = document.getElementById('prod-image-url') as HTMLInputElement | null;
      if (urlInput) urlInput.value = url;
      showToast('Product image uploaded!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Image upload failed', 'error');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idStr = (document.getElementById('prod-id') as HTMLInputElement).value.trim();
    const name = (document.getElementById('prod-name') as HTMLInputElement).value.trim();
    const category = (document.getElementById('prod-category') as HTMLSelectElement).value;
    const price = Number((document.getElementById('prod-price') as HTMLInputElement).value);
    const originalPriceVal = (document.getElementById('prod-original-price') as HTMLInputElement).value.trim();
    const badge = (document.getElementById('prod-badge') as HTMLInputElement).value.trim();
    const stock = parseInt((document.getElementById('prod-stock') as HTMLInputElement).value, 10);
    const imageUrl = (document.getElementById('prod-image-url') as HTMLInputElement).value.trim();
    const description = (document.getElementById('prod-description') as HTMLTextAreaElement).value.trim();
    const optionsRaw = (document.getElementById('prod-options-json') as HTMLTextAreaElement).value.trim();

    let optionsConfig: unknown = undefined;
    if (optionsRaw) {
      try {
        optionsConfig = JSON.parse(optionsRaw);
      } catch {
        showToast('Variant Options JSON is invalid. Please fix syntax or leave blank.', 'error');
        return;
      }
    }

    const existing = idStr ? adminProducts.find((p) => p.id === parseInt(idStr, 10)) : null;
    const metadata: Record<string, unknown> = {
      ...(existing?.metadata || {}),
      originalPrice: originalPriceVal ? Number(originalPriceVal) : price,
      badge: badge || undefined,
      rating: existing?.metadata?.rating ?? 4.8,
      reviews: existing?.metadata?.reviews ?? 0,
    };
    if (optionsConfig) metadata.options_config = optionsConfig;
    else delete metadata.options_config;

    const payload = {
      name,
      category,
      price,
      stock: isNaN(stock) ? 0 : stock,
      image_url: imageUrl,
      description,
      metadata,
    };

    const { error } = idStr
      ? await supabase.from('products').update(payload).eq('id', parseInt(idStr, 10))
      : await supabase.from('products').insert(payload);

    if (error) {
      showToast(error.message, 'error');
      return;
    }

    modal?.classList.remove('is-active');
    showToast(idStr ? 'Product updated!' : 'Product created!', 'success');
    await loadDashboardData();
  });

  void loadDashboardData();
}

/* ==========================================================================
   WordPress-Style Visual Landing Page CMS Editor (edit-page.html)
   ========================================================================== */

function pushLivePreviewPatch(key: string, value: string, contentType: string): void {
  const frame = document.getElementById('cms-preview-frame') as HTMLIFrameElement | null;
  const doc = frame?.contentDocument;
  if (!doc) return;

  if (contentType === 'image') {
    doc.querySelectorAll<HTMLImageElement>(`[data-cms-img="${key}"]`).forEach((img) => {
      img.src = value;
    });
    return;
  }

  if (key === 'hero_product_id') {
    const heroBtn = doc.getElementById('hero-view-deal-btn');
    if (heroBtn && value) heroBtn.setAttribute('data-open-product', value);
    return;
  }

  doc.querySelectorAll<HTMLElement>(`[data-cms-key="${key}"]`).forEach((el) => {
    if (key === 'promo_text') {
      el.innerHTML = `<svg class="announcement-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L3 14h8l-1 8 11-12h-8l1-8z" /></svg>${escapeHtml(value).replace(/SHOPYEAH100/g, '<strong>SHOPYEAH100</strong>')}`;
    } else if (key === 'hero_title') {
      el.innerHTML = escapeHtml(value).replace(/SHOPYEAH/g, '<span>SHOPYEAH</span>');
    } else {
      el.textContent = value;
    }
  });
}

async function initCmsEditorPage(): Promise<void> {
  const container = document.getElementById('cms-sections-container');
  if (!container) return;

  const { data, error } = await supabase
    .from('landing_page_content')
    .select('*')
    .order('section', { ascending: true });

  if (error) {
    showToast('Failed to load CMS content: ' + error.message, 'error');
    return;
  }

  cmsRows = (data || []) as LandingContentRow[];
  const grouped = new Map<string, LandingContentRow[]>();
  for (const row of cmsRows) {
    const list = grouped.get(row.section) || [];
    list.push(row);
    grouped.set(row.section, list);
  }

  container.innerHTML = Array.from(grouped.entries())
    .map(([section, rows]) => {
      const fieldsHtml = rows
        .map((row) => {
          if (row.content_type === 'textarea') {
            return `
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" for="cms-${escapeHtml(row.key)}">${escapeHtml(row.label || row.key)}</label>
                <textarea id="cms-${escapeHtml(row.key)}" class="form-textarea" rows="3" data-cms-input="${escapeHtml(row.key)}" data-cms-type="textarea">${escapeHtml(row.value)}</textarea>
              </div>`;
          }
          if (row.content_type === 'image') {
            return `
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label" for="cms-${escapeHtml(row.key)}">${escapeHtml(row.label || row.key)}</label>
                <div class="cms-image-row">
                  <input type="url" id="cms-${escapeHtml(row.key)}" class="form-input" style="flex:1;" value="${escapeHtml(row.value)}" data-cms-input="${escapeHtml(row.key)}" data-cms-type="image" />
                  <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                    Upload
                    <input type="file" accept="image/*" hidden data-cms-upload="${escapeHtml(row.key)}" />
                  </label>
                </div>
              </div>`;
          }
          return `
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="cms-${escapeHtml(row.key)}">${escapeHtml(row.label || row.key)}</label>
              <input type="text" id="cms-${escapeHtml(row.key)}" class="form-input" value="${escapeHtml(row.value)}" data-cms-input="${escapeHtml(row.key)}" data-cms-type="text" />
            </div>`;
        })
        .join('');

      return `
        <section class="cms-section-group">
          <h3 class="cms-section-heading">${escapeHtml(CMS_SECTION_LABELS[section] || section)}</h3>
          ${fieldsHtml}
        </section>`;
    })
    .join('');

  container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-cms-input]').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.getAttribute('data-cms-input') || '';
      const type = input.getAttribute('data-cms-type') || 'text';
      pushLivePreviewPatch(key, input.value, type);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-cms-upload]').forEach((fileInput) => {
    fileInput.addEventListener('change', async () => {
      const key = fileInput.getAttribute('data-cms-upload') || '';
      const file = fileInput.files?.[0];
      if (!file || !key) return;
      try {
        showToast('Uploading banner image…', 'info');
        const url = await uploadSiteAsset(file, 'cms');
        const textInput = document.getElementById(`cms-${key}`) as HTMLInputElement | null;
        if (textInput) {
          textInput.value = url;
          pushLivePreviewPatch(key, url, 'image');
        }
        showToast('Image uploaded! Click Publish to save.', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
      }
    });
  });

  // Mobile CMS Edit / Preview toggle
  document.querySelectorAll<HTMLButtonElement>('[data-cms-view-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-cms-view-toggle');
      const controls = document.querySelector<HTMLElement>('.cms-controls-pane');
      const preview = document.querySelector<HTMLElement>('.cms-preview-pane');
      document.querySelectorAll('[data-cms-view-toggle]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (controls && preview) {
        controls.hidden = mode === 'preview';
        preview.hidden = mode !== 'preview';
      }
    });
  });

  const publishBtn = document.getElementById('cms-publish-btn') as HTMLButtonElement | null;
  publishBtn?.addEventListener('click', async () => {
    const updates: Array<{ key: string; section: string; label: string; content_type: string; value: string }> = [];
    container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-cms-input]').forEach((input) => {
      const key = input.getAttribute('data-cms-input') || '';
      const existing = cmsRows.find((r) => r.key === key);
      if (existing) {
        updates.push({
          key,
          section: existing.section,
          label: existing.label,
          content_type: existing.content_type,
          value: input.value,
        });
      }
    });

    publishBtn.disabled = true;
    publishBtn.textContent = 'Publishing…';

    const { error: upsertErr } = await supabase
      .from('landing_page_content')
      .upsert(updates, { onConflict: 'key' });

    publishBtn.disabled = false;
    publishBtn.textContent = 'Publish / Save Changes';

    if (upsertErr) {
      showToast(upsertErr.message, 'error');
      return;
    }

    const frame = document.getElementById('cms-preview-frame') as HTMLIFrameElement | null;
    if (frame?.contentWindow) frame.contentWindow.location.reload();
    showToast('Landing page changes published live!', 'success');
  });
}

/* ==========================================================================
   Admin Profile & Settings (admin/profile.html & admin/mobile/profile.html)
   ========================================================================== */

function initAdminProfilePage(profile: Profile): void {
  const form = document.getElementById('admin-profile-form') as HTMLFormElement | null;
  if (!form) return;

  const nameInput = document.getElementById('admin-prof-name') as HTMLInputElement;
  const phoneInput = document.getElementById('admin-prof-phone') as HTMLInputElement;
  const emailInput = document.getElementById('admin-prof-email') as HTMLInputElement;
  const avatarInput = document.getElementById('admin-prof-avatar-url') as HTMLInputElement;
  const avatarPreview = document.getElementById('admin-prof-avatar-preview');

  nameInput.value = profile.full_name || '';
  phoneInput.value = profile.phone || '';
  emailInput.value = profile.email || '';
  avatarInput.value = profile.avatar_url || '';

  const renderPreview = (url: string, name: string) => {
    if (!avatarPreview) return;
    const initials = (name || 'AD')
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    avatarPreview.innerHTML = url
      ? `<img src="${escapeHtml(url)}" alt="Admin Avatar">`
      : escapeHtml(initials);
  };
  renderPreview(profile.avatar_url, profile.full_name);

  document.getElementById('admin-prof-avatar-file')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      showToast('Uploading profile photo…', 'info');
      const url = await uploadSiteAsset(file, 'avatars');
      avatarInput.value = url;
      renderPreview(url, nameInput.value);
      showToast('Avatar uploaded! Save profile to apply.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { data: updated, error } = await supabase
      .from('profiles')
      .update({
        full_name: nameInput.value.trim(),
        phone: phoneInput.value.trim(),
        avatar_url: avatarInput.value.trim(),
      })
      .eq('id', profile.id)
      .select('*')
      .single();

    if (error) {
      showToast(error.message, 'error');
      return;
    }
    if (updated) {
      currentAdminProfile = updated as Profile;
      renderAdminIdentity(currentAdminProfile);
    }
    showToast('Admin profile updated!', 'success');
  });

  document.getElementById('admin-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPwd = (document.getElementById('admin-pwd-current') as HTMLInputElement).value;
    const newPwd = (document.getElementById('admin-pwd-new') as HTMLInputElement).value;

    if (!currentPwd || newPwd.length < 8) {
      showToast('Enter current password and a new password (8+ chars).', 'error');
      return;
    }

    const { error: verifyErr } = await supabase.auth.signInWithPassword({
      email: profile.email,
      password: currentPwd,
    });
    if (verifyErr) {
      showToast('Current password is incorrect.', 'error');
      return;
    }

    const { error: updateErr } = await supabase.auth.updateUser({ password: newPwd });
    if (updateErr) {
      showToast(updateErr.message, 'error');
      return;
    }
    (document.getElementById('admin-pwd-current') as HTMLInputElement).value = '';
    (document.getElementById('admin-pwd-new') as HTMLInputElement).value = '';
    showToast('Password updated!', 'success');
  });
}

/* ==========================================================================
   Admin Bootstrapper
   ========================================================================== */

async function initAdminApp(): Promise<void> {
  if (initMobileRedirect()) return;

  const profile = await requireAdmin();
  if (!profile) return;

  currentAdminProfile = profile;
  document.body.classList.remove('admin-loading');
  renderAdminIdentity(profile);

  document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
    await signOutUser();
    window.location.href = getAuthPageUrl();
  });

  // Mobile bottom tabs or store view link adaptation
  const storeLink = document.getElementById('admin-view-store-link') as HTMLAnchorElement | null;
  if (storeLink && isMobilePath()) {
    storeLink.href = '/mobile/index.html';
  }

  initAdminDashboard();
  await initCmsEditorPage();
  initAdminProfilePage(profile);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => void initAdminApp());
  } else {
    void initAdminApp();
  }
}
