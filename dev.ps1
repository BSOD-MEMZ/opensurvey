<#
.SYNOPSIS
    OpenSurvey 本地开发一键启动（MongoDB + 后端 + 前端）。

.DESCRIPTION
    默认走「持久化 Mongo」：直接复用 mongodb-memory-server 缓存里的 mongod 二进制，
    数据落在 .devdata/mongo，重启不丢。找不到二进制时自动退回内存模式。

    启动后：
      管理端  http://127.0.0.1:8080/management
      答题端  http://127.0.0.1:8080/render/<问卷路径>
      后端    http://127.0.0.1:3000

.PARAMETER Memory
    不要持久化 Mongo，改用 `npm run local`（内置内存 Mongo，重启即清空）。

.PARAMETER ServerOnly
    只起 Mongo + 后端，不起前端。

.PARAMETER WebOnly
    只起前端（假设后端已经在跑）。

.PARAMETER NoBrowser
    启动完不自动打开浏览器。

.PARAMETER Stop
    停掉本脚本启动的进程（按记录的 PID 连同子进程一起结束）。

.EXAMPLE
    .\dev.cmd
    .\dev.cmd -Memory
    .\dev.cmd -Stop
#>
[CmdletBinding()]
param(
    [switch]$Memory,
    [switch]$ServerOnly,
    [switch]$WebOnly,
    [switch]$NoBrowser,
    [switch]$Stop
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$serverDir = Join-Path $root 'server'
$webDir = Join-Path $root 'web'
$dataDir = Join-Path $root '.devdata'
$pidFile = Join-Path $dataDir 'dev-pids.json'
$logDir = Join-Path $serverDir 'logs'

$MONGO_PORT = 27017
$SERVER_PORT = 3000
$WEB_PORT = 8080

function Test-Port {
    param([int]$Port, [int]$TimeoutMs = 400)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync('127.0.0.1', $Port)
        return $task.Wait($TimeoutMs) -and $client.Connected
    } catch { return $false } finally { $client.Dispose() }
}

function Wait-Port {
    param([int]$Port, [string]$Name, [int]$Seconds = 90)
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-Port -Port $Port) { Write-Host "  [ok] $Name 已就绪 (:$Port)" -ForegroundColor Green; return $true }
        Start-Sleep -Milliseconds 500
    }
    Write-Host "  [!!] $Name 等待超时 (:$Port)" -ForegroundColor Red
    return $false
}

function Get-Pwsh {
    $p = Get-Command pwsh -ErrorAction SilentlyContinue
    if ($p) { return $p.Source }
    return (Get-Command powershell).Source
}

# ------------------------------------------------------------------ Stop
if ($Stop) {
    if (-not (Test-Path $pidFile)) { Write-Host '没有找到启动记录，可能不是本脚本起的服务。' -ForegroundColor Yellow; exit 0 }
    $saved = Get-Content $pidFile -Raw | ConvertFrom-Json
    foreach ($entry in @($saved.procs)) {
        if (-not $entry.pid) { continue }
        $alive = Get-Process -Id $entry.pid -ErrorAction SilentlyContinue
        if ($alive) {
            taskkill /T /F /PID $entry.pid *> $null
            Write-Host "  已停止 $($entry.name) (pid $($entry.pid))" -ForegroundColor Green
        }
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    Write-Host '清理完成。' -ForegroundColor Green
    exit 0
}

# ------------------------------------------------------------------ 预检
Write-Host "`nOpenSurvey 本地开发启动" -ForegroundColor Cyan
Write-Host ("-" * 52) -ForegroundColor DarkGray

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw '找不到 node，请先安装 Node.js 18+'
}
Write-Host "  node $(node -v)" -ForegroundColor DarkGray

$need = @()
if (-not (Test-Path (Join-Path $serverDir 'node_modules'))) { $need += 'server' }
if (-not $WebOnly -and -not (Test-Path (Join-Path $webDir 'node_modules'))) { $need += 'web' }
if ($need.Count -gt 0) {
    throw "缺少依赖目录 [$($need -join ', ')]，请先执行：cd $($need[0]) && npm install"
}

New-Item -ItemType Directory -Force -Path $dataDir, $logDir | Out-Null

# 端口占用的处理：已经在跑就复用，不要重复拉一份
$mongoUp = Test-Port -Port $MONGO_PORT
$serverUp = Test-Port -Port $SERVER_PORT
$webUp = Test-Port -Port $WEB_PORT

$started = @()

# ------------------------------------------------------------------ Mongo
if (-not $WebOnly -and -not $serverUp) {
    if ($Memory) {
        Write-Host '  Mongo: 内存模式（由 npm run local 自带，重启即清空）' -ForegroundColor DarkGray
    }
    elseif ($mongoUp) {
        Write-Host "  Mongo: 复用已在运行 :$MONGO_PORT" -ForegroundColor DarkGray
    }
    else {
        $mongod = Get-ChildItem -Path (Join-Path $serverDir 'node_modules\.cache\mongodb-memory-server') -Filter 'mongod*.exe' -Recurse -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if (-not $mongod) {
            $Memory = $true
            Write-Host '  Mongo: 没有可用的 mongod 二进制，退回内存模式' -ForegroundColor Yellow
        }
        else {
            $dbPath = Join-Path $dataDir 'mongo'
            New-Item -ItemType Directory -Force -Path $dbPath | Out-Null
            $mongoLog = Join-Path $logDir 'mongod.log'
            $proc = Start-Process -FilePath $mongod.FullName `
                -ArgumentList @('--dbpath', $dbPath, '--port', $MONGO_PORT, '--bind_ip', '127.0.0.1', '--logpath', $mongoLog, '--logappend') `
                -WindowStyle Hidden -PassThru
            $started += [pscustomobject]@{ name = 'mongod'; pid = $proc.Id }
            Write-Host "  Mongo: 持久化启动 ($($mongod.Name))，数据在 .devdata\mongo" -ForegroundColor DarkGray
            if (-not (Wait-Port -Port $MONGO_PORT -Name 'MongoDB' -Seconds 40)) {
                Write-Host "  详见日志：$mongoLog" -ForegroundColor Yellow
                throw 'MongoDB 启动失败'
            }
        }
    }
}

# ------------------------------------------------------------------ 后端
if (-not $WebOnly -and -not $serverUp) {
    $npmScript = if ($Memory) { 'local' } else { 'dev' }
    $inner = @"
`$host.UI.RawUI.WindowTitle = 'OpenSurvey Server'
Set-Location '$serverDir'
Write-Host 'OpenSurvey 后端 (Ctrl+C 停止)' -ForegroundColor Cyan
npm run $npmScript
"@
    $proc = Start-Process -FilePath (Get-Pwsh) -ArgumentList @('-NoExit', '-NoProfile', '-Command', $inner) -PassThru
    $started += [pscustomobject]@{ name = 'server'; pid = $proc.Id }
    Write-Host "  后端: npm run $npmScript （新窗口）" -ForegroundColor DarkGray
}
elseif ($serverUp) {
    Write-Host "  后端: 复用已在运行 :$SERVER_PORT" -ForegroundColor DarkGray
}

# ------------------------------------------------------------------ 前端
if (-not $ServerOnly -and -not $webUp) {
    $inner = @"
`$host.UI.RawUI.WindowTitle = 'OpenSurvey Web'
Set-Location '$webDir'
Write-Host 'OpenSurvey 前端 (Ctrl+C 停止)' -ForegroundColor Cyan
npx vite --host 127.0.0.1 --port $WEB_PORT
"@
    $proc = Start-Process -FilePath (Get-Pwsh) -ArgumentList @('-NoExit', '-NoProfile', '-Command', $inner) -PassThru
    $started += [pscustomobject]@{ name = 'web'; pid = $proc.Id }
    Write-Host "  前端: vite （新窗口）" -ForegroundColor DarkGray
}
elseif ($webUp) {
    Write-Host "  前端: 复用已在运行 :$WEB_PORT" -ForegroundColor DarkGray
}

# ------------------------------------------------------------------ 记录 PID
if ($started.Count -gt 0) {
    $existing = @()
    if (Test-Path $pidFile) {
        try { $existing = @((Get-Content $pidFile -Raw | ConvertFrom-Json).procs) } catch { $existing = @() }
    }
    $all = @($existing) + @($started) | Where-Object { $_ -and $_.pid }
    [pscustomobject]@{ startedAt = (Get-Date).ToString('s'); procs = @($all) } |
        ConvertTo-Json -Depth 4 | Set-Content -Path $pidFile -Encoding utf8
}

# ------------------------------------------------------------------ 等待就绪
Write-Host ''
$ok = $true
if (-not $WebOnly) { $ok = (Wait-Port -Port $SERVER_PORT -Name '后端' -Seconds 120) -and $ok }
if (-not $ServerOnly) { $ok = (Wait-Port -Port $WEB_PORT -Name '前端' -Seconds 120) -and $ok }

Write-Host ("-" * 52) -ForegroundColor DarkGray
if ($ok) {
    Write-Host '  管理端  http://127.0.0.1:8080/management' -ForegroundColor Green
    Write-Host '  答题端  http://127.0.0.1:8080/render/<问卷路径>' -ForegroundColor Green
    Write-Host '  后端    http://127.0.0.1:3000' -ForegroundColor Green
    Write-Host ''
    Write-Host '  停止：.\dev.cmd -Stop' -ForegroundColor DarkGray
    if (-not $NoBrowser -and -not $ServerOnly) {
        Start-Process 'http://127.0.0.1:8080/management'
    }
}
else {
    Write-Host '  有服务没起来，去对应窗口看报错。' -ForegroundColor Red
    exit 1
}
