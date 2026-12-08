/**
 * サイトに同梱して配っている第三者のソフトウェア・データと、そのライセンス表示（/licenses で出す）。
 * 同梱物を増やしたら（特にブラウザへ配るもの）ここにも足す。
 */
import katagoLicense from './katago.txt?raw'
import onnxruntimeLicense from './onnxruntime.txt?raw'
import modelLicense from '../../public/models/LICENSE.txt?raw'
import vueLicense from '../../node_modules/vue/LICENSE?raw'
import vueRouterLicense from '../../node_modules/vue-router/LICENSE?raw'
import dexieLicense from '../../node_modules/dexie/LICENSE?raw'
import webauthnLicense from '../../node_modules/@simplewebauthn/browser/LICENSE.md?raw'

export interface LicenseNotice {
  name: string
  url: string
  usage: string
  license: string
  text: string
}

export const LICENSE_NOTICES: readonly LicenseNotice[] = [
  {
    name: 'KataGo ニューラルネットワーク（kata1-b10c128-s1141046784-d204142634）',
    url: 'https://katagotraining.org/networks/',
    usage: 'AI解析（各局面の目数の評価）に使うネットワーク。ONNX 形式に変換し、勝率・目数・ownership の部分だけを残して半精度で同梱',
    license: 'CC0（g170 世代）/ KataGo Neural Network License',
    text: modelLicense,
  },
  {
    name: 'KataGo',
    url: 'https://github.com/lightvector/KataGo',
    usage: 'ネットワークへの入力特徴量の作り方（シチョウ探索を含む）と出力の後処理を移植（スマート棋譜から）',
    license: 'MIT License',
    text: katagoLicense,
  },
  {
    name: 'ONNX Runtime Web',
    url: 'https://github.com/microsoft/onnxruntime',
    usage: 'ブラウザ（WebAssembly）でネットワークを動かす推論エンジン',
    license: 'MIT License',
    text: onnxruntimeLicense,
  },
  { name: 'Vue.js', url: 'https://github.com/vuejs/core', usage: '画面の部品', license: 'MIT License', text: vueLicense },
  { name: 'Vue Router', url: 'https://github.com/vuejs/router', usage: '画面の切り替え', license: 'MIT License', text: vueRouterLicense },
  { name: 'Dexie.js', url: 'https://github.com/dexie/Dexie.js', usage: '端末内の保存（IndexedDB）', license: 'Apache License 2.0', text: dexieLicense },
  { name: 'SimpleWebAuthn', url: 'https://github.com/MasterKale/SimpleWebAuthn', usage: 'パスキーでのログイン', license: 'MIT License', text: webauthnLicense },
]
