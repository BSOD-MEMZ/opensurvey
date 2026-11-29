# AGENTS.md

给在本仓库工作的 AI 代理（以及新加入的人）的操作手册。
**只写会改变你行为的约束**；背景介绍看 [`README.md`](README.md)，历史改造看 [`docs/`](docs/)。

---

## 1. 这是什么

自托管的在线问卷系统（出题 → 投放 → 收答卷 → 统计 → 导出）。
**Fork 自 [`didi/xiaoju-survey`](https://github.com/didi/xiaoju-survey)，本仓库 = 上游 + 大规模改造。**

这条血缘决定了两件最重要的事：

1. **代码有两种风格并存**。上游代码是 `management/*.js` + `materials/*.jsx`（无类型），本仓库新写的部分基本是 `.ts` / `<script setup lang="ts">`。改老文件就跟着老风格，别为了统一而整文件重写。
2. **文档里的"改造记录"比 git log 更可信**。`docs/03` 说"移除 AI"，`docs/19` 说"AI 功能实现" —— 后者才是现状（`server/src/modules/ai/` 是活的，`AIModule` 已注册）。判断某个功能是否存在，**以代码为准，不要只读文档**。

---

## 2. 目录

```
server/          NestJS 后端（端口 3000）
  src/modules/   auth · survey · surveyResponse · message · file · channel · audit · ai · appManager · upgrade
  src/models/    TypeORM 实体（MongoDB），21 个
  src/guards/    authentication / openAuth / session 三个守卫
  src/securityPlugin/  响应加密 + 插件管理器（onModuleInit 里注册）
  src/utils/checkSign.ts  请求签名校验
  scripts/       smoke-test.mjs 等验证脚本（不在 jest 里跑）

web/             Vue 3 前端，**一个仓库两个 MPA 入口**（dev 端口 8080）
  src/management/  管理端（B 端）→ /management
  src/render/      答题端（C 端）→ /render/:surveyPath
  src/materials/   题型注册表 + 动态加载器（上游风格，JS/JSX）
  src/common/      两端共用（背景、逻辑引擎、编辑器壳）

docs/            21 篇改造记录与审计报告，**动大功能前先 grep 这里**
nginx/           Docker 镜像用的反代配置
```

---

## 3. 命令（本机实测过）

**最快的起法：根目录 `dev.cmd`，一条命令拉起 Mongo + 后端 + 前端并打开浏览器。**

```bash
./dev.cmd              # 持久化 Mongo（数据在 .devdata/mongo，重启不丢）+ 后端 + 前端
./dev.cmd -Memory      # 内存 Mongo（重启即清空），等价于后端的 npm run local
./dev.cmd -ServerOnly  # 只起后端
./dev.cmd -WebOnly     # 只起前端
./dev.cmd -NoBrowser   # 不自动开浏览器
./dev.cmd -Stop        # 停掉它起的所有进程
```

它会自动复用已经在跑的端口，缺 `node_modules` 会直接报错提示，不会静默失败。
Mongo 用的是 `mongodb-memory-server` 缓存里的 mongod 二进制（本机没装 mongod，也不需要装）。

手工分开起：

```bash
# 后端 —— 日常开发用这个，会拉起内存版 MongoDB，不用装 mongo
cd server && npm run local          # 日志里会打印随机 mongo 端口 + http://127.0.0.1:3000

# 后端 —— 连真实 MongoDB（dev.cmd 默认就是这条路，配合它起的 27017）
cd server && npm run dev

# 前端
cd web && npx vite --host 127.0.0.1 --port 8080
#        ^ 不要用 npm run serve，它是 vite --open，无桌面环境会报错

# 构建
cd server && npm run build          # → dist/main.js
cd web && npm run build-only        # 只出产物，快
cd web && npm run build             # = vue-tsc 类型检查 + build-only，**上游代码有类型告警，会红**

# 测试
cd server && npm test               # jest，57 个 spec
cd server && MONGO_URL=mongodb://127.0.0.1:<端口>/ node scripts/smoke-test.mjs   # 端到端 27 项

# Lint（注意：两个 lint 脚本都带 --fix，会直接改文件）
cd server && npm run lint
cd web && npm run lint
```

**前端没有单元测试**（0 个）。改动答题端/编辑器的行为，用 `server/scripts/smoke-test.mjs` 或手点验证，别假设"类型过了就是对的"。

---

## 4. 请求链路（必须照着走）

**只有「提交答卷」这一条链路做了签名 + RSA**，管理端是普通 Bearer token 请求。别把两件事混在一起看：

```
答题端提交  POST /api/surveyResponse/createResponse
  render/api/base.js 拦截器加 sign = sha256(升序 key 拼接 + 时间戳) + "." + 时间戳
  → RSA 加密 data（encryptType=rsa）
  → checkSign.ts 验签 → getDecryptedDataRSA 解密 → Joi → service → Mongo

管理端      所有 /api/**（AuthGuard + Bearer）
  → controller(Joi 校验) → service → Mongo
```

三个高频坑：

1. **签名算法**（只在 `web/src/render/api/base.js` 和 `server/src/utils/checkSign.ts` 两处对齐）：body 的 key 升序，字符串走 `encodeURIComponent`，其余走 `JSON.stringify`，拼完再拼**毫秒时间戳**。
   注意 `undefined` 要换成 `''`，否则参与拼接的值和实际发出的不一致。
2. **Joi 的 `.allow(null)` 不等于可选**。`createSurvey` 的 `createFrom` / `workspaceId` / `groupId` 必须显式传 `null`，漏传报「参数错误」。
3. **MPA 按 `Accept` 头分发**。`curl http://127.0.0.1:8080/management` 返回 404 是正常的假故障，加 `-H "Accept: text/html"` 就 200。浏览器不受影响。

---

## 5. 前端约定

**题型不是静态 import 的**。新增/修改题型走注册表：

```
web/src/materials/questions/common/config/moduleList.js   类型 → 组件目录名
web/src/materials/questions/widgets/<Name>/index.jsx      组件
web/src/materials/questions/widgets/<Name>/meta.js        元信息
web/src/materials/questions/common/config/basicConfig.js  默认属性
```

加载器（`questionLoader` / `setterLoader` / `communalLoader`）用 `import()` 拼路径动态加载，所以**静态搜索找不到引用是正常的，别据此删文件**——[`docs/10`](docs/10-死代码审计报告.md) 里一整节都在讲这个教训。

别名：`@` → `src`，另有 `@management` / `@render` / `@materials`。

---

## 6. 技术债与危险区域

改这些地方前先读完全函数，别局部修补：

| 位置 | 问题 |
|---|---|
| `server/src/modules/survey/services/surveyResponseManage.service.ts` | 1082 行，27 处 `as any`，一个类干了筛选/去重/质量检测/统计四件事 |
| `web/src/management/pages/screen/ScreenPage.vue` | 1323 行，单文件大屏 |
| `web/src/management/pages/analysis/pages/ResponseManagePage.vue` | 1197 行 |
| `web/src/**/api/*.js` | JS/TS 混用（`base.js`/`analysis.js`/`auth.js` 是 JS，`channel.ts`/`space.ts` 是 TS），类型靠推断 |
| `web/src/materials/**` | 全 JS/JSX 无类型，`any` 最密集 |

`any` 密度供参考：`server` 98 个 `: any` + 83 个 `as any`；`web` 290 + 47。**新增代码不要加 `any`**，但也不要为了消 `any` 顺手重写上游文件。

已知过期依赖（升级要单独开 PR，别混在功能改动里）：
`moment`（→ dayjs）、`@wangeditor/editor`（已停维护 → tiptap/lexical）、`crypto-js`/`node-forge`（→ Web Crypto / node:crypto）、`xlsx@0.18.5`（有 CVE）、`multer@1.x`（→ 2.x）、`node-fetch@2`、`redlock@5.0.0-beta.2`。
`docker-compose.yaml` 里是 `mongo:4`（已 EOL）。

---

## 7. 仓库卫生

- **`server/.env` 被纳入版本控制，里面是真实密钥**。不要提交对它的修改；新增配置项写进 `.env.example`，而不是 `.env`。注意：`.gitignore` 里加规则对**已跟踪**文件无效，要 `git rm --cached` 才行，别以为改了 ignore 就安全了。
- `.devdata/`（本地 MongoDB 数据目录，约 300 MB）和 `.workbuddy/` 已经被 `.gitignore` 忽略，正常不会进版本库。
- **工作区保持干净**。历史上有一批改造堆在一起没提交（216 个文件），已经按模块拆成 20 个提交了。做任何修改前先 `git status`，**不要 `git checkout .`，也不要 `git add -A`**。

---

## 8. 提交：做完一个功能点就提交，**不要攒**

这个仓库踩过的最大的坑就是"堆着不提交"：曾经有 216 个改动文件摞在工作区里，AI 模块、审计、交叉分析、分享结果、导出全缠在一起，已经拆不出干净的历史了（后来按模块补救成 20 个提交）。**别再来一次。**

硬性要求：

1. **一个能独立说清楚的功能点做完，就提交一次。** 不要等"整套做完"再一起提交。
2. **提交前先验证**（见 §3）：改动后端跑 `npm test`，改动前后端交互跑 `smoke-test.mjs`，纯前端至少 `build-only` 过一次。
3. **一个提交只做一件事**：加题型、修 bug、升依赖、清死代码，各自独立。不要把格式化/重命名混进功能提交。
4. **提交信息**：中文 + Conventional Commits 前缀，scope 用 `web` / `server` / `docs`。
   `feat(web): 新增排序题拖拽`、`fix(server): 修掉答卷导出少一列`、`chore(deps): moment 换 dayjs`。
5. **新功能顺手补 `docs/`**，按现有编号续（当前到 `21`），和代码放同一个提交。
6. **只 `git add` 你这次真正改的文件**，不要 `git add -A`——工作区里有别人的在途改动。

---

## 9. 不要做

- ❌ 不要引入 CSRF/`helmet` 这类"顺手加固"——签名 + RSA 是现有安全模型，换掉要整体评估。
- ❌ 不要用 `npm run build`（带 `vue-tsc`）作为"改完了"的判据，它会因为上游遗留类型告警而红；用 `build-only` + 冒烟测试。
- ❌ 不要按静态引用删 `materials/` 下的文件（见 §5）。
- ❌ 不要把 `console.log` 留在 `server/src` 里，用 `Logger`（`src/logger/`）。
- ❌ 不要在界面里写解释性废话：功能怎么实现、为什么这么设计、安全机制说明、重复按钮含义的提示语，都算废话。信息条要删就整块删（标题 + 正文一起），不要只删标题留半句。新增文案先问一句「用户不看这句会不会用错」，不会就别写。
