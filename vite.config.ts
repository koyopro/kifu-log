import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'
import { statSync } from 'fs'
import { KATAGO_MODEL } from './src/analysis/model'

/** ブラウザ解析の AI が落とすファイルの大きさ（展開後）。Worker が読み込みの進み具合の分母に使う */
const KATAGO_ASSET_SIZES = {
  model: statSync(resolve(import.meta.dirname, 'public', KATAGO_MODEL.path)).size,
  wasm: statSync(resolve(import.meta.dirname, 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')).size,
}

// onnxruntime-web をマルチスレッドで動かすための cross-origin isolation（本番は vercel.json）
const CROSS_ORIGIN_ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

export default defineConfig({
  define: {
    __KATAGO_ASSET_SIZES__: JSON.stringify(KATAGO_ASSET_SIZES),
  },
  plugins: [vue()],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
      '@ort-dist': resolve(import.meta.dirname, 'node_modules/onnxruntime-web/dist'),
    },
  },
  server: {
    headers: CROSS_ORIGIN_ISOLATION,
    // `vercel dev` で api/ を 3000 番で動かしているとき、画面の開発サーバーから流す
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
  },
  preview: { headers: CROSS_ORIGIN_ISOLATION },
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
  },
})
