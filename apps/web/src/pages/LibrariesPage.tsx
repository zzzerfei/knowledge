import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Button,
  Card,
  Col,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
  message,
} from 'antd'
import { libraryApi, teamApi } from '../api'
import { ApiError } from '../api/client'
import type { LibraryItem, TeamItem } from '../types'
import { useAuth } from '../auth'
import { flattenTeams, formatTime, isAdmin } from '../utils'

const REBUILD_META: Record<string, { color: string; label: string }> = {
  idle: { color: 'default', label: '未重建' },
  running: { color: 'processing', label: '重建中' },
  done: { color: 'success', label: '已重建' },
  failed: { color: 'error', label: '重建失败' },
}

type LibraryForm = {
  name: string
  description?: string
  teamIds?: string[]
  isPublic: boolean
  chunkStrategy: 'fixed' | 'heading'
  chunkSize: number
  chunkOverlap: number
  retrievalTopK: number
  retrievalMinScore: number
  rerankEnabled: boolean
}

export default function LibrariesPage() {
  const navigate = useNavigate()
  const user = useAuth()
  const [items, setItems] = useState<LibraryItem[]>([])
  const [teams, setTeams] = useState<TeamItem[]>([])
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState<LibraryItem | null>(null)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm<LibraryForm>()

  async function load() {
    setLoading(true)
    try {
      setItems(await libraryApi.list())
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    const teamsReq = isAdmin(user)
      ? teamApi.tree().then(flattenTeams)
      : teamApi.mine()
    teamsReq.then(setTeams).catch(() => setTeams([]))
  }, [user])

  function openCreate() {
    setEditing(null)
    form.setFieldsValue({
      name: '',
      description: '',
      teamIds: [],
      isPublic: false,
      chunkStrategy: 'fixed',
      chunkSize: 512,
      chunkOverlap: 64,
      retrievalTopK: 5,
      retrievalMinScore: 0.4,
      rerankEnabled: true,
    })
    setOpen(true)
  }

  function openEdit(item: LibraryItem) {
    setEditing(item)
    form.setFieldsValue({
      name: item.name,
      description: item.description ?? '',
      teamIds: item.teamIds?.length
        ? item.teamIds
        : item.teamId
          ? [item.teamId]
          : [],
      isPublic: item.isPublic,
      chunkStrategy: item.chunkStrategy,
      chunkSize: item.chunkSize,
      chunkOverlap: item.chunkOverlap,
      retrievalTopK: item.retrievalTopK,
      retrievalMinScore: item.retrievalMinScore,
      rerankEnabled: item.rerankEnabled,
    })
    setOpen(true)
  }

  async function submit() {
    const values = await form.validateFields()
    const body = { ...values, teamIds: values.teamIds ?? [] }
    setSaving(true)
    try {
      if (editing) {
        const res = await libraryApi.update(editing.id, body)
        message.success(
          res.needRebuild
            ? '已保存。切分参数变化，请点击「重建索引」使其生效'
            : '已保存',
        )
      } else {
        await libraryApi.create(body)
        message.success('知识库已创建')
      }
      setOpen(false)
      void load()
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function reindex(item: LibraryItem) {
    try {
      const res = await libraryApi.reindex(item.id)
      message.success(`已开始重建：${res.documents} 篇文档，后台执行中`)
      window.setTimeout(() => void load(), 3000)
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '重建失败')
    }
  }

  async function remove(item: LibraryItem) {
    try {
      const res = await libraryApi.remove(item.id)
      message.success(`已删除，级联清理 ${res.documents} 篇文档`)
      void load()
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '删除失败')
    }
  }

  return (
    <div className="kh-page">
      <Space
        style={{
          width: '100%',
          justifyContent: 'space-between',
          marginBottom: 16,
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>知识库</h2>
          <div style={{ color: 'var(--kh-text-secondary)', marginTop: 4 }}>
            库是检索权限边界，文档的切分与检索参数按库配置
          </div>
        </div>
        <Button type="primary" onClick={openCreate}>
          新建知识库
        </Button>
      </Space>

      {!items.length && !loading ? (
        <Empty description="还没有可访问的知识库" />
      ) : (
        <Row gutter={[16, 16]}>
          {items.map((item) => {
            const rebuild = REBUILD_META[item.rebuildStatus] ?? REBUILD_META.idle
            return (
              <Col xs={24} md={12} xl={8} key={item.id}>
                <Card
                  loading={loading}
                  title={
                    <Space>
                      <span>{item.name}</span>
                      {item.isPublic ? (
                        <Tag color="green">公开</Tag>
                      ) : (
                        <Tag>私有</Tag>
                      )}
                    </Space>
                  }
                  extra={
                    <Tag color={rebuild.color}>{rebuild.label}</Tag>
                  }
                >
                  <div className="kh-library-meta">
                    <span>文档 {item.documentCount} 篇</span>
                    <span>
                      切分 {item.chunkStrategy === 'heading' ? '按标题' : '按长度'}{' '}
                      {item.chunkSize}/{item.chunkOverlap}
                    </span>
                    <span>
                      检索 topK {item.retrievalTopK} ·{' '}
                      {item.rerankEnabled ? '精排开' : '精排关'}
                    </span>
                    <span>
                      最近重建 {item.lastRebuiltAt ? formatTime(item.lastRebuiltAt) : '—'}
                    </span>
                  </div>
                  {item.description ? (
                    <div style={{ marginTop: 8, color: 'var(--kh-text-secondary)' }}>
                      {item.description}
                    </div>
                  ) : null}
                  <Space style={{ marginTop: 16 }} wrap>
                    <Button
                      size="small"
                      onClick={() =>
                        navigate(`/documents?libraryId=${item.id}`)
                      }
                    >
                      查看文档
                    </Button>
                    {item.canManage ? (
                      <>
                        <Button size="small" onClick={() => openEdit(item)}>
                          配置
                        </Button>
                        <Tooltip title="按当前配置重新分块并重建向量索引">
                          <Button
                            size="small"
                            onClick={() => void reindex(item)}
                            disabled={item.rebuildStatus === 'running'}
                          >
                            重建索引
                          </Button>
                        </Tooltip>
                        <Popconfirm
                          title="删除知识库"
                          description={`将同时删除库内 ${item.documentCount} 篇文档及其索引，不可恢复`}
                          okButtonProps={{ danger: true }}
                          onConfirm={() => void remove(item)}
                        >
                          <Button size="small" danger>
                            删除
                          </Button>
                        </Popconfirm>
                      </>
                    ) : null}
                  </Space>
                </Card>
              </Col>
            )
          })}
        </Row>
      )}

      <Modal
        title={editing ? '知识库配置' : '新建知识库'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => void submit()}
        confirmLoading={saving}
        width={640}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item
            label="名称"
            name="name"
            rules={[{ required: true, message: '请输入库名称' }]}
          >
            <Input maxLength={100} placeholder="例如：产品制度库" />
          </Form.Item>
          <Form.Item label="描述" name="description">
            <Input.TextArea
              rows={2}
              maxLength={500}
              placeholder="这个库放什么内容、给谁看"
            />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="是否公开（全员可读）" name="isPublic" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                label="关联团队（可多个）"
                name="teamIds"
                extra="关联团队的成员可读；不选则仅负责人和管理员可读"
              >
                <Select
                  mode="multiple"
                  allowClear
                  placeholder="选择团队"
                  options={teams.map((team) => ({
                    value: team.id,
                    label: team.teamName,
                  }))}
                />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item label="切分策略" name="chunkStrategy">
                <Select
                  options={[
                    { value: 'fixed', label: '按长度递归切' },
                    { value: 'heading', label: '优先按标题切' },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                label="块大小（token）"
                name="chunkSize"
                rules={[{ required: true, message: '请输入块大小' }]}
              >
                <InputNumber min={64} max={4096} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                label="块重叠（token）"
                name="chunkOverlap"
                rules={[{ required: true, message: '请输入重叠大小' }]}
              >
                <InputNumber min={0} max={1024} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item label="默认 topK" name="retrievalTopK">
                <InputNumber min={1} max={20} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="分数下限" name="retrievalMinScore">
                <InputNumber
                  min={0}
                  max={1}
                  step={0.05}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                label="启用精排"
                name="rerankEnabled"
                valuePropName="checked"
              >
                <Switch />
              </Form.Item>
            </Col>
          </Row>
          <div style={{ color: 'var(--kh-text-secondary)', fontSize: 12 }}>
            修改切分参数后不会自动重建；保存后手动点「重建索引」才会按新配置重新分块。
          </div>
        </Form>
      </Modal>
    </div>
  )
}
