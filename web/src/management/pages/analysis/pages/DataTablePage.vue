<template>
  <div class="data-table-page">
    <template v-if="tableData.total">
      <div class="menus">
        <el-button type="primary" :loading="isDownloading" @click="onDownload"
          >导出全部数据</el-button
        >
        <el-button @click="openShareDialog">公开结果页</el-button>
        <el-switch
          class="desensitize-switch"
          :model-value="isShowOriginData"
          active-text="是否展示原数据"
          @input="onIsShowOriginChange"
        >
        </el-switch>
      </div>
    </template>

    <template v-if="tableData.total">
      <DataTable :main-table-loading :table-data />
      <el-pagination
        background
        layout="prev, pager, next"
        popper-class="analysis-pagination"
        :total="tableData.total"
        @current-change="handleCurrentChange"
      >
      </el-pagination>
    </template>
    <div v-else>
      <EmptyIndex :data="noDataConfig" />
    </div>

    <el-dialog v-model="downloadDialogVisible" title="导出确认" width="500" style="padding: 40px">
      <el-form :model="downloadForm" label-width="100px" label-position="left">
        <el-form-item label="文件格式">
          <el-radio-group v-model="downloadForm.format">
            <el-radio value="xlsx">Excel（.xlsx）</el-radio>
            <el-radio value="csv">CSV（.csv，带 BOM，Excel 不乱码）</el-radio>
            <el-radio value="sav">SPSS（.sav）</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="导出内容">
          <el-radio-group v-model="downloadForm.isMasked">
            <el-radio :value="true">脱敏数据</el-radio>
            <el-radio :value="false">原回收数据</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="样本范围">
          <el-checkbox v-model="downloadForm.onlyValid">
            只导出有效答卷（排除已判无效）
          </el-checkbox>
        </el-form-item>
        <div class="download-tips">
          <div>注：</div>
          <div>
            <p>推荐优先下载脱敏数据，如手机号：1***3。</p>
            <p>原回收数据可能存在敏感信息，请谨慎下载。</p>
          </div>
        </div>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button @click="downloadDialogVisible = false">取消</el-button>
          <el-button type="primary" @click="confirmDownload()"> 确认 </el-button>
        </div>
      </template>
    </el-dialog>
    <!-- 公开结果页（P0-4） -->
    <el-dialog v-model="shareDialogVisible" title="公开结果页" width="540">
      <div class="share-conf">
        <p class="share-conf__desc">
          开启后会生成一个<strong>不需要登录</strong>的链接，任何拿到链接的人都能看到<strong>选择题类的汇总统计</strong>。
          填空题等自由文本一律不展示，也不会暴露任何一份答卷的明细。
        </p>
        <el-form label-width="96px" label-position="left">
          <el-form-item label="开启分享">
            <el-switch v-model="shareForm.enabled" />
          </el-form-item>
          <el-form-item label="访问密码">
            <el-input
              v-model="shareForm.password"
              placeholder="留空表示不需要密码"
              show-password
            />
          </el-form-item>
          <el-form-item label="展示标题">
            <el-input v-model="shareForm.title" placeholder="留空则使用问卷标题" />
          </el-form-item>
        </el-form>
        <div v-if="shareForm.token" class="share-conf__link">
          <el-input :model-value="shareUrl" readonly />
          <el-button type="primary" plain @click="copyShareUrl">复制链接</el-button>
        </div>
      </div>
      <template #footer>
        <el-button @click="shareDialogVisible = false">关闭</el-button>
        <el-button type="primary" :loading="shareSaving" @click="saveShare">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { reactive, ref, computed, toRefs, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import 'element-plus/theme-chalk/src/message.scss'
import EmptyIndex from '@/management/components/EmptyIndex.vue'
import { getRecycleList } from '@/management/api/analysis'
import { noDataConfig } from '@/management/config/analysisConfig'
import DataTable from '../components/DataTable.vue'
import { createDownloadTask, getDownloadTask } from '@/management/api/download'
import { getShareInfo, updateShare } from '@/management/api/responseManage'

const dataTableState = reactive({
  mainTableLoading: false,
  tableData: {
    total: 0,
    listHead: [],
    listBody: []
  },
  currentPage: 1,
  isShowOriginData: false,
  tmpIsShowOriginData: false,
  isDownloading: false,
  downloadDialogVisible: false,
  downloadForm: {
    isMasked: true,
    // 导出格式：xlsx / csv / sav(SPSS)
    format: 'xlsx',
    // 默认只导有效答卷 —— 被判无效的样本不该悄悄混进研究数据里
    onlyValid: true
  }
})

const { mainTableLoading, tableData, isShowOriginData, downloadDialogVisible, isDownloading } =
  toRefs(dataTableState)
const downloadForm = dataTableState.downloadForm

const route = useRoute()

/* ---------- 公开结果页（P0-4） ---------- */
const shareDialogVisible = ref(false)
const shareSaving = ref(false)
const shareForm = reactive({
  enabled: false,
  password: '',
  title: '',
  token: ''
})

const shareUrl = computed(() => {
  if (!shareForm.token) {
    return ''
  }
  // 公开页在 render 端，路径 /render/share/<token>
  return `${window.location.origin}/render/share/${shareForm.token}`
})

async function openShareDialog() {
  shareDialogVisible.value = true
  try {
    const res = await getShareInfo({ surveyId: route.params.id })
    if (res.code === 200) {
      shareForm.enabled = Boolean(res.data?.enabled)
      shareForm.password = res.data?.password || ''
      shareForm.title = res.data?.title || ''
      shareForm.token = res.data?.token || ''
    }
  } catch (e) {
    /* 首次开启时没有记录，忽略 */
  }
}

async function saveShare() {
  shareSaving.value = true
  try {
    const res = await updateShare({
      surveyId: route.params.id,
      enabled: shareForm.enabled,
      password: shareForm.password,
      title: shareForm.title
    })
    if (res.code === 200) {
      shareForm.token = res.data?.token || shareForm.token
      shareForm.enabled = Boolean(res.data?.enabled ?? shareForm.enabled)
      ElMessage.success(shareForm.enabled ? '已开启公开结果页' : '已关闭公开结果页')
    } else {
      ElMessage.error(res?.errmsg || '保存失败')
    }
  } catch (e) {
    ElMessage.error('保存失败')
  } finally {
    shareSaving.value = false
  }
}

async function copyShareUrl() {
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    ElMessage.success('链接已复制')
  } catch (e) {
    ElMessage.warning('复制失败，请手动选择链接复制')
  }
}

const formatHead = (listHead) => {
  const head = []

  listHead.forEach((headItem) => {
    head.push({
      field: headItem.field,
      title: headItem.title
    })

    if (headItem.othersCode?.length) {
      headItem.othersCode.forEach((item) => {
        head.push({
          field: item.code,
          title: `${headItem.title}-${item.option}`
        })
      })
    }
  })

  return head
}

const onIsShowOriginChange = async (data) => {
  if (dataTableState.mainTableLoading) {
    return
  }
  dataTableState.tmpIsShowOriginData = data
  await init()
  dataTableState.isShowOriginData = data
}

const handleCurrentChange = async (page) => {
  if (dataTableState.mainTableLoading) {
    return
  }
  dataTableState.currentPage = page
  await init()
}

const init = async () => {
  if (!route.params.id) {
    ElMessage.error('没有传入问卷参数~')
    return
  }
  dataTableState.mainTableLoading = true
  try {
    const res = await getRecycleList({
      page: dataTableState.currentPage,
      surveyId: route.params.id,
      isMasked: !dataTableState.tmpIsShowOriginData // 发起请求的时候，isShowOriginData还没改变，暂存了一个字段
    })

    if (res.code === 200) {
      const listHead = formatHead(res.data.listHead)
      dataTableState.tableData = { ...res.data, listHead }
      dataTableState.mainTableLoading = false
    }
  } catch (error) {
    ElMessage.error('查询回收数据失败，请重试')
  }
}
onMounted(() => {
  init()
})
const onDownload = async () => {
  dataTableState.downloadDialogVisible = true
}

const confirmDownload = async () => {
  if (isDownloading.value) {
    return
  }
  try {
    isDownloading.value = true
    const createRes = await createDownloadTask({
      surveyId: route.params.id,
      isMasked: downloadForm.isMasked
    })
    dataTableState.downloadDialogVisible = false
    if (createRes.code !== 200) {
      ElMessage.error('导出失败，请重试')
    }
    ElMessage.success(`下载文件计算中，可前往“下载中心”查看`)
    try {
      const taskInfo = await checkIsTaskFinished(createRes.data.taskId)
      if (taskInfo.url) {
        window.open(taskInfo.url)
        ElMessage.success('导出成功')
      }
    } catch (error) {
      ElMessage.error('导出失败，请重试')
    }
  } catch (error) {
    ElMessage.error('导出失败，请重试')
  } finally {
    isDownloading.value = false
  }
}

const checkIsTaskFinished = (taskId) => {
  return new Promise((resolve, reject) => {
    const run = () => {
      getDownloadTask(taskId).then((res) => {
        if (res.code === 200 && res.data) {
          const status = res.data.status
          if (status === 'new' || status === 'computing') {
            setTimeout(() => {
              run()
            }, 5000)
          } else {
            resolve(res.data)
          }
        } else {
          reject('导出失败')
        }
      })
    }
    run()
  })
}
</script>

<style lang="scss" scoped>
.share-conf {
  &__desc {
    margin: 0 0 16px;
    padding: 12px 14px;
    font-size: 13px;
    line-height: 1.7;
    color: #5a5d68;
    background: #f7fdfc;
    border: 1px solid #d9f2ee;
    border-radius: var(--sk-r-sm);

    strong {
      color: var(--sk-teal-deep, #2fa596);
    }
  }

  &__link {
    display: flex;
    gap: 10px;
    margin-top: 8px;
  }
}

.data-table-page {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.download-tips {
  display: flex;
  color: #ec4e29;
}

.menus {
  margin-bottom: 20px;
}

:deep(.el-pagination) {
  margin-top: 20px;
  display: flex;
  justify-content: flex-end;
}

.data-list {
  margin-bottom: 20px;
}

.desensitize-switch {
  float: right;
}
</style>
