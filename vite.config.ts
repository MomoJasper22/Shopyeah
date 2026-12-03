import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const HTML_ENTRIES: Record<string, string> = {
  main: 'index.html',
  customerIndex: 'customer/index.html',
  customerProduct: 'customer/product.html',
  customerCart: 'customer/cart.html',
  customerProfile: 'customer/profile.html',
  customerAuth: 'customer/auth.html',
  customerAbout: 'customer/aboutus.html',
  customerContact: 'customer/contact.html',
  customerMobileIndex: 'customer/mobile/index.html',
  customerMobileProduct: 'customer/mobile/product.html',
  customerMobileCart: 'customer/mobile/cart.html',
  customerMobileProfile: 'customer/mobile/profile.html',
  customerMobileAuth: 'customer/mobile/auth.html',
  adminIndex: 'admin/index.html',
  adminEditPage: 'admin/edit-page.html',
  adminProfile: 'admin/profile.html',
  adminMobileIndex: 'admin/mobile/index.html',
  adminMobileEditPage: 'admin/mobile/edit-page.html',
  adminMobileProfile: 'admin/mobile/profile.html',
};

function resolveExistingInputs(): Record<string, string> {
  const inputs: Record<string, string> = {};
  for (const [key, relPath] of Object.entries(HTML_ENTRIES)) {
    const absPath = path.resolve(__dirname, relPath);
    if (fs.existsSync(absPath)) {
      inputs[key] = absPath;
    }
  }
  return inputs;
}

function copyAssetsPlugin(): Plugin {
  return {
    name: 'copy-static-assets',
    writeBundle() {
      const srcDir = path.resolve(__dirname, 'assets');
      const destDir = path.resolve(__dirname, 'dist/assets');
      if (!fs.existsSync(srcDir)) return;
      fs.mkdirSync(destDir, { recursive: true });
      for (const file of fs.readdirSync(srcDir)) {
        fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    publicDir: false,
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(
        env.SUPABASE_URL || process.env.SUPABASE_URL || ''
      ),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(
        env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || ''
      ),
      'import.meta.env.VITE_PAYMONGO_PUBLIC_KEY': JSON.stringify(
        env.NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY || process.env.NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY || ''
      ),
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        input: resolveExistingInputs(),
      },
    },
    plugins: [copyAssetsPlugin()],
  };
});
