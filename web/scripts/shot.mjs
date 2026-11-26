/**
 * 用 CDP 给页面截图（不经过 REA，避免把 base64 塞进对话上下文）。
 *
 * 用法：
 *   node scripts/shot.mjs <url> <输出png路径> [等待毫秒]
 *
 * 前置：已用一个带 --remote-debugging-port=9222 的 Edge/Chrome 打开并登录过站点。
 * 浏览器 profile 里已有登录态（localStorage），所以新标签页直接就是登录状态。
 */
import fs from 'node:fs'
import path from 'node:path'

const CDP = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9222'

const [, , url, outPath, waitMsArg] = process.argv
if (!url || !outPath) {
  console.error('usage: node scripts/shot.mjs <url> <out.png> [waitMs]')
  process.exit(1)
}
const waitMs = Number(waitMsArg || 2500)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 用 CDP HTTP 接口新建一个标签页 */
async function newTarget(targetUrl) {
  const res = await fetch(`${CDP}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' })
  if (!res.ok) throw new Error(`new target failed: ${res.status}`)
  return res.json()
}

/** 极简 CDP 会话：只发一条收一条，够用 */
function openSession(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let nextId = 1
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    let msg
    try {
      msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString())
    } catch {
      return
    }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
    }
  })
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve())
    ws.addEventListener('error', (e) => reject(new Error('ws error: ' + e?.message)))
  })
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  const close = () => {
    try {
      ws.close()
    } catch {
      /* ignore */
    }
  }
  return { ready, send, close }
}

const main = async () => {
  const target = await newTarget(url)
  const session = openSession(target.webSocketDebuggerUrl)
  await session.ready
  try {
    await session.send('Page.enable')
    // 强制视口尺寸，避免受上次窗口大小影响
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false
    })
    await sleep(waitMs)
    const shot = await session.send('Page.captureScreenshot', { format: 'png' })
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true })
    fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'))
    console.log(`ok ${outPath} ${fs.statSync(outPath).size} bytes — ${target.url}`)
  } finally {
    session.close()
    // 关掉临时标签页
    await fetch(`${CDP}/json/close/${target.id}`).catch(() => {})
  }
}

main().catch((e) => {
  console.error('shot failed:', e.message)
  process.exit(1)
})
