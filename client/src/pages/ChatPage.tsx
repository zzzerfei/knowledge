import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent, TouchEvent, WheelEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { DeleteOutlined, DownOutlined, PlusOutlined } from '@ant-design/icons'
import { App, Button, Empty, Input, Space, Typography, message } from 'antd'
import { aiApi, feedbackApi } from '../api'
import { ApiError } from '../api/client'
import { getAccessToken } from '../auth'
import {
  ChatMessageParts,
  historyToUIMessages,
  type KhUIMessage,
} from '../components/ChatMessageParts'
import type { ChatMessage, ChatSession, FeedbackItem } from '../types'
import { formatTime } from '../utils'

const CHAT_ID = 'kh-chat' // useChat 会话键，切页面时复用同一条流

export default function ChatPage() {
  const navigate = useNavigate()
  const { modal } = App.useApp()
  const [params] = useSearchParams()
  const sessionId = params.get('session') || undefined

  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [feedbackByMessage, setFeedbackByMessage] = useState<
    Record<string, FeedbackItem>
  >({})
  const [input, setInput] = useState('')
  const logRef = useRef<HTMLDivElement>(null)
  const sessionIdRef = useRef(sessionId)
  const lastSessionRef = useRef<string | undefined>(sessionId)
  const loadedSessionRef = useRef<string | undefined>(undefined)
  /** true 时流式输出自动滚到底；用户上滑后解开，避免抢滚动 */
  const pinBottomRef = useRef(true)
  /** 程序滚动时忽略 onScroll，避免误判为用户离开底部 */
  const autoScrollingRef = useRef(false)
  const scrollRafRef = useRef<number | null>(null)
  const touchYRef = useRef<number | null>(null)
  const [showJump, setShowJump] = useState(false)
  sessionIdRef.current = sessionId

  const transport = useMemo(
    () =>
      new DefaultChatTransport<KhUIMessage>({
        api: '/api/ai/chat/stream',
        headers: () => {
          const token = getAccessToken()
          const headers: Record<string, string> = {}
          if (token) headers.Authorization = `Bearer ${token}`
          return headers
        },
      }),
    [],
  )

  const { messages, sendMessage, setMessages, status, stop, error } = useChat<KhUIMessage>({
    id: CHAT_ID,
    transport,
    onData: (part) => {
      if (part.type !== 'data-session') return
      const nextId = part.data.sessionId
      if (!nextId) return
      lastSessionRef.current = nextId
      if (nextId === sessionIdRef.current) return
      loadedSessionRef.current = nextId
      navigate(`/chat?session=${nextId}`, { replace: true })
    },
    onFinish: () => {
      void loadSessions()
      // 流结束后服务端才落库；稍后换回带数据库 ID 的消息，反馈按钮才能用
      const sid = lastSessionRef.current || sessionIdRef.current
      if (sid) window.setTimeout(() => void refreshPersisted(sid), 800)
    },
    onError: (err) => {
      message.error(err.message || '请求失败')
    },
  })

  const streaming = status === 'submitted' || status === 'streaming'
  const busy = streaming
  const streamingRef = useRef(false)
  streamingRef.current = streaming

  async function loadSessions() {
    try {
      const res = await aiApi.sessions()
      setSessions(res.items)
    } catch {
      /* 列表失败不挡问答 */
    }
  }

  async function loadFeedback(sessionId: string) {
    try {
      const rows = await feedbackApi.list(sessionId)
      setFeedbackByMessage(
        Object.fromEntries(rows.map((row) => [row.messageId, row])),
      )
    } catch {
      // 新会话还没有反馈记录；不要影响问答
      setFeedbackByMessage({})
    }
  }

  async function refreshPersisted(sessionId: string, attempt = 0) {
    // 用户可能已经发了下一问；不要用上一次落库结果覆盖正在流式的消息
    if (streamingRef.current) return
    try {
      const rows = await aiApi.messages(sessionId)
      const hasAssistant = rows.some((row) => row.role === 'assistant')
      if (!hasAssistant && attempt < 4) {
        window.setTimeout(
          () => void refreshPersisted(sessionId, attempt + 1),
          500,
        )
        return
      }
      if (rows.length) setMessages(historyToUIMessages(rows))
      await loadFeedback(sessionId)
    } catch {
      // 落库有延迟或会话刚删；保留当前流式消息，等用户下次进入会话再回填
    }
  }

  async function handleFeedback(
    messageId: string,
    rating: 1 | -1,
    reason?: string,
  ) {
    const current = feedbackByMessage[messageId]
    try {
      if (current?.rating === rating) {
        await feedbackApi.remove(messageId)
        setFeedbackByMessage((prev) => {
          const next = { ...prev }
          delete next[messageId]
          return next
        })
        return
      }
      const saved = await feedbackApi.upsert(messageId, rating, reason)
      setFeedbackByMessage((prev) => ({ ...prev, [messageId]: saved }))
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : '反馈提交失败')
    }
  }

  useEffect(() => {
    void loadSessions()
  }, [])

  useEffect(() => {
    if (streaming) return
    if (!sessionId) {
      if (loadedSessionRef.current) {
        loadedSessionRef.current = undefined
        setMessages([])
        setFeedbackByMessage({})
      }
      return
    }
    if (loadedSessionRef.current === sessionId) return
    let cancelled = false
    lastSessionRef.current = sessionId
    aiApi
      .messages(sessionId)
      .then((rows: ChatMessage[]) => {
        if (cancelled) return
        loadedSessionRef.current = sessionId
        setMessages(historyToUIMessages(rows))
        void loadFeedback(sessionId)
      })
      .catch((err) => {
        if (!cancelled) {
          loadedSessionRef.current = undefined
          message.error(err instanceof ApiError ? err.message : '加载会话失败')
          navigate('/chat', { replace: true })
        }
      })
    return () => {
      cancelled = true
    }
    // setMessages 在 useChat 内部可能每次渲染换引用，放进依赖会让请求被立刻取消
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, streaming, navigate])

  function gapToBottom(el: HTMLElement) {
    return el.scrollHeight - el.scrollTop - el.clientHeight
  }

  function syncJumpButton() {
    const el = logRef.current
    const overflow = !!el && el.scrollHeight - el.clientHeight > 8
    const next = !pinBottomRef.current && overflow
    setShowJump((prev) => (prev === next ? prev : next))
  }

  function setPinned(next: boolean) {
    pinBottomRef.current = next
    if (!next && scrollRafRef.current != null) {
      cancelAnimationFrame(scrollRafRef.current)
      scrollRafRef.current = null
    }
    syncJumpButton()
  }

  function scrollToBottom() {
    const el = logRef.current
    if (!el || !pinBottomRef.current) return
    autoScrollingRef.current = true
    el.scrollTop = el.scrollHeight
    requestAnimationFrame(() => {
      autoScrollingRef.current = false
    })
  }

  function onLogScroll() {
    if (autoScrollingRef.current) return
    const el = logRef.current
    if (!el) return
    setPinned(gapToBottom(el) < 48)
  }

  /** 滚轮向上立刻取消钉底；向下接近底部再钉回 */
  function onLogWheel(e: WheelEvent<HTMLDivElement>) {
    if (e.deltaY < 0) {
      setPinned(false)
      return
    }
    const el = logRef.current
    if (el && gapToBottom(el) - e.deltaY < 48) setPinned(true)
  }

  function onLogTouchStart(e: TouchEvent<HTMLDivElement>) {
    touchYRef.current = e.touches[0]?.clientY ?? null
  }

  function onLogTouchMove(e: TouchEvent<HTMLDivElement>) {
    const y = e.touches[0]?.clientY
    if (touchYRef.current != null && y != null && y > touchYRef.current + 6) {
      setPinned(false)
    }
    touchYRef.current = y ?? null
  }

  function jumpToBottom() {
    setPinned(true)
    scrollToBottom()
  }

  useEffect(() => {
    if (!pinBottomRef.current) return
    if (scrollRafRef.current != null) cancelAnimationFrame(scrollRafRef.current)
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null
      scrollToBottom()
    })
    return () => {
      if (scrollRafRef.current != null) {
        cancelAnimationFrame(scrollRafRef.current)
        scrollRafRef.current = null
      }
    }
  }, [messages, status])

  async function send() {
    const text = input.trim()
    if (!text || busy) return
    setInput('')
    setPinned(true)
    await sendMessage({ text }, { body: { sessionId } })
  }

  function switchSession(id?: string) {
    if (busy) {
      message.warning('请等待当前回答结束再切换会话')
      return
    }
    navigate(id ? `/chat?session=${id}` : '/chat')
  }

  async function onNew() {
    if (busy) {
      message.warning('请等待当前回答结束再开新对话')
      return
    }
    try {
      const created = await aiApi.createSession()
      loadedSessionRef.current = created.id
      lastSessionRef.current = created.id
      setMessages([])
      setFeedbackByMessage({})
      navigate(`/chat?session=${created.id}`)
      void loadSessions()
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : '创建失败')
    }
  }

  function onRemove(id: string, e: MouseEvent) {
    e.stopPropagation()
    if (busy) {
      message.warning('请等待当前回答结束再删除')
      return
    }
    modal.confirm({
      title: '确定删除对话？',
      content: '删除后，聊天记录将不可恢复。',
      okText: '删除',
      cancelText: '取消',
      okType: 'danger',
      centered: true,
      onOk: async () => {
        try {
          await aiApi.removeSession(id)
          if (sessionId === id) {
            loadedSessionRef.current = undefined
            lastSessionRef.current = undefined
            setMessages([])
            setFeedbackByMessage({})
            navigate('/chat')
          }
          void loadSessions()
        } catch (err) {
          message.error(err instanceof ApiError ? err.message : '删除失败')
          throw err
        }
      },
    })
  }

  return (
    <div className="kh-page kh-chat-layout">
      <aside className="kh-chat-sessions">
        <Button type="primary" icon={<PlusOutlined />} block disabled={busy} onClick={() => void onNew()}>
          新对话
        </Button>
        <div className="kh-chat-session-list">
          {sessions.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有会话" />
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className={`kh-chat-session-item${sessionId === s.id ? ' active' : ''}${busy ? ' disabled' : ''}`}
                onClick={() => switchSession(s.id)}
              >
                <div className="kh-chat-session-title">{s.title}</div>
                <div className="kh-chat-session-meta">
                  <span>{formatTime(s.updatedAt)}</span>
                  <DeleteOutlined onClick={(e) => onRemove(s.id, e)} />
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
      <div className="kh-chat-main">
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          知识问答
        </Typography.Title>
        <Typography.Paragraph type="secondary">
          只会检索你有权限的文档（公开、所在团队、自己写的）。先识别意图，再按需检索知识库、图谱或联网；资料不切题时由助手改写问题再查。
        </Typography.Paragraph>
        <div className="kh-chat-log-wrap">
          <div
            className="kh-chat-log"
            ref={logRef}
            onScroll={onLogScroll}
            onWheel={onLogWheel}
            onTouchStart={onLogTouchStart}
            onTouchMove={onLogTouchMove}
          >
            {messages.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="输入问题开始一段对话" />
            ) : (
              messages.map((m, i) => {
                const liveAssistant =
                  streaming && m.role === 'assistant' && i === messages.length - 1
                return (
                  <div key={m.id} className={`kh-bubble ${m.role}`}>
                    <ChatMessageParts
                      messageId={m.id}
                      parts={m.parts}
                      role={m.role}
                      showSources={!liveAssistant}
                      feedback={
                        liveAssistant ? undefined : feedbackByMessage[m.id]
                      }
                      onFeedback={liveAssistant ? undefined : handleFeedback}
                    />
                  </div>
                )
              })
            )}
            {error ? <div className="kh-chat-error">{error.message}</div> : null}
          </div>
          {showJump ? (
            <Button
              className="kh-chat-jump"
              size="small"
              icon={<DownOutlined />}
              onClick={jumpToBottom}
            >
              回到底部
            </Button>
          ) : null}
        </div>
        <Space.Compact style={{ width: '100%' }}>
          <Input
            size="large"
            placeholder="例如：上线前如何做金丝雀验证？"
            value={input}
            disabled={busy}
            onChange={(e) => setInput(e.target.value)}
            onPressEnter={() => void send()}
          />
          {streaming ? (
            <Button size="large" onClick={() => void stop()}>
              停止
            </Button>
          ) : (
            <Button type="primary" size="large" onClick={() => void send()}>
              发送
            </Button>
          )}
        </Space.Compact>
      </div>
    </div>
  )
}
