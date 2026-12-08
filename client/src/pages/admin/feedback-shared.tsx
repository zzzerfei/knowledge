import { Tag } from 'antd'
import type { FeedbackStatus } from '../../types'

export const STATUS_META: Record<
  FeedbackStatus,
  { label: string; color: string }
> = {
  open: { label: '待处理', color: 'warning' },
  triaged: { label: '已处理', color: 'success' },
  dismissed: { label: '已忽略', color: 'default' },
}

export const STATUS_OPTIONS = [
  { value: 'all', label: '全部状态' },
  { value: 'open', label: '待处理' },
  { value: 'triaged', label: '已处理' },
  { value: 'dismissed', label: '已忽略' },
]

export const RATING_OPTIONS = [
  { value: 'all', label: '全部评分' },
  { value: '1', label: '点赞' },
  { value: '-1', label: '点踩' },
]

export const DAYS_OPTIONS = [
  { value: 'all', label: '全部时间' },
  { value: '7', label: '近 7 天' },
  { value: '30', label: '近 30 天' },
]

export function statusTag(status: FeedbackStatus) {
  const meta = STATUS_META[status] ?? STATUS_META.open
  return <Tag color={meta.color}>{meta.label}</Tag>
}

export function ratingTag(rating: number) {
  return rating === 1 ? (
    <Tag color="green">点赞</Tag>
  ) : (
    <Tag color="red">点踩</Tag>
  )
}

export function splitList(text: string) {
  return text
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
}
