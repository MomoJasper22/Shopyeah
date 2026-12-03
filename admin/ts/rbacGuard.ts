import { getCurrentUserProfile, getSession, signOut, supabase } from '../../app/ts/supabaseClient';
import type { Profile } from '../../app/ts/types';

export function showAdminToast(message: string, variant: 'success' | 'error' | 'info' = 'info'): void {
  let container = document.getElementById('admin-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'admin-toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${variant}`;
  toast.textContent = message;
  container.appendChild(toast);

  window.setTimeout(() => {
    toast.remove();
  }, 3400);
}

/** Upload an image file directly into the Supabase `site-assets` bucket and return its public URL. */
export async function uploadSiteAsset(file: File, folder: string): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-');
  const filePath = `${folder}/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage
    .from('site-assets')
    .upload(filePath, file, { upsert: true });

  if (error) {
    throw new Error(`Upload failed: ${error.message}`);
  }

  const { data } = supabase.storage.from('site-assets').getPublicUrl(filePath);
  return data.publicUrl;
}

/**
 * Enforce strict Admin RBAC on all /admin/* pages before showing content.
 * Populates the shared sidebar user card, mobile drawer toggle, and Logout handler.
 */
export async function requireAdminPage(): Promise<Profile | null> {
  const session = await getSession();
  if (!session) {
    const nextUrl = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.replace(`/app/auth.html?next=${nextUrl}`);
    return null;
  }

  const profile = await getCurrentUserProfile();
  if (!profile || profile.role !== 'admin') {
    window.location.replace('/app/index.html');
    return null;
  }

  document.body.classList.remove('admin-auth-pending');

  const nameEl = document.getElementById('admin-sidebar-name');
  const emailEl = document.getElementById('admin-sidebar-email');
  const avatarEl = document.getElementById('admin-sidebar-avatar');

  const displayName = profile.full_name?.trim() || 'Admin';
  if (nameEl) nameEl.textContent = displayName;
  if (emailEl) emailEl.textContent = profile.email;

  if (avatarEl) {
    if (profile.avatar_url) {
      avatarEl.innerHTML = `<img src="${profile.avatar_url.replaceAll('"', '&quot;')}" alt="Admin avatar" />`;
    } else {
      avatarEl.textContent = displayName.slice(0, 2).toUpperCase();
    }
  }

  const sidebar = document.getElementById('admin-sidebar');
  document.getElementById('admin-mobile-toggle')?.addEventListener('click', () => {
    sidebar?.classList.toggle('is-open');
  });

  document.getElementById('admin-btn-logout')?.addEventListener('click', async () => {
    await signOut();
    window.location.href = '/app/auth.html';
  });

  return profile;
}
