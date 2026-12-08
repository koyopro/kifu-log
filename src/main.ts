import { createApp } from 'vue'
import App from './App.vue'
import { KIFU_RETURN_KEY, router } from './router'
import './style.css'

// スマート棋譜から戻ってきた棋譜（#sgf=…）は、URLから外して取っておく
// （ログイン画面を挟んでも失わないように。履歴にも残さない）
if (location.pathname === '/import/kifu-lab' && location.hash.includes('sgf=')) {
  sessionStorage.setItem(KIFU_RETURN_KEY, location.hash)
  history.replaceState(null, '', location.pathname)
}

createApp(App).use(router).mount('#app')
