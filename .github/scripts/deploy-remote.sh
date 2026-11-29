#!/usr/bin/env bash
# 由 GitHub Actions 通过 SSH 调用（以 root 运行）：
#   staging 目录里的 dist 已由 rsync 增量同步好，这里做校验 → 依赖判断 → 原子切换 → 重启 → 健康检查
# 用法：deploy-remote.sh <commit-sha> <staging-dir>
set -uo pipefail

SHA="${1:?缺少 commit sha}"
STAGE="${2:?缺少 staging 目录}"
APP=/opt/opensurvey/app
RUN_USER=opensurvey
LOG=/var/log/opensurvey/deploy.log
TS=$(date +%Y%m%d%H%M%S)

mkdir -p /var/log/opensurvey
log() { echo "[$(date '+%F %T')] [CI] $*" | tee -a "$LOG"; }
die() { log "ERR $*"; exit 1; }

# 和服务器上的自动部署脚本共用一把锁，避免两边同时换文件
exec 9>/var/lock/opensurvey-deploy.lock
flock -n 9 || die "另一个部署正在进行，跳过"

# ---------- 1. 校验 ----------
[ -f "$STAGE/web/dist/management.html" ] || die "web 产物缺少 management.html"
[ -f "$STAGE/server/dist/main.js" ] || die "server 产物缺少 main.js"
log "产物校验通过，准备切换 $SHA"

# ---------- 2. 依赖变化时重装生产依赖 ----------
# 只比较 dependencies（scripts/devDependencies 变动不影响运行时，避免无谓的 3 分钟安装）
PKG_SUM=$(jq -S '.dependencies // {}' "$STAGE/package.json" | sha256sum | awk '{print $1}')
DEPS_NEW=""
if [ "$PKG_SUM" != "$(cat "$APP/.ci-pkg-sha" 2>/dev/null || true)" ]; then
  log "dependencies 有变化，重装生产依赖…"
  rm -rf "$STAGE/deps"
  mkdir -p "$STAGE/deps"
  cp "$STAGE/package.json" "$STAGE/deps/"
  chown -R "$RUN_USER:$RUN_USER" "$STAGE/deps"
  if ! runuser -u "$RUN_USER" -- env HOME=/opt/opensurvey \
        PATH=/usr/local/bin:/usr/bin:/bin \
        npm install --omit=dev --no-audit --no-fund --prefix "$STAGE/deps" >>"$LOG" 2>&1; then
    die "npm install 失败，线上仍是旧版本，未做任何切换"
  fi
  DEPS_NEW="$STAGE/deps/node_modules"
fi

# ---------- 3. 备份并原子切换 ----------
restore() {
  log "回滚到上一个版本…"
  cd "$APP/web"  && { [ -d "dist.prev-$TS" ] && rm -rf dist && mv "dist.prev-$TS" dist; }
  cd "$APP/server" && { [ -d "dist.prev-$TS" ] && rm -rf dist && mv "dist.prev-$TS" dist; }
  if [ -d "$APP/server/node_modules.prev-$TS" ]; then
    rm -rf "$APP/server/node_modules" && mv "$APP/server/node_modules.prev-$TS" "$APP/server/node_modules"
  fi
  systemctl restart opensurvey
}

cd "$APP/web" || die "找不到 $APP/web"
[ -d dist ] && mv dist "dist.prev-$TS"
cp -a "$STAGE/web/dist" dist || { log "ERR web 切换失败"; restore; die "web 切换失败"; }

cd "$APP/server" || die "找不到 $APP/server"
[ -d dist ] && mv dist "dist.prev-$TS"
cp -a "$STAGE/server/dist" dist || { log "ERR server 切换失败"; restore; die "server 切换失败"; }

if [ -n "$DEPS_NEW" ]; then
  [ -d node_modules ] && mv node_modules "node_modules.prev-$TS"
  mv "$DEPS_NEW" node_modules || { log "ERR 依赖切换失败"; restore; die "依赖切换失败"; }
fi

chown -R "$RUN_USER:$RUN_USER" "$APP/web/dist" "$APP/server/dist"
printf '%s\n' "$SHA" > "$APP/.ci-built"
chown "$RUN_USER:$RUN_USER" "$APP/.ci-built"
if [ -n "$DEPS_NEW" ]; then
  printf '%s\n' "$PKG_SUM" > "$APP/.ci-pkg-sha"
  chown "$RUN_USER:$RUN_USER" "$APP/.ci-pkg-sha"
fi

# 只保留最近 3 份回滚备份
cd "$APP/web" && ls -1dt dist.prev-* 2>/dev/null | tail -n +4 | xargs -r rm -rf
cd "$APP/server" && ls -1dt dist.prev-* node_modules.prev-* 2>/dev/null | tail -n +4 | xargs -r rm -rf

# ---------- 4. 重启 + 健康检查 ----------
log "重启 opensurvey…"
systemctl restart opensurvey || { log "ERR 重启失败"; restore; die "重启失败"; }

OK=0
for _ in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:3000/api/upgrade/upgradeFeatureStatus >/dev/null 2>&1 \
     && curl -fsS --max-time 3 -H 'Accept: text/html' http://127.0.0.1/management >/dev/null 2>&1; then
    OK=1
    break
  fi
  sleep 2
done

if [ "$OK" != "1" ]; then
  log "ERR 健康检查失败"
  restore
  die "健康检查失败，已回滚"
fi
log "部署成功：$SHA 已上线"

# ---------- 5. 对齐服务器上的 git 工作区（失败不影响部署） ----------
if [ -d "$APP/.git" ]; then
  if runuser -u "$RUN_USER" -- env HOME=/opt/opensurvey \
       git -C "$APP" -c safe.directory="$APP" fetch --prune origin main >>"$LOG" 2>&1; then
    runuser -u "$RUN_USER" -- env HOME=/opt/opensurvey \
      git -C "$APP" -c safe.directory="$APP" reset --hard "$SHA" >>"$LOG" 2>&1 \
      || log "WARN git 工作区对齐失败（不影响本次部署）"
  else
    log "WARN git fetch 失败（不影响本次部署）"
  fi
fi

# staging 保留下来给下次 rsync 做增量比对，只清掉临时依赖目录
rm -rf "$STAGE/deps"
log "完成"
