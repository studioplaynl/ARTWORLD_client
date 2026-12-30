import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import replace from '@rollup/plugin-replace';
import path from 'path';
import fs from 'fs';

const featuredArtCacheDir = path.resolve(
  __dirname,
  '../ARTWORLD_nakama_server/data/featured-art',
);

function serveFeaturedArtDev() {
  return {
    name: 'serve-featured-art-dev',
    configureServer(server) {
      server.middlewares.use('/featured-art', (req, res, next) => {
        const cleanName = path.basename((req.url || '').split('?')[0]);
        if (!cleanName || cleanName === '.' || cleanName === '..') {
          return next();
        }
        const filePath = path.join(featuredArtCacheDir, cleanName);
        if (!fs.existsSync(filePath)) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        const ext = path.extname(cleanName).toLowerCase();
        const contentType =
          ext === '.webp'
            ? 'image/webp'
            : ext === '.png'
              ? 'image/png'
              : ext === '.json'
                ? 'application/json'
                : 'application/octet-stream';
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  server: {
    proxy: {
      '/api/featured-art': {
        target: 'http://localhost:7350',
        changeOrigin: true,
        rewrite: () => '/v2/rpc/get_featured_art?http_key=defaulthttpkey&unwrap',
      },
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'public'), // output to public folder
    emptyOutDir: false, // don't delete existing files
    rollupOptions: {
      output: {
        entryFileNames: 'index.js',
        chunkFileNames: '[name].js',
        assetFileNames: 'index.[ext]'
      }
    }
  },
  resolve: {
    conditions: ['browser'],
    alias: {
      'svelte-icons': path.resolve(__dirname, 'node_modules/svelte-icons')
    }
  },
  plugins: [
    serveFeaturedArtDev(),
    svelte(),
    replace({
      preventAssignment: true,
      'typeof CANVAS_RENDERER': "'true'",
      'typeof WEBGL_RENDERER': "'true'",
      'typeof EXPERIMENTAL': "'true'",
      'typeof PLUGIN_CAMERA3D': "'false'",
      'typeof PLUGIN_FBINSTANT': "'false'",
      'typeof FEATURE_SOUND': "'true'",
    }),
  ],
  define: {
    __LOADER_TIMEOUT__: 1000  // set the timeout for the reload button in dev mode
  },
});
