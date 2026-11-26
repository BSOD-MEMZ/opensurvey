import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    // 公开结果页：免登录，必须排在 /:surveyId 之前，
    // 否则 'share' 会被当成 surveyId 吞掉
    path: '/share/:token',
    name: 'shareResultPage',
    component: () => import('../pages/ShareResultPage.vue')
  },
  {
    path: '/:surveyId',
    component: () => import('../pages/IndexPage.vue'),
    children: [
      {
        path: '',
        name: 'renderPage',
        component: () => import('../pages/RenderPage.vue')
      },
      {
        path: 'success',
        name: 'successPage',
        component: () => import('../pages/SuccessPage.vue')
      },
      {
        path: 'error',
        name: 'errorPage',
        component: () => import('../pages/ErrorPage.vue')
      }
    ]
  },
  {
    path: '/:catchAll(.*)',
    name: 'emptyPage',
    component: () => import('../pages/EmptyPage.vue')
  }
]
// 兼容预览模式
const base = window.location.pathname.includes('preview') ? 'management/preview' : 'render'
const router = createRouter({
  history: createWebHistory(base),
  routes
})

export default router
