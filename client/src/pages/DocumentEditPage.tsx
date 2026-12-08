import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, Empty, Form, Input, Select, Spin, message } from 'antd'
import { categoryApi, documentApi, libraryApi } from '../api'
import { ApiError } from '../api/client'
import type { DocumentItem, LibraryItem } from '../types'
import { useAuth } from '../auth'
import { canWriteDocument, flattenCategories } from '../utils'

export default function DocumentEditPage() {
  const { id } = useParams()
  const isNew = !id
  const navigate = useNavigate()
  const user = useAuth()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(!isNew)
  const [forbidden, setForbidden] = useState(false)
  const [libraries, setLibraries] = useState<LibraryItem[]>([])
  const [categories, setCategories] = useState<{ value: string; label: string }[]>([])
  const [doc, setDoc] = useState<DocumentItem | null>(null)

  useEffect(() => {
    libraryApi
      .list()
      .then(setLibraries)
      .catch(() => setLibraries([]))
    categoryApi
      .tree()
      .then((tree) =>
        setCategories(flattenCategories(tree).map((item) => ({ value: item.id, label: item.label }))),
      )
      .catch(() => setCategories([]))
  }, [])

  useEffect(() => {
    if (!id) return
    documentApi
      .get(id)
      .then((next) => {
        if (!canWriteDocument(user, next)) {
          setForbidden(true)
          message.error('无权编辑该文档')
          return
        }
        setDoc(next)
        form.setFieldsValue({
          title: next.title,
          summary: next.summary,
          tags: next.tags,
          categoryId: next.categoryId || undefined,
          libraryId: next.libraryId || undefined,
          content: next.content,
        })
      })
      .catch((error) => {
        if (error instanceof ApiError && error.status === 403) {
          setForbidden(true)
          message.error('无权查看该文档')
        } else {
          message.error(error instanceof ApiError ? error.message : '加载失败')
        }
      })
      .finally(() => setLoading(false))
  }, [id, form, user])

  const libraryOptions = useMemo(() => {
    const options = libraries.map((library) => ({
      value: library.id,
      label: library.name,
    }))
    if (doc?.libraryId && !options.some((item) => item.value === doc.libraryId)) {
      options.push({ value: doc.libraryId, label: '当前知识库' })
    }
    return options
  }, [libraries, doc?.libraryId])

  if (loading) {
    return (
      <div className="kh-page">
        <Spin />
      </div>
    )
  }

  if (forbidden) {
    return (
      <div className="kh-page">
        <Empty description="无权编辑该文档">
          <Button onClick={() => navigate('/documents')}>返回列表</Button>
        </Empty>
      </div>
    )
  }

  return (
    <div className="kh-page">
      <h2 style={{ marginTop: 0 }}>{isNew ? '新建文档' : '编辑文档'}</h2>
      <p className="kh-access-hint">
        文档的可见性由所属知识库决定；不选知识库时落到默认知识库。
      </p>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ content: '' }}
        onFinish={async (values: {
          title: string
          summary?: string
          tags?: string
          categoryId?: string
          libraryId?: string
          content: string
        }) => {
          try {
            const payload = {
              title: values.title,
              content: values.content,
              summary: values.summary || undefined,
              tags: values.tags || undefined,
              categoryId: values.categoryId || null,
              libraryId: values.libraryId || undefined,
            }
            if (isNew) {
              const created = await documentApi.create({
                ...payload,
                status: 0,
              })
              message.success('已保存为草稿')
              navigate(`/documents/${created.id}`)
            } else if (id) {
              await documentApi.update(id, payload)
              message.success('已保存')
              navigate(`/documents/${id}`)
            }
          } catch (error) {
            message.error(error instanceof ApiError ? error.message : '保存失败')
          }
        }}
      >
        <Form.Item name="title" label="标题" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="summary" label="摘要">
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item name="tags" label="标签">
          <Input placeholder="逗号分隔，如 SOP,发布" />
        </Form.Item>
        <Form.Item name="categoryId" label="分类">
          <Select allowClear placeholder="选择分类" options={categories} />
        </Form.Item>
        <Form.Item
          name="libraryId"
          label="所属知识库"
          extra="文档继承知识库的可见性；只能选择你有权访问的库"
        >
          <Select
            allowClear
            placeholder="不选则使用默认知识库"
            options={libraryOptions}
          />
        </Form.Item>
        <Form.Item name="content" label="正文（Markdown）" rules={[{ required: true }]}>
          <Input.TextArea rows={18} />
        </Form.Item>
        <Button type="primary" htmlType="submit">
          保存
        </Button>
        <Button style={{ marginLeft: 8 }} onClick={() => navigate(-1)}>
          取消
        </Button>
      </Form>
    </div>
  )
}
