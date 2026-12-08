import { useEffect, useMemo, useState } from 'react'
import {
  Button,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import { adminFeedbackApi, libraryApi } from '../../api'
import { ApiError } from '../../api/client'
import type {
  AdminFeedbackDetail,
  AdminFeedbackItem,
  EvalCaseItem,
  LibraryItem,
} from '../../types'
import { formatTime } from '../../utils'
import FeedbackDetailDrawer from './FeedbackDetailDrawer'
import {
  DAYS_OPTIONS,
  RATING_OPTIONS,
  STATUS_OPTIONS,
  ratingTag,
  statusTag,
} from './feedback-shared'

export default function FeedbackAdminPage() {
  const [tab, setTab] = useState('feedback')
  const [rating, setRating] = useState('all')
  const [status, setStatus] = useState('all')
  const [days, setDays] = useState('all')
  const [libraryId, setLibraryId] = useState<string | undefined>()
  const [libraries, setLibraries] = useState<LibraryItem[]>([])

  const [items, setItems] = useState<AdminFeedbackItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)

  const [detail, setDetail] = useState<AdminFeedbackDetail | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)

  const [cases, setCases] = useState<EvalCaseItem[]>([])
  const [caseTotal, setCaseTotal] = useState(0)
  const [casePage, setCasePage] = useState(1)
  const [caseLoading, setCaseLoading] = useState(false)

  const libraryOptions = useMemo(
    () => libraries.map((item) => ({ value: item.id, label: item.name })),
    [libraries],
  )

  useEffect(() => {
    libraryApi
      .list()
      .then(setLibraries)
      .catch(() => setLibraries([]))
  }, [])

  async function loadFeedback(nextPage = page) {
    setLoading(true)
    try {
      const from =
        days === 'all'
          ? undefined
          : new Date(Date.now() - Number(days) * 86400000).toISOString()
      const res = await adminFeedbackApi.page({
        rating: rating === 'all' ? undefined : Number(rating),
        status: status === 'all' ? undefined : status,
        libraryId,
        from,
        page: nextPage,
        pageSize: 10,
      })
      setItems(res.items)
      setTotal(res.total)
      setPage(nextPage)
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '反馈加载失败')
    } finally {
      setLoading(false)
    }
  }

  async function loadCases(nextPage = casePage) {
    setCaseLoading(true)
    try {
      const res = await adminFeedbackApi.cases(nextPage, 10)
      setCases(res.items)
      setCaseTotal(res.total)
      setCasePage(nextPage)
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '用例加载失败')
    } finally {
      setCaseLoading(false)
    }
  }

  useEffect(() => {
    void loadFeedback(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rating, status, days, libraryId])

  useEffect(() => {
    if (tab === 'cases') void loadCases(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  async function openDetail(id: string) {
    setDetailOpen(true)
    setDetail(null)
    setDetailLoading(true)
    try {
      setDetail(await adminFeedbackApi.get(id))
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '详情加载失败')
      setDetailOpen(false)
    } finally {
      setDetailLoading(false)
    }
  }

  function handleUpdated(updated: AdminFeedbackDetail) {
    setDetail(updated)
    setItems((prev) =>
      prev.map((item) =>
        item.id === updated.id
          ? {
              ...item,
              status: updated.status,
              adminNote: updated.adminNote,
              promotedCaseId: updated.promotedCaseId,
            }
          : item,
      ),
    )
  }

  const feedbackTab = (
    <>
      <Space wrap style={{ marginBottom: 16 }}>
        <span data-testid="feedback-rating-filter">
          <Select
            value={rating}
            style={{ width: 120 }}
            options={RATING_OPTIONS}
            onChange={setRating}
          />
        </span>
        <span data-testid="feedback-status-filter">
          <Select
            value={status}
            style={{ width: 130 }}
            options={STATUS_OPTIONS}
            onChange={setStatus}
          />
        </span>
        <span data-testid="feedback-days-filter">
          <Select
            value={days}
            style={{ width: 130 }}
            options={DAYS_OPTIONS}
            onChange={setDays}
          />
        </span>
        <Select
          allowClear
          value={libraryId}
          placeholder="按知识库筛选"
          style={{ width: 180 }}
          options={libraryOptions}
          onChange={setLibraryId}
        />
        <Button icon={<ReloadOutlined />} onClick={() => void loadFeedback(1)}>
          刷新
        </Button>
      </Space>
      <Table
        rowKey="id"
        loading={loading}
        dataSource={items}
        pagination={{
          current: page,
          pageSize: 10,
          total,
          onChange: (next) => void loadFeedback(next),
        }}
        columns={[
          {
            title: '用户',
            dataIndex: ['user', 'realName'],
            width: 120,
          },
          {
            title: '评分',
            dataIndex: 'rating',
            width: 80,
            render: ratingTag,
          },
          {
            title: '问题',
            dataIndex: 'question',
            ellipsis: true,
          },
          {
            title: '原因',
            dataIndex: 'reason',
            ellipsis: true,
          },
          {
            title: '状态',
            dataIndex: 'status',
            width: 100,
            render: statusTag,
          },
          {
            title: '时间',
            dataIndex: 'createdAt',
            width: 170,
            render: formatTime,
          },
          {
            title: '操作',
            width: 90,
            render: (_: unknown, row: AdminFeedbackItem) => (
              <a onClick={() => void openDetail(row.id)}>查看</a>
            ),
          },
        ]}
      />
    </>
  )

  const casesTab = (
    <Table
      rowKey="id"
      loading={caseLoading}
      dataSource={cases}
      pagination={{
        current: casePage,
        pageSize: 10,
        total: caseTotal,
        onChange: (next) => void loadCases(next),
      }}
      columns={[
        {
          title: '问题',
          dataIndex: 'question',
          ellipsis: true,
        },
        {
          title: '期望',
          dataIndex: 'answerable',
          width: 100,
          render: (value: boolean) =>
            value ? (
              <Tag color="green">可答</Tag>
            ) : (
              <Tag color="orange">拒答</Tag>
            ),
        },
        {
          title: '金标文档',
          dataIndex: 'goldDocTitles',
          width: 220,
          render: (value: string[]) =>
            value.length ? value.join('、') : '-',
        },
        {
          title: '要点',
          dataIndex: 'keyPoints',
          width: 200,
          render: (value: string[]) =>
            value.length ? value.join('、') : '-',
        },
        {
          title: '导出批次',
          dataIndex: 'exportBatch',
          width: 160,
          render: (value: string | null) => value || '未导出',
        },
        {
          title: '创建时间',
          dataIndex: 'createdAt',
          width: 170,
          render: formatTime,
        },
      ]}
    />
  )

  return (
    <div className="kh-page">
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'feedback', label: '反馈列表', children: feedbackTab },
          { key: 'cases', label: '评测用例', children: casesTab },
        ]}
      />

      <FeedbackDetailDrawer
        open={detailOpen}
        detail={detail}
        loading={detailLoading}
        onClose={() => setDetailOpen(false)}
        onUpdated={handleUpdated}
        onCaseCreated={() => void loadCases(1)}
      />
    </div>
  )
}
