import '@tensorflow/tfjs'
import * as cocoSsd from '@tensorflow-models/coco-ssd'

export type DestinationKey =
  | 'toy-basket'
  | 'bookshelf'
  | 'hook-rail'
  | 'shoe-rack'

export interface CleanupGoal {
  id: string
  itemName: string
  destinationKey: DestinationKey
  destinationName: string
  instruction: string
  confidence: number
}

export interface DetectionBox {
  label: string
  score: number
  bbox: [number, number, number, number]
}

export interface DetectedItem extends DetectionBox {
  goal: CleanupGoal
}

export interface RecognitionSnapshot {
  timestamp: number
  detections: DetectedItem[]
}

export interface RecognitionProvider {
  start: (source?: HTMLVideoElement | null) => Promise<void> | void
  stop: () => void
  subscribe: (listener: (snapshot: RecognitionSnapshot) => void) => () => void
}

export const destinationLabels: Record<DestinationKey, string> = {
  'toy-basket': '玩具篮',
  bookshelf: '绘本书架',
  'hook-rail': '挂钩区',
  'shoe-rack': '鞋架',
}

export const supportedCleanupGoals: CleanupGoal[] = [
  {
    id: 'goal-teddy-bear',
    itemName: '小熊玩偶',
    destinationKey: 'toy-basket',
    destinationName: '玩具篮',
    instruction: '把小熊轻轻拿起来，送回玩具篮。',
    confidence: 0.9,
  },
  {
    id: 'goal-book',
    itemName: '故事绘本',
    destinationKey: 'bookshelf',
    destinationName: '绘本书架',
    instruction: '把绘本竖起来，书脊朝外放回书架。',
    confidence: 0.9,
  },
  {
    id: 'goal-backpack',
    itemName: '小书包',
    destinationKey: 'hook-rail',
    destinationName: '挂钩区',
    instruction: '抓住书包带，把书包挂回挂钩区。',
    confidence: 0.9,
  },
  {
    id: 'goal-shoe',
    itemName: '鞋子',
    destinationKey: 'shoe-rack',
    destinationName: '鞋架',
    instruction: '把鞋尖朝里，整齐放到鞋架上。',
    confidence: 0.9,
  },
  {
    id: 'goal-sports-ball',
    itemName: '球',
    destinationKey: 'toy-basket',
    destinationName: '玩具篮',
    instruction: '把球抱起来，放回玩具篮里。',
    confidence: 0.9,
  },
]

const goalByClass: Record<string, Omit<CleanupGoal, 'confidence'>> = {
  'teddy bear': {
    id: 'goal-teddy-bear',
    itemName: '小熊玩偶',
    destinationKey: 'toy-basket',
    destinationName: '玩具篮',
    instruction: '把小熊轻轻拿起来，送回玩具篮。',
  },
  book: {
    id: 'goal-book',
    itemName: '故事绘本',
    destinationKey: 'bookshelf',
    destinationName: '绘本书架',
    instruction: '把绘本竖起来，书脊朝外放回书架。',
  },
  backpack: {
    id: 'goal-backpack',
    itemName: '小书包',
    destinationKey: 'hook-rail',
    destinationName: '挂钩区',
    instruction: '抓住书包带，把书包挂回挂钩区。',
  },
  shoe: {
    id: 'goal-shoe',
    itemName: '鞋子',
    destinationKey: 'shoe-rack',
    destinationName: '鞋架',
    instruction: '把鞋尖朝里，整齐放到鞋架上。',
  },
  'sports ball': {
    id: 'goal-sports-ball',
    itemName: '球',
    destinationKey: 'toy-basket',
    destinationName: '玩具篮',
    instruction: '把球抱起来，放回玩具篮里。',
  },
}

interface CocoPrediction {
  class: string
  score: number
  bbox: [number, number, number, number]
}

export interface NormalizedZone {
  x: number
  y: number
  width: number
  height: number
}

export const defaultDestinationZones: Record<DestinationKey, NormalizedZone> = {
  'toy-basket': { x: 0.02, y: 0.6, width: 0.3, height: 0.32 },
  bookshelf: { x: 0.68, y: 0.08, width: 0.28, height: 0.28 },
  'hook-rail': { x: 0.7, y: 0.34, width: 0.24, height: 0.22 },
  'shoe-rack': { x: 0.66, y: 0.7, width: 0.28, height: 0.22 },
}

export function getSupportedLabels() {
  return Object.keys(goalByClass)
}

export class BrowserVisionRecognitionProvider implements RecognitionProvider {
  private listeners = new Set<(snapshot: RecognitionSnapshot) => void>()
  private model: cocoSsd.ObjectDetection | null = null
  private timerId: number | null = null
  private running = false
  private inFlight = false
  private video: HTMLVideoElement | null = null

  async start(source?: HTMLVideoElement | null) {
    if (!source) {
      return
    }

    this.video = source

    if (!this.model) {
      this.model = await cocoSsd.load({
        base: 'lite_mobilenet_v2',
      })
    }

    if (this.running) {
      return
    }

    this.running = true
    this.timerId = window.setInterval(() => {
      void this.detectFrame()
    }, 1200)
    await this.detectFrame()
  }

  stop() {
    this.running = false
    this.video = null
    this.inFlight = false

    if (this.timerId !== null) {
      window.clearInterval(this.timerId)
      this.timerId = null
    }
  }

  subscribe(listener: (snapshot: RecognitionSnapshot) => void) {
    this.listeners.add(listener)

    return () => {
      this.listeners.delete(listener)
    }
  }

  private async detectFrame() {
    if (!this.running || !this.video || !this.model || this.inFlight) {
      return
    }

    if (this.video.readyState < 2 || this.video.videoWidth === 0 || this.video.videoHeight === 0) {
      return
    }

    this.inFlight = true

    try {
      const predictions = (await this.model.detect(this.video, 10)) as CocoPrediction[]
      const detections = predictions
        .filter((prediction) => prediction.score >= 0.55 && prediction.class in goalByClass)
        .sort((left, right) => right.score - left.score)
        .map((prediction) => ({
          label: prediction.class,
          score: prediction.score,
          bbox: prediction.bbox,
          goal: {
            ...goalByClass[prediction.class],
            confidence: prediction.score,
          },
        }))

      const snapshot: RecognitionSnapshot = {
        timestamp: Date.now(),
        detections,
      }

      this.listeners.forEach((listener) => listener(snapshot))
    } finally {
      this.inFlight = false
    }
  }
}

export class JiuwenRecognitionProvider implements RecognitionProvider {
  async start(source?: HTMLVideoElement | null) {
    void source
  }

  stop() {}

  subscribe(listener: (snapshot: RecognitionSnapshot) => void) {
    void listener
    return () => {}
  }
}
