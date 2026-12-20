# OpenSurvey 香港服务器交接单：静态资源压缩与缓存

> 给接手 agent 的任务说明。目标是在 **opensurvey.zznfzx.com 的香港生产服务器** 上完成 Nginx 静态资源优化，并验证站点没有回归。不改业务代码。

- 目标站点：`https://opensurvey.zznfzx.com/`
- 生成/核实时间：2026-12-19 17:43（Asia/Shanghai）
- 站点当前 IP：`152.175.241.159`（香港；请再次用 `getent` 核实）
- 仓库基线：`origin/main` = `33ed35985b447595b99f6ab5439257a7215fe6bc`

---

## 0. 先看结论：现在只剩什么没做

代码修复与首屏优化已经推到 GitHub 并部署上线了；**你需要做的核心只有 Nginx 配置和验证**。

已上线、无需重做的代码改动：

| 提交 | 内容 |
|---|---|
| `ebdeee4` | 顶栏用户入口移除多余的人形图标 |
| `b78d57f` | 回收站页面不再同时渲染普通问卷列表 |
| `d8e6261` | 修复编辑页预览弹层被顶栏困住 |
| `33ed359` | 拆分路由 chunk、清理列表页无效 echarts 引用、AI 弹窗按需加载 |
| `2b980ac` | 皮肤设置改头图后预览与已发布问卷生效（web + server） |

GitHub Actions 状态（核实于 2026-12-19）：`Build & Deploy` 成功，`Test Coverage` 成功；`Web Lint` / `Server Lint` 历史上就红，与本次部署无关，不在本交接范围。

线上新构建已经生效：`Last-Modified: 2026-12-19 17:40:50 +0800`，首屏 URL 已经变成多个小 chunk，不再有原来的 `packages-*.js` / `element-plus-*.js` 预加载。

**当前唯一确认未完成的问题**（2026-12-19 17:43 实测）：

| 资源 | 是否 gzip | Cache-Control |
|---|---|---|
| `/`（HTML） | ✅ `Content-Encoding: gzip` | 无 |
| `/js/management-CnbN4Isa.js` | ❌ 没有（identity 与带 gzip 头的请求字节数相同，66,621 B） | 无 |
| `/css/management-BFbLIap2.css` | ❌ 没有（identity 与带 gzip 头的请求字节数相同，29,488 B） | 无 |
| 不存在的 `/js/...js` | — | 仍返回 200 HTML（SPA 回退），应改为 404 |

也就是说，**Nginx 现在只压缩了 HTML，没有压缩 JS/CSS**。这通常意味着 `gzip on;` 开了，但 `gzip_types` 没包含 JS/CSS，或者某个静态资源 location 覆盖了 gzip 设置。

如果你接手时检查发现 JS/CSS **已经**同时具备 gzip 和长缓存，说明已经有人先处理了：不要重复改配置，只执行第 4 节回归并在报告里注明「接手时已生效」。

---

## 1. 目标与验收标准

在 `Accept-Encoding: gzip` 请求下：

1. `/js/*.js`、`/css/*.css` 返回 `Content-Encoding: gzip`，并带 `Vary: Accept-Encoding`。
2. 带 hash 的 `/js/`、`/css/` 资源返回长缓存：`Cache-Control: max-age=31536000`（可选 `public` / `immutable`）。
3. 访问不存在的 `/js/...` 返回 404，而不是 200 HTML。
4. HTML 不被长缓存（下次部署能立即生效）。
5. 站点页面、登录、API 均正常；不影响其他站点/证书。
6. 记录：改了哪些文件、备份路径、`nginx -t` 结果、前后响应头。

**不要做**：

- 不要改业务代码、数据库、`.env`、证书、DNS、防火墙。
- 不要重新部署应用，不要推 GitHub、不要合并 main。代码已经在线上。
- 不要在服务器上执行 `npm run build-only` / `vite build`。这类机器内存小，前端构建可能 OOM；构建由 GitHub Actions 做。
- 不要只重启 nginx 不改配置；也不要改其他 server block。

---

## 2. 定位真实配置

先确认域名和配置文件：

```bash
# 当前应解析到 152.175.241.159
getent ahostsv4 opensurvey.zznfzx.com | head

# 找 server_name 对应的实际配置文件
sudo grep -RIn 'server_name.*opensurvey.zznfzx.com' /etc/nginx 2>/dev/null

# 完整生效配置（输出里会标明每个配置来自哪个文件）
sudo nginx -T 2>/dev/null | less
```

在 `nginx -T` 的输出里找到：

- `server_name opensurvey.zznfzx.com` 的那个 `server { ... }`
- 定义 `root` 或静态资源的 `location`
- 现有的 `gzip` / `gzip_types` / `gzip_vary` 设置
- `/api` 的反代 `location`

站点静态目录一般形如 `/opt/opensurvey/app/web/dist`，但**以实际配置为准**。确认里面存在 `management.html`。

```bash
sudo nginx -T 2>/dev/null | grep -nE 'gzip|gzip_types|gzip_vary|server_name|root ' | head -80
```

---

## 3. 修改 Nginx

### 3.1 先备份

```bash
CONF=/etc/nginx/改成你实际找到的站点文件.conf
STAMP=$(date +%Y%m%d%H%M%S)
sudo cp -a "$CONF" "$CONF.bak.$STAMP"
echo "$CONF.bak.$STAMP"
```

如果配置被拆到 `snippets/` 或 `conf.d/`，每个实际要改的文件都备份。

### 3.2 补全 gzip 类型

优先**修改现有**配置：在 `http {}` 或 `server {}` 中确保有这些指令（缺失的补上，已有的合并，不要重复写两份）：

```nginx
gzip on;
gzip_vary on;
gzip_min_length 1024;
gzip_comp_level 5;
gzip_types text/plain text/css text/javascript application/javascript application/json application/xml image/svg+xml;
```

说明：

- `text/html` 是 Nginx 默认类型，不需要写进 `gzip_types`。
- 线上 JS 的响应类型是 `application/javascript`，CSS 是 `text/css`；这两个必须在列表里。
- 如果某个静态资源 location 里写了 `gzip off;`，删掉那条。
- 如果已有 `gzip_types`，只把缺少的 MIME 类型追加上去，不要写第二条 `gzip_types`。
- 如果 `gzip` 指令只写在 `location /` 里，或实际处理 JS/CSS 的 location 自己定义了另一套 `gzip_types`，就在那个 location 里补齐类型，或者把通用 gzip 配置上移到 `server`/`http` 层并删掉低层的覆盖。最终以「请求 JS/CSS 时实际生效的是哪套设置」为准。

### 3.3 给带 hash 的 JS/CSS 加长缓存

在站点的 `server {}` 内加入/合并以下 location；如果已有处理 `/js/`、`/css/` 的 location，就改那个，**不要重复定义**：

```nginx
location ~* ^/(js|css)/ {
    try_files $uri =404;
    expires 1y;
}
```

注意：

- `expires 1y;` 会同时发出 `Expires` 和 `Cache-Control: max-age=31536000`，而且不会破坏 server/http 层 `add_header` 的继承。
- **不要**在这个 location 里随手加 `add_header Cache-Control ...`：Nginx 的 `add_header` 只要在 location 层出现，就会停止继承 server/http 层的所有 `add_header`。当前响应带 `Strict-Transport-Security`、`X-Content-Type-Options`，如果它们来自上层 `add_header`，加一行缓存头会让 JS/CSS 丢掉这些安全头。确实要 `public, immutable` 时，必须在这个 location 内把需要保留的安全头一起重复写上；更简单的做法是只用 `expires 1y;`。
- 这两个目录下的 Vite 产物文件名带内容 hash，内容变化会换文件名，所以可安全按年缓存。
- 不要给 `management.html` / `render.html` 加同样的一年缓存；HTML 必须保持可更新。不要在 server 层加统一 `expires`。
- 正则 location 会匹配 `/js/`、`/css/` 下不存在的文件并返回 404，从而修掉现在「缺失 JS 回退成 HTML」的问题。
- 如果原配置有其他静态文件目录（如图片），本次不必新增缓存，先只处理 JS/CSS，降低影响面。
- 如果站点配置使用 `^~ /js/` 这类优先前缀 location，需要改那个 location；直接加正则 location 会被 `^~` 抢走。以 `nginx -T` 实际结果为准。

可参考同目录下的 `nginx-opensurvey-server-snippet.conf`。它是**放进 server 块的片段**，不是完整 nginx.conf。

### 3.4 测试并平滑加载

```bash
sudo nginx -t
sudo systemctl reload nginx
```

- `nginx -t` 必须输出 `syntax is ok` 和 `test is successful` 才能 reload。
- 用 `reload`，不要 `restart`。
- 若没有 systemd，可使用 `sudo nginx -s reload`（先确认 nginx 是以什么方式启动的）。
- 如果 `nginx -t` 失败：立即用备份恢复后再 reload，不要带着半截配置继续。

---

## 4. 验收命令

### 4.1 压缩与缓存头

```bash
BASE=https://opensurvey.zznfzx.com
TMP=$(mktemp -d)
curl -fsS "$BASE/" -o "$TMP/index.html"

JS=$(grep -oE '/js/management-[A-Za-z0-9_-]+\.js' "$TMP/index.html" | head -n1)
CSS=$(grep -oE '/css/management-[A-Za-z0-9_-]+\.css' "$TMP/index.html" | head -n1)
echo "JS=$JS"
echo "CSS=$CSS"

for u in "$JS" "$CSS"; do
  echo "===== $u"
  curl -sS -D - -o /dev/null -H 'Accept-Encoding: gzip' "$BASE$u" \
    | grep -iE '^HTTP/|^content-encoding:|^cache-control:|^expires:|^vary:'
done
```

期望：

- `HTTP/1.1 200 OK`
- `Content-Encoding: gzip`
- `Vary: Accept-Encoding`
- `Cache-Control` 含 `max-age=31536000`（`expires 1y;` 的结果；如果额外加了 `public` / `immutable` 也可以）

### 4.2 HTML 不被长缓存

```bash
curl -sS -D - -o /dev/null -H 'Accept-Encoding: gzip' "$BASE/" \
  | grep -iE '^HTTP/|^content-encoding:|^cache-control:|^vary:'
```

预期有 gzip，但不应该出现 `max-age=31536000` 之类的长缓存。

### 4.3 缺失静态资源应为 404

```bash
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/js/__handoff_missing__.js"
```

预期 `404`。如果还是 `200`，说明请求仍落到 SPA 的 `try_files`，检查 location 优先级和 `try_files`。

### 4.4 对比压缩前后实际传输字节

```bash
for u in "$JS" "$CSS"; do
  id=$(curl -sS -o /dev/null -w '%{size_download}' -H 'Accept-Encoding: identity' "$BASE$u")
  gz=$(curl -sS -o /dev/null -w '%{size_download}' -H 'Accept-Encoding: gzip' "$BASE$u")
  echo "$u identity=$id gzip=$gz"
done
```

`gzip` 数字应明显小于 `identity`。

### 4.5 站点回归

- `https://opensurvey.zznfzx.com/` 能正常打开登录页。
- 检查首页 HTML 引用的所有 `/js/`、`/css/` 资源返回 200；可以用脚本逐个请求，不应有 404。
- API 健康检查正常：
  ```bash
  curl -fsS https://opensurvey.zznfzx.com/api/upgrade/upgradeFeatureStatus
  ```
  应返回 `{"code":200,...}`。

如果这台机器有浏览器/Playwright 并且有可用的测试登录态，再目视确认：

- 顶栏右侧只显示昵称和头像，没有额外的用户人形图标。
- 左侧「回收站」只显示一份回收站标题和内容，不再出现「您还没有创建问卷」。
- 编辑问卷时点「预览」，预览弹层全屏显示，不再卡在顶栏 command bar 里。

如果无法登录验证，不要为此改登录/数据；把「UI 未做浏览器目视确认」写进报告让 owner 复核即可。

---

## 5. 回滚

如果配置导致站点异常（404、无法加载、其他站点受影响），立即：

```bash
sudo cp -a "$CONF.bak.$STAMP" "$CONF"
sudo nginx -t && sudo systemctl reload nginx
```

如果只是 gzip/缓存未生效，优先修复配置；不要在未验证的情况下回滚应用版本。应用版本回滚由 owner 通过现有 CI/`dist.prev-*` 流程处理，不属于本任务。

---

## 6. 完成后回报给 owner

请提供：

1. 修改的配置文件完整路径、备份路径、`nginx -t` 和 reload 的结果。
2. 第 4 节的关键输出：JS/CSS 的 `Content-Encoding`、`Cache-Control`、`Vary`；HTML 是否仍为短缓存；缺失 JS 的 404 结果；identity/gzip 字节数对比。
3. 是否做了 UI 目视验证；如果没做，明确说明。
4. 任何异常、未解决项或需要 owner 决定的事项。

补充判断：这次改完后，JS/CSS 会从「未压缩」变成「gzip」。如果大陆访问仍然明显慢，剩下的瓶颈是**香港服务器到大陆的网络路径/带宽**，不是应用代码；此时不要继续在 Nginx 或代码上盲调，应该把外部测速结果交给 owner 评估机房/CDN。不要把香港服务器上的改动同步到旧北京机或未知机器。
