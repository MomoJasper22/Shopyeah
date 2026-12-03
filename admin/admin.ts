import { routeByDevice } from '../shared/device-router';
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
} from '../shared/supabase';
import type {
  Order,
  OrderStatus,
  PaymentStatus,
  Product,
  ProductOptionGroup,
  SiteContentSection,
  UserProfile,
  UserRole,
} from '../shared/types';

routeByDevice();

let adminProfile: UserProfile | null = null;
let productsList: Product[] = [];
let ordersList: Order[] = [];
let usersList: UserProfile[] = [];
let cmsMap: Record<string, SiteContentSection> = {};

const CMS_SECTION_LABELS: Record<string, string> = {
  announcement_bar: 'Announcement Bar',
  hero_banner: 'Hero Banner',
  hero_featured: 'Hero Featured Card',
  trust_strip: 'Trust Strip',
  brand_discovery: 'Brand Discovery CTA',
  about_story: 'About Us Story & Mission',
  contact_info: 'Contact Care Details',
};

async function callAdminApi<T>(payload: Record<string, unknown>): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new Error('Missing admin session');

  const res = await fetch('/api/admin-actions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Admin API request failed');
  return data;
}

function wireSidebarLogout(): void {
  document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
    await signOutUser();
    window.location.href = '/customer/auth.html';
  });
}

// ----------------------------------------------------------------------------
// Dashboard CRUD (admin/index.html)
// ----------------------------------------------------------------------------

async function initAdminDashboard(): Promise<void> {
  if (!document.getElementById('admin-dashboard-root')) return;

  const tabBtns = document.querySelectorAll('.admin-tab-btn');
  const panels = document.querySelectorAll('.admin-tab-panel');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab');
      tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
      panels.forEach((p) => {
        (p as HTMLElement).hidden = p.id !== `panel-${target}`;
      });
    });
  });

  await refreshDashboardData();
  bindProductModal();
}

async function refreshDashboardData(): Promise<void> {
  try {
    const [prods, ordersRes, usersRes] = await Promise.all([
      fetchAllProductsAdmin(),
      callAdminApi<{ orders: Order[] }>({ action: 'list_orders' }),
      callAdminApi<{ users: UserProfile[] }>({ action: 'list_users' }),
    ]);
    productsList = prods;
    ordersList = ordersRes.orders;
    usersList = usersRes.users;
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to load dashboard data', 'error');
  }

  const paidRevenue = ordersList
    .filter((o) => o.payment_status === 'paid')
    .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

  const setKpi = (id: string, val: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setKpi('kpi-products', String(productsList.length));
  setKpi('kpi-orders', String(ordersList.length));
  setKpi('kpi-revenue', formatPeso(paidRevenue));
  setKpi('kpi-users', String(usersList.length));

  renderProductsTable();
  renderOrdersTable();
  renderUsersTable();
}

function renderProductsTable(): void {
  const tbody = document.getElementById('admin-products-tbody');
  if (!tbody) return;

  tbody.innerHTML = productsList
    .map(
      (p) => `
      <tr>
        <td><img src="${escapeHtml(p.image_url)}" alt="" class="admin-thumb" /></td>
        <td><strong>${escapeHtml(p.name)}</strong><br/><small style="color:var(--admin-muted);">${escapeHtml(p.category)}</small></td>
        <td>${formatPeso(p.price)}</td>
        <td>${p.stock}</td>
        <td>${p.is_active ? 'Active' : 'Hidden'}</td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-secondary btn-sm btn-edit-prod" data-id="${p.id}">Edit</button>
          <button type="button" class="btn btn-danger btn-sm btn-del-prod" data-id="${p.id}">Delete</button>
        </td>
      </tr>`
    )
    .join('');

  tbody.querySelectorAll('.btn-edit-prod').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = productsList.find((x) => x.id === Number(btn.getAttribute('data-id')));
      if (p) openProductModal(p);
    });
  });

  tbody.querySelectorAll('.btn-del-prod').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-id'));
      if (!window.confirm(`Delete product #${id}?`)) return;
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) showToast(error.message, 'error');
      else {
        showToast('Product deleted', 'success');
        await refreshDashboardData();
      }
    });
  });
}

function bindProductModal(): void {
  const modal = document.getElementById('admin-product-modal');
  const form = document.getElementById('admin-product-form') as HTMLFormElement | null;
  const uploadInput = document.getElementById('prod-image-file') as HTMLInputElement | null;

  document.getElementById('btn-new-product')?.addEventListener('click', () => openProductModal(null));
  document.getElementById('btn-close-prod-modal')?.addEventListener('click', () =>
    modal?.classList.remove('is-active')
  );

  uploadInput?.addEventListener('change', async () => {
    const file = uploadInput.files?.[0];
    if (!file) return;
    try {
      showToast('Uploading product image...', 'info');
      const url = await uploadPublicMedia('product-images', file, 'products');
      (document.getElementById('prod-image-url') as HTMLInputElement).value = url;
      showToast('Image uploaded!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idVal = (document.getElementById('prod-id') as HTMLInputElement).value;
    let parsedOptions: ProductOptionGroup[] = [];
    const rawOpts = (document.getElementById('prod-options') as HTMLTextAreaElement).value.trim();
    if (rawOpts) {
      try {
        parsedOptions = JSON.parse(rawOpts) as ProductOptionGroup[];
      } catch {
        showToast('Variant options must be valid JSON array', 'error');
        return;
      }
    }

    const payload = {
      name: (document.getElementById('prod-name') as HTMLInputElement).value.trim(),
      category: (document.getElementById('prod-category') as HTMLSelectElement).value,
      price: Number((document.getElementById('prod-price') as HTMLInputElement).value),
      original_price: (document.getElementById('prod-original-price') as HTMLInputElement).value
        ? Number((document.getElementById('prod-original-price') as HTMLInputElement).value)
        : null,
      stock: Number((document.getElementById('prod-stock') as HTMLInputElement).value),
      badge: (document.getElementById('prod-badge') as HTMLInputElement).value.trim() || null,
      image_url: (document.getElementById('prod-image-url') as HTMLInputElement).value.trim(),
      description: (document.getElementById('prod-desc') as HTMLTextAreaElement).value.trim(),
      is_active: (document.getElementById('prod-active') as HTMLInputElement).checked,
      options: parsedOptions,
    };

    const query = idVal
      ? supabase.from('products').update(payload).eq('id', Number(idVal))
      : supabase.from('products').insert(payload);

    const { error } = await query;
    if (error) {
      showToast(error.message, 'error');
      return;
    }

    modal?.classList.remove('is-active');
    showToast(idVal ? 'Product updated!' : 'Product created!', 'success');
    await refreshDashboardData();
  });
}

function openProductModal(product: Product | null): void {
  const modal = document.getElementById('admin-product-modal');
  const titleEl = document.getElementById('prod-modal-title');
  if (titleEl) titleEl.textContent = product ? `Edit Product #${product.id}` : 'Add New Product';

  (document.getElementById('prod-id') as HTMLInputElement).value = product ? String(product.id) : '';
  (document.getElementById('prod-name') as HTMLInputElement).value = product?.name || '';
  (document.getElementById('prod-category') as HTMLSelectElement).value = product?.category || 'Smartphones';
  (document.getElementById('prod-price') as HTMLInputElement).value = product ? String(product.price) : '';
  (document.getElementById('prod-original-price') as HTMLInputElement).value = product?.original_price
    ? String(product.original_price)
    : '';
  (document.getElementById('prod-stock') as HTMLInputElement).value = product ? String(product.stock) : '20';
  (document.getElementById('prod-badge') as HTMLInputElement).value = product?.badge || '';
  (document.getElementById('prod-image-url') as HTMLInputElement).value = product?.image_url || '';
  (document.getElementById('prod-desc') as HTMLTextAreaElement).value = product?.description || '';
  (document.getElementById('prod-active') as HTMLInputElement).checked = product ? product.is_active : true;
  (document.getElementById('prod-options') as HTMLTextAreaElement).value = product?.options?.length
    ? JSON.stringify(product.options, null, 2)
    : '[]';

  modal?.classList.add('is-active');
}

function renderOrdersTable(): void {
  const tbody = document.getElementById('admin-orders-tbody');
  if (!tbody) return;

  tbody.innerHTML = ordersList
    .map(
      (o) => `
      <tr>
        <td><strong>${escapeHtml(o.order_number)}</strong><br/><small>${new Date(o.created_at).toLocaleDateString('en-PH')}</small></td>
        <td>${escapeHtml(o.recipient_name)}<br/><small style="color:var(--admin-muted);">${escapeHtml(o.phone)}</small></td>
        <td>${formatPeso(o.total_amount)}<br/><small>${escapeHtml(o.payment_method)}</small></td>
        <td>
          <select class="form-select order-pay-select" data-id="${o.id}" style="min-width:110px;">
            ${(['pending', 'paid', 'failed'] as PaymentStatus[])
              .map((s) => `<option value="${s}" ${o.payment_status === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
        </td>
        <td>
          <select class="form-select order-status-select" data-id="${o.id}" style="min-width:130px;">
            ${(['processing', 'shipped', 'delivered', 'cancelled'] as OrderStatus[])
              .map((s) => `<option value="${s}" ${o.order_status === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
        </td>
        <td><button type="button" class="btn btn-sm btn-save-order" data-id="${o.id}">Save</button></td>
      </tr>`
    )
    .join('');

  tbody.querySelectorAll('.btn-save-order').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id') || '';
      const orderStatus = (
        tbody.querySelector(`.order-status-select[data-id="${id}"]`) as HTMLSelectElement
      ).value;
      const paymentStatus = (
        tbody.querySelector(`.order-pay-select[data-id="${id}"]`) as HTMLSelectElement
      ).value;

      try {
        await callAdminApi({
          action: 'update_order_status',
          order_id: id,
          order_status: orderStatus,
          payment_status: paymentStatus,
        });
        showToast('Order updated!', 'success');
        await refreshDashboardData();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Update failed', 'error');
      }
    });
  });
}

function renderUsersTable(): void {
  const tbody = document.getElementById('admin-users-tbody');
  if (!tbody) return;

  tbody.innerHTML = usersList
    .map(
      (u) => `
      <tr>
        <td><strong>${escapeHtml(u.full_name || 'No Name')}</strong><br/><small>${escapeHtml(u.email)}</small></td>
        <td>${escapeHtml(u.phone || '—')}</td>
        <td>
          <select class="form-select user-role-select" data-id="${u.id}" ${
            u.id === adminProfile?.id ? 'disabled' : ''
          }>
            <option value="customer" ${u.role === 'customer' ? 'selected' : ''}>customer</option>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
          </select>
        </td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-sm btn-save-role" data-id="${u.id}" ${
            u.id === adminProfile?.id ? 'disabled' : ''
          }>Save Role</button>
          <button type="button" class="btn btn-danger btn-sm btn-del-user" data-id="${u.id}" ${
            u.id === adminProfile?.id ? 'disabled' : ''
          }>Delete</button>
        </td>
      </tr>`
    )
    .join('');

  tbody.querySelectorAll('.btn-save-role').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const userId = btn.getAttribute('data-id') || '';
      const role = (
        tbody.querySelector(`.user-role-select[data-id="${userId}"]`) as HTMLSelectElement
      ).value as UserRole;
      try {
        await callAdminApi({ action: 'update_user_role', user_id: userId, role });
        showToast('User role updated!', 'success');
        await refreshDashboardData();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to update role', 'error');
      }
    });
  });

  tbody.querySelectorAll('.btn-del-user').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const userId = btn.getAttribute('data-id') || '';
      if (!window.confirm('Permanently delete this user account?')) return;
      try {
        await callAdminApi({ action: 'delete_user', user_id: userId });
        showToast('User deleted', 'success');
        await refreshDashboardData();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to delete user', 'error');
      }
    });
  });
}

// ----------------------------------------------------------------------------
// WordPress-Style Landing Page Editor (admin/edit-page.html)
// ----------------------------------------------------------------------------

async function initCmsEditor(): Promise<void> {
  if (!document.getElementById('admin-cms-root')) return;

  cmsMap = await fetchSiteContentMap();
  const blockButtonsWrap = document.getElementById('cms-block-buttons');
  const form = document.getElementById('cms-editor-form') as HTMLFormElement | null;
  const uploadInput = document.getElementById('cms-image-file') as HTMLInputElement | null;

  let activeKey = 'hero_banner';

  function renderBlockSelector() {
    if (!blockButtonsWrap) return;
    blockButtonsWrap.innerHTML = Object.entries(CMS_SECTION_LABELS)
      .map(
        ([key, label]) => `
        <button type="button" class="admin-tab-btn ${key === activeKey ? 'active' : ''}" data-key="${key}">
          ${escapeHtml(label)}
        </button>`
      )
      .join('');

    blockButtonsWrap.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        activeKey = b.getAttribute('data-key') || 'hero_banner';
        renderBlockSelector();
        loadSectionIntoForm(activeKey);
      });
    });
  }

  function loadSectionIntoForm(key: string) {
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
    (document.getElementById('cms-section-key') as HTMLInputElement).value = key;
    (document.getElementById('cms-field-title') as HTMLInputElement).value = sec.title || '';
    (document.getElementById('cms-field-subtitle') as HTMLInputElement).value = sec.subtitle || '';
    (document.getElementById('cms-field-body') as HTMLTextAreaElement).value = sec.body_text || '';
    (document.getElementById('cms-field-btn-text') as HTMLInputElement).value = sec.button_text || '';
    (document.getElementById('cms-field-btn-link') as HTMLInputElement).value = sec.button_link || '';
    (document.getElementById('cms-field-image-url') as HTMLInputElement).value = sec.image_url || '';
    (document.getElementById('cms-field-extra') as HTMLTextAreaElement).value = JSON.stringify(
      sec.extra_json || {},
      null,
      2
    );
    updateLivePreview();
  }

  function updateLivePreview() {
    const ann = cmsMap.announcement_bar;
    const hero = activeKey === 'hero_banner' ? readDraftFromForm() : cmsMap.hero_banner;
    const feat = activeKey === 'hero_featured' ? readDraftFromForm() : cmsMap.hero_featured;
    const activeAnn = activeKey === 'announcement_bar' ? readDraftFromForm() : ann;

    const prevBar = document.getElementById('preview-announcement');
    const prevTitle = document.getElementById('preview-hero-title');
    const prevBody = document.getElementById('preview-hero-body');
    const prevBtn = document.getElementById('preview-hero-btn');
    const prevCardTitle = document.getElementById('preview-card-title');
    const prevCardPrice = document.getElementById('preview-card-price');
    const prevCardImg = document.getElementById('preview-card-img') as HTMLImageElement | null;

    if (prevBar && activeAnn) {
      prevBar.textContent = `${activeAnn.title} ${activeAnn.subtitle ? `(${activeAnn.subtitle})` : ''}`;
    }
    if (prevTitle && hero) prevTitle.textContent = hero.title || 'Hero Heading';
    if (prevBody && hero) prevBody.textContent = hero.body_text || '';
    if (prevBtn && hero) prevBtn.textContent = hero.button_text || 'Shop Now';
    if (prevCardTitle && feat) prevCardTitle.textContent = feat.title || 'Featured Deal';
    if (prevCardPrice && feat) prevCardPrice.textContent = feat.body_text || '';
    if (prevCardImg && feat?.image_url) prevCardImg.src = feat.image_url;
  }

  function readDraftFromForm(): SiteContentSection {
    let extra: Record<string, unknown> = {};
    try {
      extra = JSON.parse(
        (document.getElementById('cms-field-extra') as HTMLTextAreaElement).value || '{}'
      ) as Record<string, unknown>;
    } catch {
      extra = {};
    }
    return {
      section_key: (document.getElementById('cms-section-key') as HTMLInputElement).value,
      title: (document.getElementById('cms-field-title') as HTMLInputElement).value.trim(),
      subtitle: (document.getElementById('cms-field-subtitle') as HTMLInputElement).value.trim(),
      body_text: (document.getElementById('cms-field-body') as HTMLTextAreaElement).value.trim(),
      button_text: (document.getElementById('cms-field-btn-text') as HTMLInputElement).value.trim(),
      button_link: (document.getElementById('cms-field-btn-link') as HTMLInputElement).value.trim(),
      image_url: (document.getElementById('cms-field-image-url') as HTMLInputElement).value.trim(),
      extra_json: extra,
    };
  }

  ['cms-field-title', 'cms-field-subtitle', 'cms-field-body', 'cms-field-btn-text', 'cms-field-image-url'].forEach(
    (id) => {
      document.getElementById(id)?.addEventListener('input', updateLivePreview);
    }
  );

  uploadInput?.addEventListener('change', async () => {
    const file = uploadInput.files?.[0];
    if (!file) return;
    try {
      showToast('Uploading to landing-media...', 'info');
      const url = await uploadPublicMedia('landing-media', file, activeKey);
      (document.getElementById('cms-field-image-url') as HTMLInputElement).value = url;
      updateLivePreview();
      showToast('Media uploaded! Click Publish to save.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      JSON.parse((document.getElementById('cms-field-extra') as HTMLTextAreaElement).value || '{}');
    } catch {
      showToast('Extra JSON must be valid JSON', 'error');
      return;
    }

    const draft = readDraftFromForm();
    const { data, error } = await upsertSiteContent(draft);
    if (error) {
      showToast(error.message || 'Publish failed', 'error');
      return;
    }
    cmsMap[draft.section_key] = data as SiteContentSection;
    showToast('Published! Storefront updated live.', 'success');
    updateLivePreview();
  });

  renderBlockSelector();
  loadSectionIntoForm(activeKey);
}

// ----------------------------------------------------------------------------
// Admin Profile & Settings (admin/profile.html)
// ----------------------------------------------------------------------------

async function initAdminProfile(): Promise<void> {
  if (!document.getElementById('admin-profile-root') || !adminProfile) return;

  (document.getElementById('adm-prof-name') as HTMLInputElement).value = adminProfile.full_name || '';
  (document.getElementById('adm-prof-phone') as HTMLInputElement).value = adminProfile.phone || '';
  (document.getElementById('adm-prof-email') as HTMLInputElement).value = adminProfile.email || '';
  (document.getElementById('adm-prof-avatar') as HTMLInputElement).value = adminProfile.avatar_url || '';

  const avatarFile = document.getElementById('adm-avatar-file') as HTMLInputElement | null;
  avatarFile?.addEventListener('change', async () => {
    const file = avatarFile.files?.[0];
    if (!file) return;
    try {
      const url = await uploadPublicMedia('landing-media', file, 'avatars');
      (document.getElementById('adm-prof-avatar') as HTMLInputElement).value = url;
      showToast('Avatar uploaded!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  });

  document.getElementById('adm-prof-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: (document.getElementById('adm-prof-name') as HTMLInputElement).value.trim(),
        phone: (document.getElementById('adm-prof-phone') as HTMLInputElement).value.trim(),
        avatar_url: (document.getElementById('adm-prof-avatar') as HTMLInputElement).value.trim() || null,
      })
      .eq('id', adminProfile!.id);
    showToast(error ? error.message : 'Admin profile saved!', error ? 'error' : 'success');
  });

  document.getElementById('adm-pwd-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pwdInput = document.getElementById('adm-new-password') as HTMLInputElement;
    if (pwdInput.value.length < 8) {
      showToast('Password must be at least 8 characters', 'error');
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: pwdInput.value });
    if (error) showToast(error.message, 'error');
    else {
      pwdInput.value = '';
      showToast('Password updated!', 'success');
    }
  });
}

async function init(): Promise<void> {
  adminProfile = await requireAdmin('/customer/auth.html', '/customer/index.html');
  if (!adminProfile) return;

  document.body.style.visibility = 'visible';
  wireSidebarLogout();
  await initAdminDashboard();
  await initCmsEditor();
  await initAdminProfile();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void init());
} else {
  void init();
}
