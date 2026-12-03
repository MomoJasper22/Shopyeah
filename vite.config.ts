import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const candidateInputs: Record<string, string> = {
  appIndex: resolve(__dirname, 'app/index.html'),
  appAuth: resolve(__dirname, 'app/auth.html'),
  appStore: resolve(__dirname, 'app/store.html'),
  appProfile: resolve(__dirname, 'app/profile.html'),
  adminIndex: resolve(__dirname, 'admin/index.html'),
  adminEditPage: resolve(__dirname, 'admin/edit-page.html'),
  adminProfile: resolve(__dirname, 'admin/profile.html'),
};

const activeInputs = Object.fromEntries(
  Object.entries(candidateInputs).filter(([, filePath]) => existsSync(filePath)),
);

export default defineConfig({
  publicDir: 'public',
  // Strictly allow only public client variables so secret keys can never enter browser bundles.
  envPrefix: ['VITE_', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY'],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: activeInputs,
    },
  },
});
