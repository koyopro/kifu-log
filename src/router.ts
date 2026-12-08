import { createRouter, createWebHistory } from 'vue-router'
import { me, refreshMe } from './composables/auth'

export const KIFU_RETURN_KEY = 'goroku:kifuReturn'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./views/DashboardView.vue') },
    { path: '/games', component: () => import('./views/GamesView.vue'), props: (r) => ({ q: r.query.q }) },
    { path: '/games/:id', component: () => import('./views/GameDetailView.vue'), props: true },
    { path: '/analysis', component: () => import('./views/AnalysisView.vue') },
    { path: '/accounts', component: () => import('./views/AccountsView.vue') },
    { path: '/settings', component: () => import('./views/SettingsView.vue') },
    { path: '/import/kifu-lab', component: () => import('./views/KifuReturnView.vue') },
    { path: '/login', component: () => import('./views/LoginView.vue'), meta: { public: true } },
    { path: '/licenses', component: () => import('./views/LicensesView.vue'), meta: { public: true } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach(async (to) => {
  if (!me.value) {
    try {
      await refreshMe()
    } catch {
      me.value = { user: null }
    }
  }
  if (to.meta.public) return true
  if (!me.value?.user) return { path: '/login', query: to.fullPath === '/' ? {} : { next: to.fullPath } }
  return true
})
