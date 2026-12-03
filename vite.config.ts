import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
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
      fs.cpSync(srcDir, destDir, { recursive: true });
    },
  };
}

function localApiRegisterPlugin(supabaseUrl: string, supabaseSecretKey: string): Plugin {
  return {
    name: 'local-api-register',
    configureServer(server) {
      server.middlewares.use('/api/register', async (req, res, next) => {
        if (req.method !== 'POST') return next();
        try {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
          const admin = createClient(supabaseUrl, supabaseSecretKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          });
          const { data, error } = await admin.auth.admin.createUser({
            email: String(body.email || '').trim().toLowerCase(),
            password: String(body.password || ''),
            email_confirm: true,
            user_metadata: {
              full_name: String(body.full_name || '').trim(),
              phone: String(body.phone || '').replace(/[\s-]/g, ''),
            },
          });
          res.setHeader('Content-Type', 'application/json');
          if (error) {
            res.statusCode = /already|registered|exists/i.test(error.message) ? 409 : 400;
            res.end(JSON.stringify({ error: error.message }));
            return;
          }
          res.statusCode = 200;
          res.end(JSON.stringify({ user: { id: data.user.id, email: data.user.email } }));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Register error' }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const supabaseUrl = env.SUPABASE_URL || process.env.SUPABASE_URL || '';
  const supabaseSecretKey = env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SECRET_KEY || '';

  return {
    publicDir: false,
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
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
    plugins: [copyAssetsPlugin(), localApiRegisterPlugin(supabaseUrl, supabaseSecretKey)],
  };
});
