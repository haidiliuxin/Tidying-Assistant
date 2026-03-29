import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { fetchAiGuide, type AiGuide, type GuideContext } from './services/guide'
import type {
  CleanupGoal,
  DestinationKey,
  DetectedItem,
  NormalizedZone,
  RecognitionProvider,
  RecognitionSnapshot,
} from './services/recognition'
import {
  BrowserVisionRecognitionProvider,
  destinationLabels,
  supportedCleanupGoals,
} from './services/recognition'

const encouragements = [
  '太棒了，我们一步一步来。',
  '你已经做得很好啦。',
  '找到它，再把它送回家。',
  '收好这一件，我们就更整齐一点。',
]

function describeScreenPosition(zone: NormalizedZone) {
  const centerX = zone.x + zone.width / 2
  const centerY = zone.y + zone.height / 2

  const horizontal =
    centerX < 0.35 ? '画面的左边' : centerX > 0.65 ? '画面的右边' : '画面的中间'
  const vertical =
    centerY < 0.3 ? '偏上面' : centerY > 0.7 ? '偏下面' : '差不多在中间高度'

  return `${horizontal}，${vertical}`
}

function buildGuideContext(
  detection: DetectedItem,
  zone: NormalizedZone,
  videoSize: { width: number; height: number },
): GuideContext {
  const itemCenterX = detection.bbox[0] + detection.bbox[2] / 2
  const itemCenterY = detection.bbox[1] + detection.bbox[3] / 2
  const zoneCenterX = (zone.x + zone.width / 2) * videoSize.width
  const zoneCenterY = (zone.y + zone.height / 2) * videoSize.height

  const dx = zoneCenterX - itemCenterX
  const dy = zoneCenterY - itemCenterY
  const absDx = Math.abs(dx)
  const absDy = Math.abs(dy)

  const objectHorizontal =
    itemCenterX < videoSize.width * 0.35
      ? '物品现在在孩子偏左手这边'
      : itemCenterX > videoSize.width * 0.65
        ? '物品现在在孩子偏右手这边'
        : '物品现在在孩子前面中间'
  const objectVertical =
    itemCenterY < videoSize.height * 0.3
      ? '而且位置比较靠前上方'
      : itemCenterY > videoSize.height * 0.72
        ? '而且位置比较靠脚边下面'
        : '而且高度差不多在中间'

  const destinationHint = `目标收纳区在${describeScreenPosition(zone)}`

  let movementHint = '拿起来后朝目标区域走过去'
  if (absDx > absDy) {
    movementHint = dx > 0 ? '拿起来后往孩子的右边移动' : '拿起来后往孩子的左边移动'
  } else if (absDy > videoSize.height * 0.12) {
    movementHint = dy > 0 ? '拿起来后往前下方一点点放过去' : '拿起来后往前上方一点点放过去'
  }

  const distance = Math.hypot(dx / videoSize.width, dy / videoSize.height)
  const distanceHint =
    distance < 0.18 ? '目标离得很近，伸手过去就差不多了'
    : distance < 0.38
      ? '目标不算远，走一小步或者侧一下身就能到'
      : '目标稍微有点远，要抱着物品再走几步'

  const actionHint =
    absDy > absDx
      ? dy > 0
        ? '可以先拿起来，再轻轻往下面放'
        : '可以先拿起来，再往上面的位置送过去'
      : dx > 0
        ? '可以先拿起来，转向右边，再放进去'
        : '可以先拿起来，转向左边，再放进去'

  return {
    objectSideHint: `${objectHorizontal}，${objectVertical}`,
    destinationSideHint: destinationHint,
    movementHint,
    distanceHint,
    actionHint,
  }
}

function buildFallbackGuide(goal: CleanupGoal, context: GuideContext): AiGuide {
  return {
    speech: `${context.objectSideHint}。${context.destinationSideHint}。${context.movementHint}，${context.actionHint}，把${goal.itemName}放到${goal.destinationName}。`,
    visualHint: `${context.movementHint}，${context.distanceHint}。${goal.instruction}`,
    encouragement: encouragements[Math.floor(Math.random() * encouragements.length)],
  }
}

function isDetectionInsideZone(
  detection: DetectedItem,
  zone: NormalizedZone,
  videoSize: { width: number; height: number },
) {
  const centerX = detection.bbox[0] + detection.bbox[2] / 2
  const centerY = detection.bbox[1] + detection.bbox[3] / 2

  return (
    centerX >= zone.x * videoSize.width &&
    centerX <= (zone.x + zone.width) * videoSize.width &&
    centerY >= zone.y * videoSize.height &&
    centerY <= (zone.y + zone.height) * videoSize.height
  )
}

function clampZone(zone: NormalizedZone): NormalizedZone {
  const x1 = Math.max(0, Math.min(1, zone.x))
  const y1 = Math.max(0, Math.min(1, zone.y))
  const x2 = Math.max(x1 + 0.02, Math.min(1, zone.x + zone.width))
  const y2 = Math.max(y1 + 0.02, Math.min(1, zone.y + zone.height))

  return {
    x: x1,
    y: y1,
    width: x2 - x1,
    height: y2 - y1,
  }
}

const initialDestinationZones: Record<DestinationKey, NormalizedZone> = {
  'toy-basket': { x: 0.03, y: 0.68, width: 0.28, height: 0.22 },
  bookshelf: { x: 0.68, y: 0.04, width: 0.28, height: 0.24 },
  'hook-rail': { x: 0.7, y: 0.35, width: 0.24, height: 0.2 },
  'shoe-rack': { x: 0.68, y: 0.72, width: 0.28, height: 0.2 },
}

function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const spokenRef = useRef('')
  const guidedGoalRef = useRef('')
  const requestingGoalRef = useRef('')
  const spokenGoalRef = useRef('')
  const currentGoalRef = useRef<CleanupGoal | null>(null)
  const currentGuideContextRef = useRef<GuideContext | null>(null)
  const autoCompletedRef = useRef<string[]>([])
  const completionStreaksRef = useRef<Record<string, number>>({})
  const providerRef = useRef<RecognitionProvider>(new BrowserVisionRecognitionProvider())
  const dragStartRef = useRef<{ x: number; y: number } | null>(null)
  const [cameraEnabled, setCameraEnabled] = useState(false)
  const [speechEnabled, setSpeechEnabled] = useState(true)
  const [snapshot, setSnapshot] = useState<RecognitionSnapshot>({ timestamp: 0, detections: [] })
  const [aiGuideState, setAiGuideState] = useState<{
    goalId: string
    guide: AiGuide
    mode: 'ready' | 'fallback'
  } | null>(null)
  const [videoSize, setVideoSize] = useState({ width: 1, height: 1 })
  const [completedIds, setCompletedIds] = useState<string[]>([])
  const [destinationZones, setDestinationZones] = useState(initialDestinationZones)
  const [isCalibrating, setIsCalibrating] = useState(false)
  const [editingDestination, setEditingDestination] = useState<DestinationKey>('toy-basket')
  const [draftZone, setDraftZone] = useState<NormalizedZone | null>(null)

  const visibleGoals = useMemo(() => {
    const grouped = new Map<string, DetectedItem>()

    snapshot.detections.forEach((detection) => {
      const existing = grouped.get(detection.goal.id)
      if (!existing || detection.score > existing.score) {
        grouped.set(detection.goal.id, detection)
      }
    })

    return [...grouped.values()]
  }, [snapshot.detections])

  const pendingItems = useMemo(
    () =>
      visibleGoals.filter((detection) => {
        if (completedIds.includes(detection.goal.id)) {
          return false
        }

        const zone = destinationZones[detection.goal.destinationKey]
        return !isDetectionInsideZone(detection, zone, videoSize)
      }),
    [completedIds, destinationZones, videoSize, visibleGoals],
  )

  const pendingGoals = pendingItems.map((item) => item.goal)
  const currentGoal = pendingGoals[0] ?? null
  const currentPendingItem = pendingItems[0] ?? null
  const visionStatus = !cameraEnabled
    ? '视觉模型未启动'
    : snapshot.detections.length > 0
      ? `实时识别中，看到 ${snapshot.detections.length} 件支持的物品`
      : '视觉模型已启动，等待看到支持的物品'
  const statusText = !cameraEnabled
    ? '等待开启摄像头'
    : isCalibrating
      ? `家长标注中，请在画面里框出${destinationLabels[editingDestination]}`
      : pendingGoals.length > 0
        ? `待收拾 ${pendingGoals.length} 件，先整理 ${pendingGoals[0].itemName}`
        : snapshot.detections.length > 0
          ? '当前画面里的物品都已经归位'
          : '等待看到需要收拾的物品'
  const aiStatus = !currentGoal
    ? snapshot.detections.length > 0
      ? '检测到的物品都已在正确位置'
      : '等待 DeepSeek 指导'
    : aiGuideState?.goalId !== currentGoal.id
      ? 'DeepSeek 正在生成收纳指导，超时会自动切换本地提示'
      : aiGuideState.mode === 'ready'
        ? 'DeepSeek 指导已就绪'
        : 'DeepSeek 响应超时或不可用，已切换本地提示'
  const aiGuide = currentGoal && aiGuideState?.goalId === currentGoal.id ? aiGuideState.guide : null
  const currentGuideContext = useMemo(() => {
    if (!currentGoal || !currentPendingItem) {
      return null
    }

    return buildGuideContext(
      currentPendingItem,
      destinationZones[currentGoal.destinationKey],
      videoSize,
    )
  }, [currentGoal, currentPendingItem, destinationZones, videoSize])
  const currentGoalId = currentGoal?.id ?? ''

  useEffect(() => {
    currentGoalRef.current = currentGoal
    currentGuideContextRef.current = currentGuideContext
  }, [currentGoal, currentGuideContext])

  useEffect(() => {
    autoCompletedRef.current = completedIds
  }, [completedIds])

  useEffect(() => {
    const provider = providerRef.current
    const unsubscribe = provider.subscribe((nextSnapshot) => {
      setSnapshot(nextSnapshot)
    })

    return () => {
      unsubscribe()
      provider.stop()
    }
  }, [])

  useEffect(() => {
    const nextStreaks: Record<string, number> = {}
    const newlyCompleted: string[] = []

    visibleGoals.forEach((detection) => {
      if (autoCompletedRef.current.includes(detection.goal.id)) {
        return
      }

      const zone = destinationZones[detection.goal.destinationKey]
      const inCorrectZone = isDetectionInsideZone(detection, zone, videoSize)
      const currentStreak = inCorrectZone ? (completionStreaksRef.current[detection.goal.id] ?? 0) + 1 : 0

      nextStreaks[detection.goal.id] = currentStreak

      if (currentStreak >= 2) {
        newlyCompleted.push(detection.goal.id)
      }
    })

    completionStreaksRef.current = nextStreaks

    if (newlyCompleted.length === 0) {
      return
    }

    const merged = [...new Set([...autoCompletedRef.current, ...newlyCompleted])]
    autoCompletedRef.current = merged
    setCompletedIds(merged)

    if (currentGoal && newlyCompleted.includes(currentGoal.id)) {
      guidedGoalRef.current = ''
      requestingGoalRef.current = ''
      spokenGoalRef.current = ''
      spokenRef.current = ''
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    }
  }, [currentGoal, destinationZones, videoSize, visibleGoals])

  useEffect(() => {
    const goal = currentGoalRef.current
    const guideContext = currentGuideContextRef.current

    if (!currentGoalId || !goal || !guideContext || isCalibrating) {
      return
    }

    if (guidedGoalRef.current === currentGoalId) {
      return
    }

    if (requestingGoalRef.current === currentGoalId) {
      return
    }

    let cancelled = false
    const goalId = currentGoalId
    requestingGoalRef.current = goalId

    fetchAiGuide(goal, guideContext)
      .then((guide) => {
        if (!cancelled) {
          requestingGoalRef.current = ''
          guidedGoalRef.current = goalId
          setAiGuideState({
            goalId,
            guide,
            mode: 'ready',
          })
        }
      })
      .catch(() => {
        if (!cancelled) {
          requestingGoalRef.current = ''
          guidedGoalRef.current = goalId
          setAiGuideState({
            goalId,
            guide: buildFallbackGuide(goal, guideContext),
            mode: 'fallback',
          })
        }
      })

    return () => {
      cancelled = true
      if (requestingGoalRef.current === goalId) {
        requestingGoalRef.current = ''
      }
    }
  }, [currentGoalId, isCalibrating])

  useEffect(() => {
    if (!speechEnabled || !currentGoal || isCalibrating) {
      return
    }

    if (aiGuideState?.goalId !== currentGoal.id) {
      return
    }

    if (spokenGoalRef.current === currentGoal.id) {
      return
    }

    const guide = aiGuideState.guide
    const utterance = `${guide.speech}${guide.encouragement}`

    if (spokenRef.current === utterance) {
      return
    }

    spokenRef.current = utterance
    spokenGoalRef.current = currentGoal.id

    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(utterance))
    }
  }, [aiGuideState, currentGoal, isCalibrating, speechEnabled])

  useEffect(() => {
    if (!cameraEnabled) {
      providerRef.current.stop()
      completionStreaksRef.current = {}

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop())
        streamRef.current = null
      }
      return
    }

    let disposed = false

    const enableCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        })

        if (disposed) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }

        streamRef.current = stream

        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
          setVideoSize({
            width: videoRef.current.videoWidth || 1,
            height: videoRef.current.videoHeight || 1,
          })
        }

        await providerRef.current.start(videoRef.current)
      } catch {
        setCameraEnabled(false)
      }
    }

    void enableCamera()

    return () => {
      disposed = true
    }
  }, [cameraEnabled])

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop())
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    }
  }, [])

  const resetProgress = () => {
    autoCompletedRef.current = []
    completionStreaksRef.current = {}
    setCompletedIds([])
    setSnapshot({ timestamp: 0, detections: [] })
    setAiGuideState(null)
    guidedGoalRef.current = ''
    requestingGoalRef.current = ''
    spokenGoalRef.current = ''
    spokenRef.current = ''
  }

  const toggleCamera = () => {
    if (cameraEnabled) {
      setSnapshot({ timestamp: 0, detections: [] })
      setAiGuideState(null)
      guidedGoalRef.current = ''
      requestingGoalRef.current = ''
      spokenGoalRef.current = ''
      setDraftZone(null)
      setIsCalibrating(false)
    }
    setCameraEnabled((value) => !value)
  }

  const beginCalibration = (destination: DestinationKey) => {
    spokenGoalRef.current = ''
    setEditingDestination(destination)
    setDraftZone(null)
    setIsCalibrating(true)
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isCalibrating || !stageRef.current) {
      return
    }

    const rect = stageRef.current.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height

    dragStartRef.current = { x, y }
    setDraftZone({ x, y, width: 0.01, height: 0.01 })
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isCalibrating || !stageRef.current || !dragStartRef.current) {
      return
    }

    const rect = stageRef.current.getBoundingClientRect()
    const currentX = (event.clientX - rect.left) / rect.width
    const currentY = (event.clientY - rect.top) / rect.height
    const start = dragStartRef.current

    setDraftZone(
      clampZone({
        x: Math.min(start.x, currentX),
        y: Math.min(start.y, currentY),
        width: Math.abs(currentX - start.x),
        height: Math.abs(currentY - start.y),
      }),
    )
  }

  const finishCalibration = () => {
    if (!isCalibrating || !draftZone) {
      dragStartRef.current = null
      return
    }

    setDestinationZones((current) => ({
      ...current,
      [editingDestination]: clampZone(draftZone),
    }))
    dragStartRef.current = null
    setDraftZone(null)
    setIsCalibrating(false)
  }

  const cancelCalibration = () => {
    dragStartRef.current = null
    setDraftZone(null)
    setIsCalibrating(false)
  }

  const progress = supportedCleanupGoals.length === 0 ? 0 : Math.round((completedIds.length / supportedCleanupGoals.length) * 100)

  return (
    <main className="app-shell">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">儿童收纳引导助手 MVP</p>
          <h1>让家长先框好区域，孩子按真实位置收纳</h1>
          <p className="hero-text">
            现在你可以直接在摄像头画面上框出玩具篮、书架、挂钩区和鞋架。系统会根据这些真实区域，自动判断物品是否已经放回正确位置。
          </p>
          <div className="hero-actions">
            <button className="primary-button" onClick={toggleCamera}>
              {cameraEnabled ? '关闭摄像头' : '开启摄像头'}
            </button>
            <button className="secondary-button" onClick={() => setSpeechEnabled((value) => !value)}>
              {speechEnabled ? '关闭语音' : '开启语音'}
            </button>
            <button className="ghost-button" onClick={resetProgress}>
              重置进度
            </button>
          </div>
          <div className="status-row">
            <span className="status-dot" />
            <span>{statusText}</span>
          </div>
        </div>

        <div className="camera-card">
          <div className="camera-header">
            <span>实时观察区</span>
            <span>{cameraEnabled ? '真实收纳识别' : '待启动'}</span>
          </div>
          <div
            ref={stageRef}
            className={`camera-stage${isCalibrating ? ' calibrating' : ''}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishCalibration}
            onPointerLeave={finishCalibration}
          >
            <video ref={videoRef} autoPlay muted playsInline />
            {!cameraEnabled && (
              <div className="camera-placeholder">
                <p>开启摄像头后先用右侧按钮框出真实收纳区域</p>
                <p>之后系统会根据物品是否进入对应区域自动完成</p>
              </div>
            )}

            {Object.entries(destinationZones).map(([key, zone]) => (
              <div
                key={key}
                className={`zone-overlay${currentGoal?.destinationKey === key ? ' active' : ''}${editingDestination === key && isCalibrating ? ' editing' : ''}`}
                style={{
                  left: `${zone.x * 100}%`,
                  top: `${zone.y * 100}%`,
                  width: `${zone.width * 100}%`,
                  height: `${zone.height * 100}%`,
                }}
              >
                <span>{destinationLabels[key as DestinationKey]}</span>
              </div>
            ))}

            {draftZone && (
              <div
                className="zone-overlay editing"
                style={{
                  left: `${draftZone.x * 100}%`,
                  top: `${draftZone.y * 100}%`,
                  width: `${draftZone.width * 100}%`,
                  height: `${draftZone.height * 100}%`,
                }}
              >
                <span>正在框选 {destinationLabels[editingDestination]}</span>
              </div>
            )}

            {visibleGoals.map((detection) => (
              <div
                key={`${detection.goal.id}-${Math.round(detection.bbox[0])}-${Math.round(detection.bbox[1])}`}
                className={`detection-box${completedIds.includes(detection.goal.id) ? ' settled' : ''}`}
                style={{
                  left: `${(detection.bbox[0] / videoSize.width) * 100}%`,
                  top: `${(detection.bbox[1] / videoSize.height) * 100}%`,
                  width: `${(detection.bbox[2] / videoSize.width) * 100}%`,
                  height: `${(detection.bbox[3] / videoSize.height) * 100}%`,
                }}
              >
                <span>
                  {detection.goal.itemName} {(detection.score * 100).toFixed(0)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="dashboard-grid">
        <article className="focus-card">
          <div className="card-title-row">
            <h2>当前引导</h2>
            <span>{progress}% 完成</span>
          </div>
          {currentGoal ? (
            <>
              <div className="focus-item">
                <div>
                  <p className="mini-label">现在先收</p>
                  <h3>{currentGoal.itemName}</h3>
                </div>
                <div className="confidence-badge">
                  待整理 {pendingGoals.length} 件
                </div>
              </div>

              <div className="guidance-arrow">
                <span className="arrow-label">放到这里</span>
                <strong>{currentGoal.destinationName}</strong>
                <p>{aiGuide?.visualHint ?? currentGoal.instruction}</p>
              </div>

              {aiGuide && (
                <div className="ai-guide-panel">
                  <div className="ai-guide-row">
                    <span className="ai-guide-label">语音提示</span>
                    <p>{aiGuide.speech}</p>
                  </div>
                  <div className="ai-guide-row">
                    <span className="ai-guide-label">屏幕提示</span>
                    <p>{aiGuide.visualHint}</p>
                  </div>
                  <div className="ai-guide-row">
                    <span className="ai-guide-label">鼓励话术</span>
                    <p>{aiGuide.encouragement}</p>
                  </div>
                </div>
              )}

              <p className="ai-note">{aiGuide?.encouragement ?? aiStatus}</p>
            </>
          ) : (
            <p className="empty-text">当前镜头里的支持物品都已归位，或者还没有识别到需要整理的物品。</p>
          )}
        </article>

        <article className="destinations-card">
          <div className="card-title-row">
            <h2>家长标注模式</h2>
            <span>{isCalibrating ? '框选中' : '可随时重标'}</span>
          </div>
          <div className="goal-list">
            {Object.entries(destinationLabels).map(([key, label]) => (
              <div key={key} className="zone-row">
                <div>
                  <strong>{label}</strong>
                  <p>在画面中框出这个真实收纳区</p>
                </div>
                <button
                  className={editingDestination === key && isCalibrating ? 'zone-button active' : 'zone-button'}
                  onClick={() => beginCalibration(key as DestinationKey)}
                >
                  {editingDestination === key && isCalibrating ? '正在框选' : '重新框选'}
                </button>
              </div>
            ))}
            {isCalibrating && (
              <button className="ghost-button full-width" onClick={cancelCalibration}>
                取消当前框选
              </button>
            )}
          </div>
        </article>

        <article className="checklist-card">
          <div className="card-title-row">
            <h2>实时待收拾清单</h2>
            <span>{pendingGoals.length} 件待处理</span>
          </div>
          <div className="goal-list">
            {pendingItems.length > 0 ? (
              pendingItems.map((item) => (
                <div key={item.goal.id} className="goal-row">
                  <div>
                    <strong>{item.goal.itemName}</strong>
                    <p>{item.goal.destinationName}</p>
                  </div>
                  <span>还没进入目标区域</span>
                </div>
              ))
            ) : (
              <p className="empty-text">当前镜头里没有待整理的支持物品。</p>
            )}
          </div>
        </article>

        <article className="activity-card">
          <div className="card-title-row">
            <h2>运行状态</h2>
            <span>自动完成</span>
          </div>
          <div className="activity-list">
            <div className="activity-row">
              <div>
                <strong>视觉状态</strong>
                <p>{visionStatus}</p>
              </div>
              <span>实时</span>
            </div>
            <div className="activity-row">
              <div>
                <strong>AI 指导状态</strong>
                <p>{aiStatus}</p>
              </div>
              <span>实时</span>
            </div>
            <div className="activity-row">
              <div>
                <strong>已自动完成</strong>
                <p>{completedIds.length} 件物品已进入正确区域</p>
              </div>
              <span>{snapshot.timestamp ? new Date(snapshot.timestamp).toLocaleTimeString('zh-CN') : '--:--:--'}</span>
            </div>
          </div>
        </article>
      </section>
    </main>
  )
}

export default App
