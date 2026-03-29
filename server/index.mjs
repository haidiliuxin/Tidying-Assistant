import dotenv from 'dotenv'
import cors from 'cors'
import express from 'express'

dotenv.config({ path: '.env.server' })
dotenv.config({ path: '.env.local' })
dotenv.config()

const app = express()
const port = Number(process.env.PORT || 8787)
const deepseekApiKey = process.env.DEEPSEEK_API_KEY
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((origin) => origin.trim())
  : ['*']

app.use(
  cors({
    origin: allowedOrigins.includes('*') ? true : allowedOrigins,
  }),
)
app.use(express.json({ limit: '1mb' }))

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'kid-cleanup-ai',
    date: new Date().toISOString(),
  })
})

app.post('/api/deepseek-guide', async (req, res) => {
  if (!deepseekApiKey) {
    res.status(500).json({ error: 'Missing DEEPSEEK_API_KEY' })
    return
  }

  const {
    itemName,
    destinationName,
    instruction,
    objectSideHint,
    destinationSideHint,
    movementHint,
    distanceHint,
    actionHint,
  } = req.body ?? {}

  if (
    !itemName ||
    !destinationName ||
    !instruction ||
    !objectSideHint ||
    !destinationSideHint ||
    !movementHint ||
    !distanceHint ||
    !actionHint
  ) {
    res.status(400).json({
      error:
        'itemName, destinationName, instruction, objectSideHint, destinationSideHint, movementHint, distanceHint and actionHint are required',
    })
    return
  }

  try {
    const upstream = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deepseekApiKey}`,
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        temperature: 0.7,
        messages: [
          {
            role: 'system',
            content:
              '你是儿童收纳助手。请用中文输出一个简短 JSON，不要使用 Markdown 代码块。返回字段为 speech、visualHint、encouragement。语气温柔、具体、适合 4 到 8 岁儿童。要尽量使用左边、右边、前面、后面、往上、往下、再走一点、伸手就能拿到这类儿童容易理解的空间引导。',
          },
          {
            role: 'user',
            content: `孩子现在需要收纳的物品是“${itemName}”，目标位置是“${destinationName}”。基础动作提示是“${instruction}”。当前物品位置提示是“${objectSideHint}”。目标区域位置提示是“${destinationSideHint}”。建议移动方向是“${movementHint}”。距离感觉是“${distanceHint}”。动作建议是“${actionHint}”。请输出一条适合语音播报的话、一条屏幕视觉提示、以及一句鼓励话术。要求具体、可执行、适合孩子理解，优先把空间方向说清楚。`,
          },
        ],
        response_format: {
          type: 'json_object',
        },
      }),
    })

    if (!upstream.ok) {
      const errorText = await upstream.text()
      res.status(upstream.status).json({ error: errorText })
      return
    }

    const payload = await upstream.json()
    const content = payload?.choices?.[0]?.message?.content

    if (!content) {
      res.status(502).json({ error: 'DeepSeek returned empty content' })
      return
    }

    res.json(JSON.parse(content))
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unknown backend error',
    })
  }
})

app.listen(port, '0.0.0.0', () => {
  console.log(`kid-cleanup-ai server listening on http://0.0.0.0:${port}`)
})
