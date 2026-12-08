import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Button,
  Drawer,
  Empty,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  message,
} from 'antd'
import { adminFeedbackApi } from '../../api'
import { ApiError } from '../../api/client'
import type {
  AdminFeedbackDetail,
  FeedbackStatus,
} from '../../types'
import { formatTime } from '../../utils'
import {
  STATUS_OPTIONS,
  ratingTag,
  splitList,
  statusTag,
} from './feedback-shared'

type Props = {
  open: boolean
  detail: AdminFeedbackDetail | null
  loading: boolean
  onClose: () => void
  onUpdated: (detail: AdminFeedbackDetail) => void
  onCaseCreated: () => void
}

export default function FeedbackDetailDrawer({
  open,
  detail,
  loading,
  onClose,
  onUpdated,
  onCaseCreated,
}: Props) {
  const navigate = useNavigate()
  const [traceOpen, setTraceOpen] = useState(false)
  const [triageStatus, setTriageStatus] = useState<FeedbackStatus>('open')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [answerable, setAnswerable] = useState(true)
  const [goldDocs, setGoldDocs] = useState<string[]>([])
  const [keyPoints, setKeyPoints] = useState('')
  const [mustNotContain, setMustNotContain] = useState('')
  const [promoting, setPromoting] = useState(false)

  const goldDocOptions = useMemo(
    () =>
      (detail?.sources ?? []).map((source) => ({
        value: source.documentTitle,
        label: source.documentTitle,
      })),
    [detail],
  )

  useEffect(() => {
    if (!detail) return
    setTriageStatus(detail.status)
    setNote(detail.adminNote ?? '')
    setAnswerable(true)
    setGoldDocs([])
    setKeyPoints('')
    setMustNotContain('')
    setTraceOpen(false)
    // 只在切换到另一条反馈时重置表单
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.id])

  async function saveTriage() {
    if (!detail) return
    setSaving(true)
    try {
      const updated = await adminFeedbackApi.triage(detail.id, {
        status: triageStatus,
        adminNote: note.trim() || undefined,
      })
      onUpdated(updated)
      message.success('处理结果已保存')
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function promote() {
    if (!detail) return
    setPromoting(true)
    try {
      const created = await adminFeedbackApi.promote(detail.id, {
        answerable,
        goldDocTitles: answerable ? goldDocs : [],
        keyPoints: splitList(keyPoints),
        mustNotContain: splitList(mustNotContain),
      })
      onUpdated({ ...detail, promotedCaseId: created.id })
      message.success('已提升为评测用例')
      onCaseCreated()
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '提升失败')
    } finally {
      setPromoting(false)
    }
  }

  return (
    <>
      <Drawer
        title="反馈详情"
        size={760}
        open={open}
        destroyOnHidden
        onClose={onClose}
      >
        {loading ? (
          <Spin />
        ) : !detail ? (
          <Empty description="反馈不存在" />
        ) : (
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Space wrap>
              {ratingTag(detail.rating)}
              {statusTag(detail.status)}
              <Tag>用户：{detail.user.realName}</Tag>
              <Tag>{formatTime(detail.createdAt)}</Tag>
            </Space>

            <div>
              <div className="kh-section-title">问题</div>
              <div>{detail.question || '-'}</div>
            </div>
            <div>
              <div className="kh-section-title">回答</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{detail.answer || '-'}</div>
            </div>
            <div>
              <div className="kh-section-title">用户原因</div>
              <div>{detail.reason || '未填写'}</div>
            </div>
            <div>
              <div className="kh-section-title">引用</div>
              {detail.sources?.length ? (
                <ul>
                  {detail.sources.map((source) => (
                    <li key={`${source.index}-${source.documentId}`}>
                      [{source.index}] {source.documentTitle}
                      {source.heading ? ` · ${source.heading}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <div>无引用</div>
              )}
            </div>
            <div>
              <div className="kh-section-title">trace</div>
              {detail.traceId ? (
                <Space wrap>
                  <code>{detail.traceId}</code>
                  <Button size="small" onClick={() => setTraceOpen(true)}>
                    查看 trace
                  </Button>
                  <Button
                    size="small"
                    onClick={() =>
                      navigate(
                        `/admin/observability?trace=${encodeURIComponent(
                          detail.traceId!,
                        )}`,
                      )
                    }
                  >
                    在观测页打开
                  </Button>
                </Space>
              ) : (
                <div>该反馈没有 trace_id</div>
              )}
            </div>

            <div>
              <div className="kh-section-title">处理</div>
              <Space orientation="vertical" style={{ width: '100%' }}>
                <span data-testid="feedback-triage-status">
                  <Select
                    value={triageStatus}
                    style={{ width: 180 }}
                    options={STATUS_OPTIONS.filter(
                      (item) => item.value !== 'all',
                    )}
                    onChange={(value) => setTriageStatus(value as FeedbackStatus)}
                  />
                </span>
                <span
                  data-testid="feedback-admin-note"
                  style={{ width: '100%' }}
                >
                  <Input.TextArea
                    value={note}
                    maxLength={500}
                    autoSize={{ minRows: 2, maxRows: 4 }}
                    placeholder="处理说明，例如：已补引用 / 已转交文档负责人"
                    onChange={(event) => setNote(event.target.value)}
                  />
                </span>
                <Button
                  type="primary"
                  loading={saving}
                  onClick={() => void saveTriage()}
                >
                  保存处理
                </Button>
              </Space>
            </div>

            <div>
              <div className="kh-section-title">提升为评测用例</div>
              {detail.promotedCaseId ? (
                <Tag color="green">已提升：{detail.promotedCaseId}</Tag>
              ) : (
                <Space orientation="vertical" style={{ width: '100%' }}>
                  <Space>
                    <span>可回答</span>
                    <Switch
                      checked={answerable}
                      onChange={setAnswerable}
                      checkedChildren="可答"
                      unCheckedChildren="拒答"
                    />
                  </Space>
                  <span
                    data-testid="feedback-gold-docs"
                    style={{ width: '100%' }}
                  >
                    <Select
                      mode="tags"
                      value={goldDocs}
                      options={goldDocOptions}
                      placeholder="金标文档标题，回车添加"
                      style={{ width: '100%' }}
                      onChange={setGoldDocs}
                    />
                  </span>
                  <span
                    data-testid="feedback-key-points"
                    style={{ width: '100%' }}
                  >
                    <Input
                      value={keyPoints}
                      placeholder="回答必须包含的要点，用逗号分隔"
                      onChange={(event) => setKeyPoints(event.target.value)}
                    />
                  </span>
                  <span
                    data-testid="feedback-must-not"
                    style={{ width: '100%' }}
                  >
                    <Input
                      value={mustNotContain}
                      placeholder="回答不得包含的内容，用逗号分隔"
                      onChange={(event) => setMustNotContain(event.target.value)}
                    />
                  </span>
                  <Button
                    type="primary"
                    loading={promoting}
                    onClick={() => void promote()}
                  >
                    提升为评测用例
                  </Button>
                </Space>
              )}
            </div>
          </Space>
        )}
      </Drawer>

      <Modal
        title="trace"
        open={traceOpen}
        footer={null}
        width={720}
        onCancel={() => setTraceOpen(false)}
      >
        {detail ? (
          <Space orientation="vertical" size={12} style={{ width: '100%' }}>
            <div>
              <div className="kh-section-title">trace_id</div>
              <code>{detail.traceId || '-'}</code>
            </div>
            <div>
              <div className="kh-section-title">问题</div>
              <div>{detail.question || '-'}</div>
            </div>
            <div>
              <div className="kh-section-title">回答</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>
                {detail.answer || '-'}
              </div>
            </div>
            <div>
              <div className="kh-section-title">检索引用</div>
              {detail.sources?.length ? (
                <ol>
                  {detail.sources.map((source) => (
                    <li key={`${source.index}-${source.documentId}`}>
                      {source.documentTitle}
                      {source.heading ? ` · ${source.heading}` : ''}
                    </li>
                  ))}
                </ol>
              ) : (
                <div>无引用</div>
              )}
            </div>
            <div className="kh-stat-foot">
              阶段耗时 span 在批次 3 接入观测页；本页先展示该轮问题、回答与引用。
            </div>
          </Space>
        ) : null}
      </Modal>
    </>
  )
}
