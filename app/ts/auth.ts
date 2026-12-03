import { getSafeNextUrl, initSharedLayout, showToast } from './layout';
import { getCurrentUserProfile, getSession, signOut, supabase } from './supabaseClient';

function setFormError(el: HTMLElement | null, message: string): void {
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = message;
}

function setBusy(button: HTMLButtonElement | null, busy: boolean, label: string): void {
  if (!button) return;
  button.disabled = busy;
  button.textContent = label;
}

async function resolvePostAuthDestination(): Promise<string> {
  const profile = await getCurrentUserProfile();
  const explicitNext = new URLSearchParams(window.location.search).get('next');
  if (explicitNext) {
    return getSafeNextUrl('/app/profile.html');
  }
  if (profile?.role === 'admin') {
    return '/admin/index.html';
  }
  return '/app/profile.html';
}

async function initAuthPage(): Promise<void> {
  await initSharedLayout();

  const tabLogin = document.getElementById('tab-login') as HTMLButtonElement | null;
  const tabRegister = document.getElementById('tab-register') as HTMLButtonElement | null;
  const loginForm = document.getElementById('login-form') as HTMLFormElement | null;
  const registerForm = document.getElementById('register-form') as HTMLFormElement | null;
  const authFormsWrap = document.getElementById('auth-forms');
  const signedInWrap = document.getElementById('auth-signed-in');
  const titleEl = document.getElementById('auth-title');
  const subtitleEl = document.getElementById('auth-subtitle');

  const loginErrorEl = document.getElementById('login-error');
  const registerErrorEl = document.getElementById('register-error');
  const loginSubmitBtn = document.getElementById('btn-login-submit') as HTMLButtonElement | null;
  const registerSubmitBtn = document.getElementById('btn-register-submit') as HTMLButtonElement | null;

  function switchTab(mode: 'login' | 'register'): void {
    const isLogin = mode === 'login';
    if (tabLogin) tabLogin.setAttribute('aria-selected', String(isLogin));
    if (tabRegister) tabRegister.setAttribute('aria-selected', String(!isLogin));
    if (loginForm) loginForm.hidden = !isLogin;
    if (registerForm) registerForm.hidden = isLogin;
    if (titleEl) titleEl.textContent = isLogin ? 'Welcome back' : 'Create your account';
    if (subtitleEl) {
      subtitleEl.textContent = isLogin
        ? 'Sign in to check out faster and track your orders.'
        : 'Sign up once—you will be signed in immediately.';
    }
    setFormError(loginErrorEl, '');
    setFormError(registerErrorEl, '');
  }

  tabLogin?.addEventListener('click', () => switchTab('login'));
  tabRegister?.addEventListener('click', () => switchTab('register'));

  const initialTab = new URLSearchParams(window.location.search).get('tab');
  switchTab(initialTab === 'register' ? 'register' : 'login');

  const session = await getSession();
  if (session) {
    const profile = await getCurrentUserProfile();
    if (authFormsWrap) authFormsWrap.hidden = true;
    if (signedInWrap) signedInWrap.hidden = false;
    if (titleEl) titleEl.textContent = 'You are signed in';
    if (subtitleEl) subtitleEl.textContent = 'Continue shopping or manage your account settings.';

    const nameSpan = document.getElementById('signed-in-name');
    const emailSpan = document.getElementById('signed-in-email');
    const adminLink = document.getElementById('signed-in-admin-link');

    if (nameSpan) nameSpan.textContent = profile?.full_name || session.user.email || 'Member';
    if (emailSpan) emailSpan.textContent = session.user.email || '';
    if (adminLink && profile?.role === 'admin') {
      adminLink.hidden = false;
    }

    document.getElementById('btn-auth-logout')?.addEventListener('click', async () => {
      await signOut();
      window.location.reload();
    });
    return;
  }

  loginForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(loginErrorEl, '');

    const email = (document.getElementById('login-email') as HTMLInputElement).value.trim();
    const password = (document.getElementById('login-password') as HTMLInputElement).value;

    if (!email || !password) {
      setFormError(loginErrorEl, 'Please enter both your email and password.');
      return;
    }

    setBusy(loginSubmitBtn, true, 'Signing in...');
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.session) {
      setBusy(loginSubmitBtn, false, 'Sign in');
      setFormError(loginErrorEl, error?.message || 'Invalid email or password.');
      return;
    }

    showToast('Welcome back to SHOPYEAH!', 'success');
    window.location.href = await resolvePostAuthDestination();
  });

  registerForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormError(registerErrorEl, '');

    const fullName = (document.getElementById('register-name') as HTMLInputElement).value.trim();
    const email = (document.getElementById('register-email') as HTMLInputElement).value.trim();
    const phone = (document.getElementById('register-phone') as HTMLInputElement).value.trim();
    const password = (document.getElementById('register-password') as HTMLInputElement).value;
    const confirm = (document.getElementById('register-confirm') as HTMLInputElement).value;

    if (!fullName || !email || !phone) {
      setFormError(registerErrorEl, 'Please fill out your full name, email, and mobile number.');
      return;
    }
    if (password.length < 8) {
      setFormError(registerErrorEl, 'Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirm) {
      setFormError(registerErrorEl, 'Passwords do not match.');
      return;
    }

    setBusy(registerSubmitBtn, true, 'Creating account...');
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          phone,
        },
      },
    });

    if (error) {
      setBusy(registerSubmitBtn, false, 'Create account');
      setFormError(registerErrorEl, error.message);
      return;
    }

    if (!data.session) {
      setBusy(registerSubmitBtn, false, 'Create account');
      setFormError(
        registerErrorEl,
        'Account created, but Supabase Email Confirmation is still enabled. Disable "Confirm email" in Supabase Auth settings for instant login.',
      );
      return;
    }

    showToast('Account created! Welcome to SHOPYEAH.', 'success');
    window.location.href = await resolvePostAuthDestination();
  });
}

void initAuthPage();
