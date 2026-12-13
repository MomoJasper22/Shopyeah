import { defineConfig, loadEnv } from 'vite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const HTML_ENTRY_FILES = [
  'index.html',
  'product.html',
  'cart.html',
  'auth.html',
  'profile.html',
  'aboutus.html',
  'contact.html',
  'mobile/index.html',
  'mobile/product.html',
  'mobile/cart.html',
  'mobile/auth.html',
  'mobile/profile.html',
  'mobile/aboutus.html',
  'mobile/contact.html',
  'admin/index.html',
  'admin/products.html',
  'admin/orders.html',
  'admin/ledger.html',
  'admin/users.html',
  'admin/support.html',
  'admin/edit-page.html',
  'admin/profile.html',
  'admin/mobile/index.html',
  'admin/mobile/products.html',
  'admin/mobile/orders.html',
  'admin/mobile/ledger.html',
  'admin/mobile/users.html',
  'admin/mobile/support.html',
  'admin/mobile/edit-page.html',
  'admin/mobile/profile.html',
];

function collectHtmlInputs(): Record<string, string> {
  const inputs: Record<string, string> = {};
  for (const relPath of HTML_ENTRY_FILES) {
    const absPath = resolve(process.cwd(), relPath);
    if (existsSync(absPath)) {
      const key = relPath.replace(/\.html$/, '').replace(/[\\/]/g, '_');
      inputs[key] = absPath;
    }
  }
  return inputs;
}

function copyRootStaticAssetsPlugin() {
  return {
    name: 'copy-root-static-assets',
    closeBundle() {
      const outDir = resolve(process.cwd(), 'dist');
      if (!existsSync(outDir)) {
        mkdirSync(outDir, { recursive: true });
      }
      for (const file of ['favicon.ico', 'logo.svg']) {
        const src = resolve(process.cwd(), file);
        if (existsSync(src)) {
          copyFileSync(src, resolve(outDir, file));
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  const supabaseUrl = env.SUPABASE_URL || process.env.SUPABASE_URL || '';
  const supabasePublishableKey =
    env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '';

  if (!supabaseUrl || !supabasePublishableKey) {
    console.warn(
      '[SHOPYEAH BUILD WARNING] SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY is empty during vite build. Configure them in Vercel Project Settings -> Environment Variables.'
    );
  }

  return {
    root: '.',
    publicDir: false,
    define: {
      'import.meta.env.PUBLIC_SUPABASE_URL': JSON.stringify(supabaseUrl),
      'import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(supabasePublishableKey),
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        input: collectHtmlInputs(),
      },
    },
    plugins: [copyRootStaticAssetsPlugin()],
  };
});
