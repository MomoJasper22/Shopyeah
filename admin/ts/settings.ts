import { DEFAULT_CMS_BLOCKS } from '../../app/ts/cmsRenderer';
import { supabase } from '../../app/ts/supabaseClient';
import type { Profile, StoreSettings } from '../../app/ts/types';
import { requireAdminPage, showAdminToast, uploadSiteAsset } from './rbacGuard';

let currentAdmin: Profile | null = null;

async function initAdminSettings(): Promise<void> {
  if (!document.getElementById('admin-settings-root')) return;

  currentAdmin = await requireAdminPage();
  if (!currentAdmin) return;

  (document.getElementById('admin-full-name') as HTMLInputElement).value = currentAdmin.full_name || '';
  (document.getElementById('admin-phone') as HTMLInputElement).value = currentAdmin.phone || '';
  (document.getElementById('admin-avatar-url') as HTMLInputElement).value = currentAdmin.avatar_url || '';

  const { data: settingsRow } = await supabase
    .from('site_content')
    .select('content')
    .eq('key', 'store_settings')
    .maybeSingle();

  const settings: StoreSettings = {
    ...DEFAULT_CMS_BLOCKS.store_settings.content,
    ...((settingsRow?.content as Partial<StoreSettings> | undefined) ?? {}),
  };

  (document.getElementById('set-store-name') as HTMLInputElement).value = settings.store_name;
  (document.getElementById('set-currency') as HTMLInputElement).value = settings.currency_symbol;
  (document.getElementById('set-free-ship') as HTMLInputElement).value = String(settings.free_shipping_threshold);
  (document.getElementById('set-ship-fee') as HTMLInputElement).value = String(settings.standard_shipping_fee);
  (document.getElementById('set-promo-code') as HTMLInputElement).value = settings.promo_code;
  (document.getElementById('set-promo-discount') as HTMLInputElement).value = String(settings.promo_discount_amount);

  document.getElementById('admin-avatar-file')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      showAdminToast('Uploading profile photo...', 'info');
      const publicUrl = await uploadSiteAsset(file, 'avatars');
      (document.getElementById('admin-avatar-url') as HTMLInputElement).value = publicUrl;
      showAdminToast('Photo uploaded. Click Save Profile to apply.', 'success');
    } catch (err) {
      showAdminToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    }
  });

  document.getElementById('admin-profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentAdmin) return;

    const full_name = (document.getElementById('admin-full-name') as HTMLInputElement).value.trim();
    const phone = (document.getElementById('admin-phone') as HTMLInputElement).value.trim();
    const avatar_url = (document.getElementById('admin-avatar-url') as HTMLInputElement).value.trim() || null;

    if (!full_name) {
      showAdminToast('Display name is required.', 'error');
      return;
    }

    const { error } = await supabase
      .from('profiles')
      .update({ full_name, phone, avatar_url })
      .eq('id', currentAdmin.id);

    if (error) {
      showAdminToast(error.message, 'error');
      return;
    }

    const nameEl = document.getElementById('admin-sidebar-name');
    if (nameEl) nameEl.textContent = full_name;
    showAdminToast('Admin profile updated.', 'success');
  });

  document.getElementById('admin-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPassword = (document.getElementById('admin-new-password') as HTMLInputElement).value;
    if (newPassword.length < 8) {
      showAdminToast('Password must be at least 8 characters.', 'error');
      return;
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      showAdminToast(error.message, 'error');
      return;
    }

    (document.getElementById('admin-new-password') as HTMLInputElement).value = '';
    showAdminToast('Password updated successfully.', 'success');
  });

  document.getElementById('admin-store-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const updatedSettings: StoreSettings = {
      store_name: (document.getElementById('set-store-name') as HTMLInputElement).value.trim() || 'SHOPYEAH',
      currency_symbol: (document.getElementById('set-currency') as HTMLInputElement).value.trim() || '₱',
      free_shipping_threshold: Number((document.getElementById('set-free-ship') as HTMLInputElement).value),
      standard_shipping_fee: Number((document.getElementById('set-ship-fee') as HTMLInputElement).value),
      promo_code: (document.getElementById('set-promo-code') as HTMLInputElement).value.trim().toUpperCase(),
      promo_discount_amount: Number((document.getElementById('set-promo-discount') as HTMLInputElement).value),
    };

    const { error } = await supabase.from('site_content').upsert(
      {
        key: 'store_settings',
        section_label: 'Store Settings',
        content: updatedSettings,
        is_visible: true,
        sort_order: 9,
        updated_by: currentAdmin?.id ?? null,
      },
      { onConflict: 'key' },
    );

    if (error) {
      showAdminToast(error.message, 'error');
      return;
    }

    showAdminToast('Store settings saved.', 'success');
  });
}

void initAdminSettings();
