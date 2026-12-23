import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite';
import adminActionHandler from './api/admin-action';
import ordersHandler from './api/orders';
import productsHandler from './api/products';
import categoriesHandler from './api/categories';

const MAX_API_BODY_BYTES = 8 * 1024 * 1024; // 8MB (supports product image uploads)

function readJsonBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_API_BODY_BYTES) {
        reject(Object.assign(new Error('Request payload too large.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON request body.'), { statusCode: 400 }));
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function createServerlessResponseAdapter(res: ServerResponse) {
  let statusCode = 200;
  const adapter = {
    status(code: number) {
      statusCode = code;
      res.statusCode = code;
      return adapter;
    },
    setHeader(name: string, value: string) {
      if (!res.headersSent) {
        res.setHeader(name, value);
      }
    },
    json(data: any) {
      if (res.writableEnded) return;
      res.statusCode = statusCode;
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify(data));
    },
    end(chunk?: any) {
      if (res.writableEnded) return;
      res.statusCode = statusCode;
      res.end(chunk);
    },
  };
  return adapter;
}

const API_ROUTE_MAP: Record<string, { file: string; staticHandler: any }> = {
  '/api/admin-action': { file: '/api/admin-action.ts', staticHandler: adminActionHandler },
  '/api/orders': { file: '/api/orders.ts', staticHandler: ordersHandler },
  '/api/products': { file: '/api/products.ts', staticHandler: productsHandler },
  '/api/categories': { file: '/api/categories.ts', staticHandler: categoriesHandler },
};

function attachApiAndAdminMiddleware(
  middlewares: ViteDevServer['middlewares'],
  ssrLoadModule?: (url: string) => Promise<Record<string, any>>
) {
  middlewares.use(async (req, res, next) => {
    const url = req.url || '';
    const pathOnly = url.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';

    const routeEntry = API_ROUTE_MAP[pathOnly];
    if (routeEntry) {
      const resAdapter = createServerlessResponseAdapter(res);
      try {
        const body =
          req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH'
            ? await readJsonBody(req)
            : {};

        let handler = routeEntry.staticHandler;
        if (ssrLoadModule) {
          try {
            const mod = await ssrLoadModule(routeEntry.file);
            if (typeof mod?.default === 'function') {
              handler = mod.default;
            }
          } catch {
            // Fall back to statically imported handler
          }
        }

        if (typeof handler !== 'function') {
          resAdapter.status(500).json({ error: `API handler for ${pathOnly} failed to load.` });
          return;
        }

        const queryObj: Record<string, string> = {};
        try {
          const parsed = new URL(url, 'http://localhost');
          parsed.searchParams.forEach((v, k) => {
            queryObj[k] = v;
          });
        } catch {}

        await handler(
          {
            method: req.method,
            headers: req.headers,
            body,
            query: queryObj,
          },
          resAdapter
        );
        return;
      } catch (err: any) {
        const code = Number(err?.statusCode || 500);
        resAdapter.status(code).json({
          error: err?.message || `API middleware error on ${pathOnly}.`,
        });
        return;
      }
    }

    // Dedicated /admin entry point rewrite
    if (pathOnly === '/admin' || pathOnly.startsWith('/admin/')) {
      req.url = '/admin.html';
    }
    next();
  });
}

export default defineConfig(({ mode }) => {
  // Load server-side env vars (.env / .env.local) into Node process.env ONLY.
  // Vite still only exposes VITE_* variables to the client browser bundle.
  const loadedEnv = loadEnv(mode, process.cwd(), '');
  for (const [key, value] of Object.entries(loadedEnv)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'api-serverless-and-admin-rewrite',
        configureServer(server: ViteDevServer) {
          attachApiAndAdminMiddleware(server.middlewares, (file) => server.ssrLoadModule(file));
        },
        configurePreviewServer(server: PreviewServer) {
          attachApiAndAdminMiddleware(server.middlewares);
        },
      },
    ],
    esbuild: {
      drop: mode === 'production' ? ['console', 'debugger'] : [],
    },
    build: {
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        input: {
          main: path.resolve(import.meta.dirname, 'index.html'),
          admin: path.resolve(import.meta.dirname, 'admin.html'),
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
        react: path.resolve(import.meta.dirname, 'node_modules/react'),
        'react-dom': path.resolve(import.meta.dirname, 'node_modules/react-dom'),
      },
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'framer-motion', 'motion/react', 'motion'],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
