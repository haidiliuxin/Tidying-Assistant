import type { CleanupGoal } from './recognition'

export interface AiGuide {
  speech: string
  visualHint: string
  encouragement: string
}

export interface GuideContext {
  objectSideHint: string
  destinationSideHint: string
  movementHint: string
  distanceHint: string
  actionHint: string
}

const apiBaseUrl = import.meta.env.VITE_GUIDE_API_BASE_URL?.trim() ?? ''
const GUIDE_TIMEOUT_MS = 4500

export async function fetchAiGuide(goal: CleanupGoal, context: GuideContext): Promise<AiGuide> {
  const endpoint = apiBaseUrl
    ? `${apiBaseUrl.replace(/\/$/, '')}/api/deepseek-guide`
    : '/api/deepseek-guide'

  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), GUIDE_TIMEOUT_MS)

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        itemName: goal.itemName,
        destinationName: goal.destinationName,
        instruction: goal.instruction,
        objectSideHint: context.objectSideHint,
        destinationSideHint: context.destinationSideHint,
        movementHint: context.movementHint,
        distanceHint: context.distanceHint,
        actionHint: context.actionHint,
      }),
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(errorText || 'Failed to fetch AI guide')
    }

    return (await response.json()) as AiGuide
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error(`DeepSeek request timed out after ${GUIDE_TIMEOUT_MS}ms`)
    }

    throw error
  } finally {
    window.clearTimeout(timeoutId)
  }
}
