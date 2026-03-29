import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

interface GuideRequestBody {
  itemName?: string
  destinationName?: string
  instruction?: string
  objectSideHint?: string
  destinationSideHint?: string
  movementHint?: string
  distanceHint?: string
  actionHint?: string
}

const routePath = '/api/deepseek-guide'

function readJsonBody(req: IncomingMessage): Promise<GuideRequestBody> {
  return new Promise((resolve, reject) => {
    let raw = ''

    req.on('data', (chunk) => {
      raw += chunk
    })

    req.on('end', () => {
      try {
        resolve(raw ? (JSON.parse(raw) as GuideRequestBody) : {})
      } catch (error) {
        reject(error)
      }
    })

    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown) {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(data))
}

function createDeepSeekProxy(apiKey: string | undefined): Plugin {
  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.url !== routePath || req.method !== 'POST') {
      return false
    }

    if (!apiKey) {
      sendJson(res, 500, { error: 'Missing DEEPSEEK_API_KEY in .env.local' })
      return true
    }

    try {
      const body = await readJsonBody(req)
      const itemName = body.itemName?.trim()
      const destinationName = body.destinationName?.trim()
      const instruction = body.instruction?.trim()
      const objectSideHint = body.objectSideHint?.trim()
      const destinationSideHint = body.destinationSideHint?.trim()
      const movementHint = body.movementHint?.trim()
      const distanceHint = body.distanceHint?.trim()
      const actionHint = body.actionHint?.trim()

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
        sendJson(res, 400, {
          error:
            'itemName, destinationName, instruction, objectSideHint, destinationSideHint, movementHint, distanceHint and actionHint are required',
        })
        return true
      }

      const upstream = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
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
        sendJson(res, upstream.status, { error: errorText })
        return true
      }

      const payload = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: string } }>
      }
      const content = payload.choices?.[0]?.message?.content

      if (!content) {
        sendJson(res, 502, { error: 'DeepSeek returned empty content' })
        return true
      }

      sendJson(res, 200, JSON.parse(content))
      return true
    } catch (error) {
      sendJson(res, 500, {
        error: error instanceof Error ? error.message : 'Unknown proxy error',
      })
      return true
    }
  }

  return {
    name: 'deepseek-guide-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const handled = await handler(req, res)
        if (!handled) {
          next()
        }
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const handled = await handler(req, res)
        if (!handled) {
          next()
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react(), createDeepSeekProxy(env.DEEPSEEK_API_KEY)],
  }
})
