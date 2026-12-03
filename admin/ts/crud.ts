import { escapeHtml, formatPeso } from '../../app/ts/layout';
import { getAuthHeaders, supabase } from '../../app/ts/supabaseClient';
import type { FulfillmentStatus, Order, Product, Profile, UserRole } from '../../app/ts/types';
import { requireAdminPage, showAdminToast, uploadSiteAsset } from './rbacGuard';

let currentAdmin: Profile | null = null;
let allProducts: Product[] = [];
let allOrders: Order[] = [];
let allUsers: Profile[] = [];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || `product-${Date.now()}`;
}

function renderMetrics(): void {
  const activeCount = allProducts.filter((p) => p.is_active).length;
  const paidRevenue = allOrders
    .filter((o) => o.payment_status === 'paid')
    .reduce((sum, o) => sum + Number(o.total_amount), 0);

  const elProd = document.getElementById('stat-products');
  const elOrd = document.getElementById('stat-orders');
  const elRev = document.getElementById('stat-revenue');
  const elUsr = document.getElementById('stat-users');

  if (elProd) elProd.textContent = String(activeCount);
  if (elOrd) elOrd.textContent = String(allOrders.length);
  if (elRev) elRev.textContent = formatPeso(paidRevenue);
  if (elUsr) elUsr.textContent = String(allUsers.length);
}

function renderProductsTable(): void {
  const tbody = document.getElementById('admin-products-tbody');
  if (!tbody) return;

  if (allProducts.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 2rem;">No products found.</td></tr>`;
    return;
  }

  tbody.innerHTML = allProducts
    .map(
      (p) => `
      <tr>
        <td>
          <div style="display:flex; align-items:center; gap:0.75rem;">
            <img class="table-thumb" src="${escapeHtml(p.image_url || '')}" alt="" />
            <div>
              <div style="font-weight:700;">${escapeHtml(p.name)}</div>
              <div style="font-size:0.75rem; color:var(--admin-text-muted);">${escapeHtml(p.slug)}</div>
            </div>
          </div>
        </td>
        <td>${escapeHtml(p.category)}</td>
        <td><strong>${formatPeso(Number(p.price))}</strong></td>
        <td>${p.stock}</td>
        <td>
          <span class="badge ${p.is_active ? 'badge-success' : 'badge-warning'}">
            ${p.is_active ? 'Active' : 'Hidden'}
          </span>
        </td>
        <td>
          <div style="display:flex; gap:0.4rem;">
            <button type="button" class="btn btn-secondary btn-sm" data-edit-product="${escapeHtml(p.id)}">Edit</button>
            <button type="button" class="btn btn-danger btn-sm" data-delete-product="${escapeHtml(p.id)}">Delete</button>
          </div>
        </td>
      </tr>
    `,
    )
    .join('');

  tbody.querySelectorAll<HTMLButtonElement>('[data-edit-product]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prod = allProducts.find((p) => p.id === btn.getAttribute('data-edit-product'));
      if (prod) openProductModal(prod);
    });
  });

  tbody.querySelectorAll<HTMLButtonElement>('[data-delete-product]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-delete-product');
      if (!id || !window.confirm('Delete this product permanently?')) return;
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) {
        showAdminToast(error.message, 'error');
        return;
      }
      showAdminToast('Product deleted.', 'success');
      await loadAllData();
    });
  });
}

function renderOrdersTable(): void {
  const tbody = document.getElementById('admin-orders-tbody');
  if (!tbody) return;

  if (allOrders.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 2rem;">No orders placed yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = allOrders
    .map(
      (o) => `
      <tr>
        <td><strong>#${escapeHtml(o.order_number)}</strong></td>
        <td>
          <div>${escapeHtml(o.customer_name)}</div>
          <div style="font-size:0.75rem; color:var(--admin-text-muted);">${escapeHtml(o.customer_phone)}</div>
        </td>
        <td><strong>${formatPeso(Number(o.total_amount))}</strong></td>
        <td>
          <span class="badge ${
            o.payment_status === 'paid'
              ? 'badge-success'
              : o.payment_status === 'failed'
                ? 'badge-danger'
                : 'badge-warning'
          }">${escapeHtml(o.payment_status)}</span>
        </td>
        <td>
          <select class="form-select" data-order-status="${escapeHtml(o.id)}" style="width:auto; padding:0.3rem 0.5rem;">
            ${(['processing', 'shipped', 'delivered', 'cancelled'] as FulfillmentStatus[])
              .map(
                (st) =>
                  `<option value="${st}" ${o.fulfillment_status === st ? 'selected' : ''}>${st}</option>`,
              )
              .join('')}
          </select>
        </td>
        <td>
          <div style="display:flex; gap:0.4rem;">
            <button type="button" class="btn btn-secondary btn-sm" data-view-order="${escapeHtml(o.id)}">Items</button>
            <button type="button" class="btn btn-danger btn-sm" data-delete-order="${escapeHtml(o.id)}">Delete</button>
          </div>
        </td>
      </tr>
    `,
    )
    .join('');

  tbody.querySelectorAll<HTMLSelectElement>('[data-order-status]').forEach((select) => {
    select.addEventListener('change', async () => {
      const orderId = select.getAttribute('data-order-status');
      const status = select.value as FulfillmentStatus;
      if (!orderId) return;

      const { error } = await supabase
        .from('orders')
        .update({ fulfillment_status: status })
        .eq('id', orderId);

      if (error) {
        showAdminToast(error.message, 'error');
        return;
      }
      showAdminToast('Order status updated.', 'success');
      await loadAllData();
    });
  });

  tbody.querySelectorAll<HTMLButtonElement>('[data-view-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const order = allOrders.find((o) => o.id === btn.getAttribute('data-view-order'));
      if (!order) return;
      const modal = document.getElementById('order-modal');
      const body = document.getElementById('order-modal-body');
      const title = document.getElementById('order-modal-title');
      if (!modal || !body || !title) return;

      title.textContent = `Order #${order.order_number}`;
      body.innerHTML = `
        <p style="margin-bottom:0.4rem;"><strong>Customer:</strong> ${escapeHtml(order.customer_name)} (${escapeHtml(order.customer_phone)})</p>
        <p style="margin-bottom:0.85rem;"><strong>Address:</strong> ${escapeHtml(order.shipping_address)}</p>
        <div style="border-top:1px solid var(--admin-border); padding-top:0.75rem;">
          ${(order.order_items ?? [])
            .map(
              (item) => `
              <div style="display:flex; justify-content:space-between; padding:0.35rem 0;">
                <span>${escapeHtml(item.product_name)} × ${item.quantity}</span>
                <strong>${formatPeso(Number(item.line_total))}</strong>
              </div>
            `,
            )
            .join('')}
        </div>
        <div style="border-top:1px solid var(--admin-border); margin-top:0.75rem; padding-top:0.75rem; display:flex; justify-content:space-between;">
          <strong>Grand Total</strong>
          <strong>${formatPeso(Number(order.total_amount))}</strong>
        </div>
      `;
      modal.classList.add('is-active');
    });
  });

  tbody.querySelectorAll<HTMLButtonElement>('[data-delete-order]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const orderId = btn.getAttribute('data-delete-order');
      if (!orderId || !window.confirm('Delete this order?')) return;

      try {
        const headers = await getAuthHeaders();
        const resp = await fetch('/api/admin-actions', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action: 'delete-order', orderId }),
        });
        const data = (await resp.json()) as { error?: string };
        if (!resp.ok) throw new Error(data.error || 'Failed to delete order.');
        showAdminToast('Order deleted.', 'success');
        await loadAllData();
      } catch (err) {
        showAdminToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
      }
    });
  });
}

function renderUsersTable(): void {
  const tbody = document.getElementById('admin-users-tbody');
  if (!tbody) return;

  if (allUsers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 2rem;">No users registered yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = allUsers
    .map((u) => {
      const isSelf = currentAdmin?.id === u.id;
      const nextRole: UserRole = u.role === 'admin' ? 'customer' : 'admin';
      return `
        <tr>
          <td><strong>${escapeHtml(u.full_name || '—')}</strong></td>
          <td>${escapeHtml(u.email)}</td>
          <td>${escapeHtml(u.phone || '—')}</td>
          <td><span class="badge ${u.role === 'admin' ? 'badge-info' : 'badge-success'}">${escapeHtml(u.role)}</span></td>
          <td>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-toggle-role="${escapeHtml(u.id)}"
              data-next-role="${nextRole}"
              ${isSelf ? 'disabled title="Cannot change your own role"' : ''}
            >
              ${u.role === 'admin' ? 'Demote to Customer' : 'Promote to Admin'}
            </button>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll<HTMLButtonElement>('[data-toggle-role]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const userId = btn.getAttribute('data-toggle-role');
      const role = btn.getAttribute('data-next-role') as UserRole;
      if (!userId || !role) return;

      try {
        const headers = await getAuthHeaders();
        const resp = await fetch('/api/admin-actions', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action: 'update-role', userId, role }),
        });
        const data = (await resp.json()) as { error?: string };
        if (!resp.ok) throw new Error(data.error || 'Role update failed.');
        showAdminToast(`User role updated to ${role}.`, 'success');
        await loadAllData();
      } catch (err) {
        showAdminToast(err instanceof Error ? err.message : 'Role update failed.', 'error');
      }
    });
  });
}

function openProductModal(product?: Product): void {
  const modal = document.getElementById('product-modal');
  const title = document.getElementById('product-modal-title');
  if (!modal || !title) return;

  title.textContent = product ? 'Edit Product' : 'Add Product';
  (document.getElementById('prod-id') as HTMLInputElement).value = product?.id || '';
  (document.getElementById('prod-name') as HTMLInputElement).value = product?.name || '';
  (document.getElementById('prod-category') as HTMLSelectElement).value = product?.category || 'Smartphones';
  (document.getElementById('prod-badge') as HTMLInputElement).value = product?.badge || '';
  (document.getElementById('prod-price') as HTMLInputElement).value = product ? String(product.price) : '';
  (document.getElementById('prod-original-price') as HTMLInputElement).value =
    product?.original_price ? String(product.original_price) : '';
  (document.getElementById('prod-stock') as HTMLInputElement).value = String(product?.stock ?? 25);
  (document.getElementById('prod-active') as HTMLSelectElement).value = String(product?.is_active ?? true);
  (document.getElementById('prod-image-url') as HTMLInputElement).value = product?.image_url || '';
  (document.getElementById('prod-description') as HTMLTextAreaElement).value = product?.description || '';
  (document.getElementById('prod-image-file') as HTMLInputElement).value = '';

  modal.classList.add('is-active');
}

async function loadAllData(): Promise<void> {
  const [prodRes, ordRes, usersResp] = await Promise.all([
    supabase.from('products').select('*').order('created_at', { ascending: false }),
    supabase.from('orders').select('*, order_items(*)').order('created_at', { ascending: false }),
    getAuthHeaders().then((headers) => fetch('/api/admin-actions', { headers })),
  ]);

  allProducts = (prodRes.data as Product[] | null) ?? [];
  allOrders = (ordRes.data as Order[] | null) ?? [];

  if (usersResp.ok) {
    const json = (await usersResp.json()) as { users?: Profile[] };
    allUsers = json.users ?? [];
  }

  renderMetrics();
  renderProductsTable();
  renderOrdersTable();
  renderUsersTable();
}

async function initAdminDashboard(): Promise<void> {
  if (!document.getElementById('admin-dashboard-root')) return;

  currentAdmin = await requireAdminPage();
  if (!currentAdmin) return;

  await loadAllData();

  document.querySelectorAll<HTMLButtonElement>('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-admin-tab');
      document.querySelectorAll<HTMLButtonElement>('[data-admin-tab]').forEach((b) =>
        b.classList.toggle('active', b === btn),
      );
      ['products', 'orders', 'users'].forEach((panel) => {
        const el = document.getElementById(`admin-panel-${panel}`);
        if (el) el.hidden = panel !== target;
      });
    });
  });

  document.getElementById('btn-new-product')?.addEventListener('click', () => openProductModal());
  document.getElementById('product-modal-close')?.addEventListener('click', () => {
    document.getElementById('product-modal')?.classList.remove('is-active');
  });
  document.getElementById('order-modal-close')?.addEventListener('click', () => {
    document.getElementById('order-modal')?.classList.remove('is-active');
  });

  document.getElementById('prod-image-file')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      showAdminToast('Uploading image to site-assets...', 'info');
      const publicUrl = await uploadSiteAsset(file, 'products');
      (document.getElementById('prod-image-url') as HTMLInputElement).value = publicUrl;
      showAdminToast('Product image uploaded.', 'success');
    } catch (err) {
      showAdminToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    }
  });

  document.getElementById('product-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = (document.getElementById('prod-id') as HTMLInputElement).value.trim();
    const name = (document.getElementById('prod-name') as HTMLInputElement).value.trim();
    const category = (document.getElementById('prod-category') as HTMLSelectElement).value;
    const badge = (document.getElementById('prod-badge') as HTMLInputElement).value.trim() || null;
    const price = Number((document.getElementById('prod-price') as HTMLInputElement).value);
    const origRaw = (document.getElementById('prod-original-price') as HTMLInputElement).value.trim();
    const original_price = origRaw ? Number(origRaw) : null;
    const stock = Number((document.getElementById('prod-stock') as HTMLInputElement).value);
    const is_active = (document.getElementById('prod-active') as HTMLSelectElement).value === 'true';
    const image_url = (document.getElementById('prod-image-url') as HTMLInputElement).value.trim() || null;
    const description = (document.getElementById('prod-description') as HTMLTextAreaElement).value.trim();

    if (!name || Number.isNaN(price) || price < 0) {
      showAdminToast('Please provide a valid product name and price.', 'error');
      return;
    }

    const payload = {
      name,
      category,
      badge,
      price,
      original_price,
      stock,
      is_active,
      image_url,
      description,
      ...(id ? {} : { slug: `${slugify(name)}-${Date.now().toString().slice(-4)}` }),
    };

    const { error } = id
      ? await supabase.from('products').update(payload).eq('id', id)
      : await supabase.from('products').insert(payload);

    if (error) {
      showAdminToast(error.message, 'error');
      return;
    }

    document.getElementById('product-modal')?.classList.remove('is-active');
    showAdminToast(id ? 'Product updated.' : 'Product created.', 'success');
    await loadAllData();
  });
}

void initAdminDashboard();
