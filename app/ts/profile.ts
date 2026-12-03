import { clearCart, escapeHtml, formatPeso, initSharedLayout, showToast } from './layout';
import { getAuthHeaders, getCurrentUserProfile, getSession, signOut, supabase } from './supabaseClient';
import type { DeliveryAddress, Order } from './types';

function activateTab(tabName: string): void {
  document.querySelectorAll<HTMLButtonElement>('.profile-nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabName);
  });
  document.querySelectorAll<HTMLElement>('.profile-tab-content').forEach((panel) => {
    panel.hidden = panel.id !== `tab-panel-${tabName}`;
  });
}

async function renderOrders(userId: string): Promise<void> {
  const container = document.getElementById('profile-orders-list');
  if (!container) return;

  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    container.innerHTML = `<div class="empty-state"><p>Unable to load orders right now.</p></div>`;
    return;
  }

  const orders = (data as Order[] | null) ?? [];
  if (orders.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>No orders placed yet</h3>
        <p style="margin-bottom: 1rem;">Browse our gadget store and check out with PayMongo when you're ready.</p>
        <a href="/app/store.html" class="btn btn-secondary">Browse Store</a>
      </div>
    `;
    return;
  }

  container.innerHTML = orders
    .map((order) => {
      const dateStr = new Date(order.created_at).toLocaleDateString('en-PH', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      const itemsHtml = (order.order_items ?? [])
        .map(
          (item) => `
          <div class="order-item-snippet">
            <span>${escapeHtml(item.product_name)} × ${item.quantity}</span>
            <strong>${formatPeso(Number(item.line_total))}</strong>
          </div>
        `,
        )
        .join('');

      return `
        <article class="order-history-card">
          <div class="order-card-header">
            <div>
              <span class="order-card-id">#${escapeHtml(order.order_number)}</span>
              <span class="order-card-date">• ${escapeHtml(dateStr)}</span>
            </div>
            <div style="display: flex; gap: 0.45rem;">
              <span class="status-badge status-${escapeHtml(order.payment_status)}">Payment: ${escapeHtml(order.payment_status)}</span>
              <span class="status-badge status-${escapeHtml(order.fulfillment_status)}">${escapeHtml(order.fulfillment_status)}</span>
            </div>
          </div>
          <div>${itemsHtml}</div>
          <div class="order-card-footer">
            <span style="color: var(--color-text-muted);">Ship to: ${escapeHtml(order.shipping_address)}</span>
            <strong>Total: ${formatPeso(Number(order.total_amount))}</strong>
          </div>
        </article>
      `;
    })
    .join('');
}

async function initProfilePage(): Promise<void> {
  if (!document.getElementById('profile-page-root')) return;

  const session = await getSession();
  if (!session) {
    window.location.href = '/app/auth.html?next=/app/profile.html';
    return;
  }

  await initSharedLayout();

  const params = new URLSearchParams(window.location.search);
  const checkoutState = params.get('checkout');
  const checkoutOrderId = params.get('order_id');

  if (checkoutState === 'success' && checkoutOrderId) {
    try {
      const headers = await getAuthHeaders();
      const resp = await fetch(`/api/create-checkout?order_id=${encodeURIComponent(checkoutOrderId)}`, {
        method: 'GET',
        headers,
      });
      if (resp.ok) {
        const result = (await resp.json()) as { paymentStatus?: string };
        if (result.paymentStatus === 'paid') {
          clearCart();
          showToast('Salamat! Your PayMongo payment is confirmed.', 'success');
        }
      }
    } catch {
      // Non-fatal: webhook will still reconcile order status.
    }
  }

  const profile = await getCurrentUserProfile();
  const displayName = profile?.full_name || session.user.email || 'SHOPYEAH Member';
  const initials = displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();

  const initialsEl = document.getElementById('profile-initials');
  const sidebarNameEl = document.getElementById('sidebar-user-name');
  const sidebarEmailEl = document.getElementById('sidebar-user-email');
  const sidebarRoleEl = document.getElementById('sidebar-user-role');
  const adminBtn = document.getElementById('profile-admin-btn');

  if (initialsEl) initialsEl.textContent = initials || 'SY';
  if (sidebarNameEl) sidebarNameEl.textContent = displayName;
  if (sidebarEmailEl) sidebarEmailEl.textContent = session.user.email || '';
  if (sidebarRoleEl) sidebarRoleEl.textContent = profile?.role === 'admin' ? 'Administrator' : 'Verified Customer';
  if (adminBtn && profile?.role === 'admin') adminBtn.hidden = false;

  (document.getElementById('profile-name') as HTMLInputElement).value = profile?.full_name || '';
  (document.getElementById('profile-phone') as HTMLInputElement).value = profile?.phone || '';
  (document.getElementById('profile-email') as HTMLInputElement).value = session.user.email || '';

  const addr: DeliveryAddress = profile?.default_address ?? {};
  (document.getElementById('address-street') as HTMLInputElement).value = addr.street || '';
  (document.getElementById('address-barangay') as HTMLInputElement).value = addr.barangay || '';
  (document.getElementById('address-city') as HTMLInputElement).value = addr.city || '';
  (document.getElementById('address-province') as HTMLInputElement).value = addr.province || '';
  (document.getElementById('address-zip') as HTMLInputElement).value = addr.zip || '';

  document.querySelectorAll<HTMLButtonElement>('.profile-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab') || 'personal';
      activateTab(target);
    });
  });

  const initialTab = params.get('tab');
  if (initialTab && ['personal', 'address', 'orders', 'security'].includes(initialTab)) {
    activateTab(initialTab);
  }

  await renderOrders(session.user.id);

  document.getElementById('profile-personal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fullName = (document.getElementById('profile-name') as HTMLInputElement).value.trim();
    const phone = (document.getElementById('profile-phone') as HTMLInputElement).value.trim();

    if (!fullName) {
      showToast('Full name is required.', 'error');
      return;
    }

    const { error } = await supabase
      .from('profiles')
      .update({ full_name: fullName, phone })
      .eq('id', session.user.id);

    if (error) {
      showToast(error.message, 'error');
      return;
    }

    if (sidebarNameEl) sidebarNameEl.textContent = fullName;
    showToast('Personal details updated.', 'success');
  });

  document.getElementById('profile-address-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const defaultAddress: DeliveryAddress = {
      street: (document.getElementById('address-street') as HTMLInputElement).value.trim(),
      barangay: (document.getElementById('address-barangay') as HTMLInputElement).value.trim(),
      city: (document.getElementById('address-city') as HTMLInputElement).value.trim(),
      province: (document.getElementById('address-province') as HTMLInputElement).value.trim(),
      zip: (document.getElementById('address-zip') as HTMLInputElement).value.trim(),
    };

    const { error } = await supabase
      .from('profiles')
      .update({ default_address: defaultAddress })
      .eq('id', session.user.id);

    if (error) {
      showToast(error.message, 'error');
      return;
    }

    showToast('Delivery address saved.', 'success');
  });

  document.getElementById('profile-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPassword = (document.getElementById('new-password') as HTMLInputElement).value;
    if (newPassword.length < 8) {
      showToast('Password must be at least 8 characters.', 'error');
      return;
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      showToast(error.message, 'error');
      return;
    }

    (document.getElementById('new-password') as HTMLInputElement).value = '';
    showToast('Password updated successfully.', 'success');
  });

  document.getElementById('profile-btn-logout')?.addEventListener('click', async () => {
    await signOut();
    window.location.href = '/app/auth.html';
  });
}

void initProfilePage();
