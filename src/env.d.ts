/// <reference types="vite/client" />
declare const __KATAGO_ASSET_SIZES__: { model: number; wasm: number }

interface ImportMetaEnv {
  /** スマート棋譜のURL（既定 https://kifu.tsumego.jp） */
  readonly VITE_KIFU_LAB_ORIGIN?: string
}
