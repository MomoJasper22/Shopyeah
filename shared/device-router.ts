const VIEW_PREF_KEY = 'shopyeah_view_pref';

const CUSTOMER_MOBILE_PAGES = new Set([
  'index.html',
  'product.html',
  'cart.html',
  'profile.html',
  'auth.html',
]);

const ADMIN_MOBILE_PAGES = new Set([
  'index.html',
  'edit-page.html',
  'profile.html',
]);

export function isMobileDevice(): boolean {
  const params = new URLSearchParams(window.location.search);
  const override = params.get('view');
  if (override === 'desktop' || override === 'mobile') {
    try {
      sessionStorage.setItem(VIEW_PREF_KEY, override);
    } catch {
      // ignore
    }
    return override === 'mobile';
  }

  try {
    const saved = sessionStorage.getItem(VIEW_PREF_KEY);
    if (saved === 'desktop') return false;
    if (saved === 'mobile') return true;
  } catch {
    // ignore
  }

  const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent
  );
  return uaMobile || window.innerWidth <= 768;
}

export function routeByDevice(): boolean {
  const path = window.location.pathname;
  const search = window.location.search;
  const hash = window.location.hash;
  const mobile = isMobileDevice();

  // Root entrypoint '/' or '/index.html'
  if (path === '/' || path === '/index.html') {
    const target = mobile ? '/customer/mobile/index.html' : '/customer/index.html';
    window.location.replace(`${target}${search}${hash}`);
    return true;
  }

  // Customer Desktop <-> Mobile
  if (path.startsWith('/customer/')) {
    const inMobile = path.startsWith('/customer/mobile/');
    const file = path.split('/').pop() || 'index.html';
    const pageName = file === '' ? 'index.html' : file;

    if (!CUSTOMER_MOBILE_PAGES.has(pageName)) {
      return false;
    }

    if (mobile && !inMobile) {
      window.location.replace(`/customer/mobile/${pageName}${search}${hash}`);
      return true;
    }
    if (!mobile && inMobile) {
      window.location.replace(`/customer/${pageName}${search}${hash}`);
      return true;
    }
    return false;
  }

  // Admin Desktop <-> Mobile
  if (path.startsWith('/admin/')) {
    const inMobile = path.startsWith('/admin/mobile/');
    const file = path.split('/').pop() || 'index.html';
    const pageName = file === '' ? 'index.html' : file;

    if (!ADMIN_MOBILE_PAGES.has(pageName)) {
      return false;
    }

    if (mobile && !inMobile) {
      window.location.replace(`/admin/mobile/${pageName}${search}${hash}`);
      return true;
    }
    if (!mobile && inMobile) {
      window.location.replace(`/admin/${pageName}${search}${hash}`);
      return true;
    }
    return false;
  }

  return false;
}
