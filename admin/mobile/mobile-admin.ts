import { routeByDevice } from '../../shared/device-router';
import {
  escapeHtml,
  fetchAllProductsAdmin,
  fetchSiteContentMap,
  formatPeso,
  getAccessToken,
  requireAdmin,
  showToast,
  signOutUser,
  supabase,
  uploadPublicMedia,
  upsertSiteContent,
} from '../../shared/supabase';
import type {
  Order,
  OrderStatus,
  PaymentStatus,
  Product,
  SiteContentSection,
  UserProfile,
  UserRole,
} from '../../shared/types';

routeByDevice();

let adminProfile: UserProfile | null = null;
let products: Product[] = [];
let orders: Order[] = [];
let users: UserProfile[] = [];
let cmsMap: Record<string, SiteContentSection> = {};

const SECTION_LABELS: Record<string, string> = {
  announcement_bar: 'Announcement Bar',
  hero_banner: 'Hero Banner',
  hero_featured: 'Hero Featured Card',
  trust_strip: 'Trust Strip',
  brand_discovery: 'Brand Discovery CTA',
  about_story: 'About Us Story',
  contact_info: 'Contact Details',
};

async function callAdminApi<T>(payload: Record<string, unknown>): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new Error('Missing admin session');
  const res = await fetch('/api/admin-actions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Admin request failed');
  return data;
}

async function initMobileDashboard(): Promise<void> {
  if (!document.getElementById('ma-dashboard-root')) return;

  const tabs = document.querySelectorAll('.ma-tab-btn');
  const panels = document.querySelectorAll('.ma-tab-panel');
  tabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab');
      tabs.forEach((b) => b.classList.toggle('active', b === btn));
      panels.forEach((p) => {
        (p as HTMLElement).hidden = p.id !== `ma-panel-${target}`;
      });
    });
  });

  await reloadData();
  bindMobileProductSheet();
}

async function reloadData(): Promise<void> {
  try {
    const [p, o, u] = await Promise.all([
      fetchAllProductsAdmin(),
      callAdminApi<{ orders: Order[] }>({ action: 'list_orders' }),
      callAdminApi<{ users: UserProfile[] }>({ action: 'list_users' }),
    ]);
    products = p;
    orders = o.orders;
    users = u.users;
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed loading data', 'error');
  }

  const paidRevenue = orders
    .filter((o) => o.payment_status === 'paid')
    .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

  const set = (id: string, text: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  set('ma-kpi-products', String(products.length));
  set('ma-kpi-orders', String(orders.length));
  set('ma-kpi-revenue', formatPeso(paidRevenue));
  set('ma-kpi-users', String(users.length));

  renderMobileProducts();
  renderMobileOrders();
  renderMobileUsers();
}

function renderMobileProducts(): void {
  const wrap = document.getElementById('ma-products-list');
  if (!wrap) return;
  wrap.innerHTML = products
    .map(
      (p) => `
      <div class="ma-card">
        <div style="display:flex; gap:0.75rem; align-items:center;">
          <img src="${escapeHtml(p.image_url)}" alt="" style="width:56px; height:56px; border-radius:8px; object-fit:cover;" />
          <div style="flex:1; min-width:0;">
            <strong style="font-size:0.92rem;">${escapeHtml(p.name)}</strong>
            <div style="font-size:0.78rem; color:var(--ma-muted);">${escapeHtml(p.category)} • ${formatPeso(p.price)} • Stock: ${p.stock}</div>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.5rem;">
          <button type="button" class="ma-btn ma-btn-secondary ma-btn-sm ma-edit-prod" data-id="${p.id}">Edit</button>
          <button type="button" class="ma-btn ma-btn-danger ma-btn-sm ma-del-prod" data-id="${p.id}">Delete</button>
        </div>
      </div>`
    )
    .join('');

  wrap.querySelectorAll('.ma-edit-prod').forEach((b) =>
    b.addEventListener('click', () => {
      const prod = products.find((x) => x.id === Number(b.getAttribute('data-id')));
      if (prod) openMobileProductSheet(prod);
    })
  );

  wrap.querySelectorAll('.ma-del-prod').forEach((b) =>
    b.addEventListener('click', async () => {
      const id = Number(b.getAttribute('data-id'));
      if (!window.confirm(`Delete product #${id}?`)) return;
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) showToast(error.message, 'error');
      else {
        showToast('Deleted!', 'success');
        await reloadData();
      }
    })
  );
}

function bindMobileProductSheet(): void {
  const sheet = document.getElementById('ma-product-sheet');
  const form = document.getElementById('ma-product-form') as HTMLFormElement | null;
  const fileInput = document.getElementById('ma-prod-file') as HTMLInputElement | null;

  document.getElementById('ma-btn-new-prod')?.addEventListener('click', () => openMobileProductSheet(null));
  document.getElementById('ma-close-sheet')?.addEventListener('click', () =>
    sheet?.classList.remove('is-active')
  );

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const url = await uploadPublicMedia('product-images', file, 'products');
      (document.getElementById('ma-prod-img') as HTMLInputElement).value = url;
      showToast('Image uploaded!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idVal = (document.getElementById('ma-prod-id') as HTMLInputElement).value;
    const payload = {
      name: (document.getElementById('ma-prod-name') as HTMLInputElement).value.trim(),
      category: (document.getElementById('ma-prod-cat') as HTMLSelectElement).value,
      price: Number((document.getElementById('ma-prod-price') as HTMLInputElement).value),
      stock: Number((document.getElementById('ma-prod-stock') as HTMLInputElement).value),
      image_url: (document.getElementById('ma-prod-img') as HTMLInputElement).value.trim(),
      description: (document.getElementById('ma-prod-desc') as HTMLTextAreaElement).value.trim(),
      is_active: true,
    };
    const { error } = idVal
      ? await supabase.from('products').update(payload).eq('id', Number(idVal))
      : await supabase.from('products').insert(payload);

    if (error) showToast(error.message, 'error');
    else {
      sheet?.classList.remove('is-active');
      showToast('Saved product!', 'success');
      await reloadData();
    }
  });
}

function openMobileProductSheet(p: Product | null): void {
  (document.getElementById('ma-prod-id') as HTMLInputElement).value = p ? String(p.id) : '';
  (document.getElementById('ma-prod-name') as HTMLInputElement).value = p?.name || '';
  (document.getElementById('ma-prod-cat') as HTMLSelectElement).value = p?.category || 'Smartphones';
  (document.getElementById('ma-prod-price') as HTMLInputElement).value = p ? String(p.price) : '';
  (document.getElementById('ma-prod-stock') as HTMLInputElement).value = p ? String(p.stock) : '20';
  (document.getElementById('ma-prod-img') as HTMLInputElement).value = p?.image_url || '';
  (document.getElementById('ma-prod-desc') as HTMLTextAreaElement).value = p?.description || '';
  document.getElementById('ma-product-sheet')?.classList.add('is-active');
}

function renderMobileOrders(): void {
  const wrap = document.getElementById('ma-orders-list');
  if (!wrap) return;
  wrap.innerHTML = orders
    .map(
      (o) => `
      <div class="ma-card">
        <div style="display:flex; justify-content:space-between;">
          <strong>${escapeHtml(o.order_number)}</strong>
          <strong>${formatPeso(o.total_amount)}</strong>
        </div>
        <div style="font-size:0.8rem; color:var(--ma-muted);">${escapeHtml(o.recipient_name)} • ${escapeHtml(o.payment_method)} (${escapeHtml(o.payment_status)})</div>
        <div style="display:flex; gap:0.5rem;">
          <select class="ma-select ma-order-status" data-id="${o.id}">
            ${(['processing', 'shipped', 'delivered', 'cancelled'] as OrderStatus[])
              .map((s) => `<option value="${s}" ${o.order_status === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
          <select class="ma-select ma-pay-status" data-id="${o.id}">
            ${(['pending', 'paid', 'failed'] as PaymentStatus[])
              .map((s) => `<option value="${s}" ${o.payment_status === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
          <button type="button" class="ma-btn ma-btn-sm ma-save-order" data-id="${o.id}">Save</button>
        </div>
      </div>`
    )
    .join('');

  wrap.querySelectorAll('.ma-save-order').forEach((b) =>
    b.addEventListener('click', async () => {
      const id = b.getAttribute('data-id') || '';
      const orderStatus = (
        wrap.querySelector(`.ma-order-status[data-id="${id}"]`) as HTMLSelectElement
      ).value;
      const paymentStatus = (
        wrap.querySelector(`.ma-pay-status[data-id="${id}"]`) as HTMLSelectElement
      ).value;
      try {
        await callAdminApi({
          action: 'update_order_status',
          order_id: id,
          order_status: orderStatus,
          payment_status: paymentStatus,
        });
        showToast('Order updated!', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Update failed', 'error');
      }
    })
  );
}

function renderMobileUsers(): void {
  const wrap = document.getElementById('ma-users-list');
  if (!wrap) return;
  wrap.innerHTML = users
    .map(
      (u) => `
      <div class="ma-card">
        <strong>${escapeHtml(u.full_name || 'No Name')}</strong>
        <div style="font-size:0.8rem; color:var(--ma-muted);">${escapeHtml(u.email)}</div>
        <div style="display:flex; gap:0.5rem;">
          <select class="ma-select ma-user-role" data-id="${u.id}" ${u.id === adminProfile?.id ? 'disabled' : ''}>
            <option value="customer" ${u.role === 'customer' ? 'selected' : ''}>customer</option>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
          </select>
          <button type="button" class="ma-btn ma-btn-sm ma-save-user" data-id="${u.id}" ${
            u.id === adminProfile?.id ? 'disabled' : ''
          }>Save</button>
        </div>
      </div>`
    )
    .join('');

  wrap.querySelectorAll('.ma-save-user').forEach((b) =>
    b.addEventListener('click', async () => {
      const id = b.getAttribute('data-id') || '';
      const role = (wrap.querySelector(`.ma-user-role[data-id="${id}"]`) as HTMLSelectElement)
        .value as UserRole;
      try {
        await callAdminApi({ action: 'update_user_role', user_id: id, role });
        showToast('Role updated!', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed', 'error');
      }
    })
  );
}

async function initMobileCmsEditor(): Promise<void> {
  const container = document.getElementById('ma-cms-accordions');
  if (!container) return;

  cmsMap = await fetchSiteContentMap();
  container.innerHTML = Object.entries(SECTION_LABELS)
    .map(([key, label]) => {
      const sec = cmsMap[key] || {
        section_key: key,
        title: '',
        subtitle: '',
        body_text: '',
        button_text: '',
        button_link: '',
        image_url: '',
        extra_json: {},
      };
      return `
        <details class="ma-card" ${key === 'hero_banner' ? 'open' : ''}>
          <summary style="font-weight:800; cursor:pointer;">${escapeHtml(label)}</summary>
          <form class="ma-cms-form" data-key="${key}" style="display:flex; flex-direction:column; gap:0.6rem; margin-top:0.65rem;">
            <div class="ma-form-group"><label>Title</label><input type="text" name="title" class="ma-input" value="${escapeHtml(sec.title)}" /></div>
            <div class="ma-form-group"><label>Subtitle / Code</label><input type="text" name="subtitle" class="ma-input" value="${escapeHtml(sec.subtitle)}" /></div>
            <div class="ma-form-group"><label>Body Text</label><textarea name="body_text" class="ma-textarea">${escapeHtml(sec.body_text)}</textarea></div>
            <div class="ma-form-group"><label>Button Text</label><input type="text" name="button_text" class="ma-input" value="${escapeHtml(sec.button_text)}" /></div>
            <div class="ma-form-group">
              <label>Image URL / Upload</label>
              <input type="url" name="image_url" class="ma-input" value="${escapeHtml(sec.image_url)}" />
              <input type="file" class="ma-cms-file" accept="image/*" />
            </div>
            <button type="submit" class="ma-btn">Publish ${escapeHtml(label)}</button>
          </form>
        </details>`;
    })
    .join('');

  container.querySelectorAll('.ma-cms-file').forEach((input) => {
    input.addEventListener('change', async () => {
      const fileInput = input as HTMLInputElement;
      const file = fileInput.files?.[0];
      const form = fileInput.closest('form');
      const key = form?.getAttribute('data-key') || 'landing';
      if (!file || !form) return;
      try {
        const url = await uploadPublicMedia('landing-media', file, key);
        (form.querySelector('input[name="image_url"]') as HTMLInputElement).value = url;
        showToast('Image uploaded! Tap Publish to save.', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
      }
    });
  });

  container.querySelectorAll('.ma-cms-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = form as HTMLFormElement;
      const key = f.getAttribute('data-key') || '';
      const existing = cmsMap[key];
      const { error } = await upsertSiteContent({
        section_key: key,
        title: (f.querySelector('input[name="title"]') as HTMLInputElement).value.trim(),
        subtitle: (f.querySelector('input[name="subtitle"]') as HTMLInputElement).value.trim(),
        body_text: (f.querySelector('textarea[name="body_text"]') as HTMLTextAreaElement).value.trim(),
        button_text: (f.querySelector('input[name="button_text"]') as HTMLInputElement).value.trim(),
        button_link: existing?.button_link || '/customer/product.html',
        image_url: (f.querySelector('input[name="image_url"]') as HTMLInputElement).value.trim(),
        extra_json: existing?.extra_json || {},
      });
      showToast(error ? error.message : 'Published live!', error ? 'error' : 'success');
    });
  });
}

async function initMobileAdminProfile(): Promise<void> {
  if (!document.getElementById('ma-profile-root') || !adminProfile) return;

  (document.getElementById('ma-prof-name') as HTMLInputElement).value = adminProfile.full_name || '';
  (document.getElementById('ma-prof-phone') as HTMLInputElement).value = adminProfile.phone || '';

  document.getElementById('ma-prof-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: (document.getElementById('ma-prof-name') as HTMLInputElement).value.trim(),
        phone: (document.getElementById('ma-prof-phone') as HTMLInputElement).value.trim(),
      })
      .eq('id', adminProfile!.id);
    showToast(error ? error.message : 'Profile saved!', error ? 'error' : 'success');
  });

  document.getElementById('ma-pwd-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pwd = (document.getElementById('ma-new-pwd') as HTMLInputElement).value;
    if (pwd.length < 8) {
      showToast('Password must be 8+ characters', 'error');
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: pwd });
    showToast(error ? error.message : 'Password updated!', error ? 'error' : 'success');
  });
}

async function init(): Promise<void> {
  adminProfile = await requireAdmin('/customer/mobile/auth.html', '/customer/mobile/index.html');
  if (!adminProfile) return;

  document.body.style.visibility = 'visible';
  document.getElementById('ma-logout-btn')?.addEventListener('click', async () => {
    await signOutUser();
    window.location.href = '/customer/mobile/auth.html';
  });

  await initMobileDashboard();
  await initMobileCmsEditor();
  await initMobileAdminProfile();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void init());
} else {
  void init();
}
