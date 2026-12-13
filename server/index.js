// ---------------------------------------------------------------------------
//  یک پروسهٔ Node: Socket.IO + API + فرانت‌اند
//  حالتِ توسعه: Vite در middleware mode (HMR، بدونِ پروسهٔ دوم)
//  حالتِ تولید: سروِ خروجیِ build از dist
// ---------------------------------------------------------------------------

import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { Server } from 'socket.io'
import { attachGame } from './rooms.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const isProd = process.env.NODE_ENV === 'production'
const PORT = Number(process.env.PORT || 3000)

const app = express()
const server = http.createServer(app)
const io = new Server(server, {
  cors: { origin: true, credentials: true },
  maxHttpBufferSize: 1e5,
})

app.get('/healthz', (_req, res) => {
  res.json({
    ok: true,
    mode: isProd ? 'production' : 'development',
    // فقط برای تستِ محلی: جابه‌جاییِ ساعت و نوشتنِ امتیازِ ساختگی
    test: process.env.MYSTERY_TEST === '1',
    googleReady: Boolean(process.env.GOOGLE_CLIENT_ID),
  })
})

/** فهرستِ ICE: اول کلیدهای محیطی، بعد TURNِ عمومی Open Relay. */
function iceServers() {
  const servers = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }]
  const url = String(process.env.TURN_URL ?? '').trim()
  if (url) {
    const urls = url
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean)
    const username = String(process.env.TURN_USER ?? '').trim()
    const credential = String(process.env.TURN_PASS ?? '').trim()
    if (urls.length > 0) {
      servers.unshift(username && credential ? { urls, username, credential } : { urls })
      return servers
    }
  }
  servers.push({
    urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443'],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  })
  return servers
}

app.get('/api/ice', (_req, res) => {
  res.json({ ok: true, iceServers: iceServers() })
})

// ورود با گوگل آماده است ولی بدونِ کلیدِ OAuth روشن نمی‌شود.
app.get('/api/auth/google', (_req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    res.status(503).json({
      ok: false,
      error: 'ورود با گوگل تنظیم نشده است. GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET را بگذارید.',
    })
    return
  }
  res.status(501).json({ ok: false, error: 'مسیرِ گوگل آماده است ولی هنوز فعال نیست.' })
})

// صدا با پشتیبانی از Range سرو می‌شود (سروِ استاتیک همان مسیر را با کد ۲۰۰ می‌داد
// و مرورگر نمی‌توانست وسطِ نوار بپرد).
app.get('/api/media/:file', (req, res) => {
  const file = String(req.params.file ?? '')
  if (!/^ravi-(mard|zan)\.mp3$/.test(file)) {
    res.status(404).end()
    return
  }
  const base = path.join(root, isProd ? 'dist' : 'public', 'audio', file)
  res.sendFile(base, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=86400' } })
})

attachGame(io)

if (isProd) {
  app.use(express.static(path.join(root, 'dist'), { index: false }))
  app.use((_req, res) => {
    res.sendFile(path.join(root, 'dist', 'index.html'))
  })
} else {
  const { createServer: createViteServer } = await import('vite')
  const allowedHosts = ['localhost', '127.0.0.1', '0.0.0.0']
  String(process.env.PREVIEW_HOST ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean)
    .forEach((host) => allowedHosts.push(host))
  const vite = await createViteServer({
    root,
    appType: 'spa',
    server: {
      middlewareMode: true,
      hmr: { server },
      allowedHosts,
    },
  })
  app.use(vite.middlewares)
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  MYSTERY ROOM — اتاق معما`)
  console.log(`  ${isProd ? 'production' : 'development'} · http://localhost:${PORT}\n`)
})
