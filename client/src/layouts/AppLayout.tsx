import { useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  ApartmentOutlined,
  BellOutlined,
  ClusterOutlined,
  CommentOutlined,
  DatabaseOutlined,
  FileTextOutlined,
  FundOutlined,
  HomeOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MessageOutlined,
  ReadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { Avatar, Badge, Dropdown, Layout, Menu, Tag, theme } from 'antd'
import type { MenuProps } from 'antd'
import { authApi, notificationApi, teamApi } from '../api'
import { clearAuth, updateUser, useAuth } from '../auth'
import { can, displayName, isAdmin, isReviewer } from '../utils'
import { BrandLogo } from '../components/BrandLogo'
import type { TeamItem } from '../types'

const { Header, Sider, Content } = Layout

type MenuItem = NonNullable<MenuProps['items']>[number]

export default function AppLayout() {
  const user = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [myTeams, setMyTeams] = useState<TeamItem[]>([])
  const [unread, setUnread] = useState(0)
  const {
    token: { colorBgContainer },
  } = theme.useToken()

  useEffect(() => {
    authApi.me().then(updateUser).catch(() => undefined)
    teamApi.mine().then(setMyTeams).catch(() => undefined)
  }, [])

  useEffect(() => {
    let timer = 0
    const loadUnread = () => {
      notificationApi
        .unreadCount()
        .then((res) => setUnread(res.count))
        .catch(() => undefined)
    }
    loadUnread()
    timer = window.setInterval(loadUnread, 30000)
    return () => window.clearInterval(timer)
  }, [location.pathname])

  const topKey = useMemo(() => {
    if (
      location.pathname.startsWith('/documents') ||
      location.pathname.startsWith('/favorites') ||
      location.pathname.startsWith('/admin/reviews')
    ) {
      return '/documents'
    }
    if (location.pathname.startsWith('/libraries')) return '/libraries'
    if (location.pathname.startsWith('/search')) return '/search'
    if (location.pathname.startsWith('/chat')) return '/chat'
    if (location.pathname.startsWith('/graph')) return '/graph'
    if (location.pathname.startsWith('/profile')) return '/profile'
    if (location.pathname.startsWith('/notifications')) return '/notifications'
    if (location.pathname.startsWith('/admin/feedback')) return '/admin/feedback'
    if (location.pathname.startsWith('/admin')) return '/admin'
    return '/dashboard'
  }, [location.pathname])

  const topItems = useMemo(() => {
    const items: MenuItem[] = [
      { key: '/dashboard', label: '首页大盘', icon: <HomeOutlined /> },
    ]
    if (can(user, 'document:list')) {
      items.push({ key: '/documents', label: '文档管理', icon: <FileTextOutlined /> })
      items.push({ key: '/libraries', label: '知识库', icon: <DatabaseOutlined /> })
    }
    if (can(user, 'search')) {
      items.push({ key: '/search', label: '文档搜索', icon: <SearchOutlined /> })
      items.push({ key: '/chat', label: 'AI智能问答', icon: <MessageOutlined /> })
      // 图谱本期只对管理员开放
      if (isAdmin(user)) {
        items.push({ key: '/graph', label: '知识图谱', icon: <ClusterOutlined /> })
      }
    }
    if (can(user, 'profile')) {
      items.push({ key: '/profile', label: '个人中心', icon: <UserOutlined /> })
    }
    if (isReviewer(user)) {
      items.push({
        key: '/admin/feedback',
        label: '反馈处理',
        icon: <CommentOutlined />,
      })
    }
    if (isAdmin(user)) {
      items.push({ key: '/admin/users', label: '系统管理', icon: <SettingOutlined /> })
    }
    return items
  }, [user])

  const side = useMemo(() => {
    if (topKey === '/documents') {
      const items: MenuItem[] = [
        { key: '/documents', icon: <ReadOutlined />, label: '可见文档' },
        { key: '/documents/mine', icon: <FileTextOutlined />, label: '我的文档' },
        { key: '/favorites', icon: <ReadOutlined />, label: '我的收藏' },
        { key: '/documents/new', icon: <FileTextOutlined />, label: '新建文档' },
      ]
      if (isReviewer(user)) {
        items.push({ key: '/admin/reviews', icon: <BellOutlined />, label: '审核工作台' })
      }
      return { title: '文档管理', items }
    }
    if (topKey === '/libraries') {
      return {
        title: '知识库',
        items: [{ key: '/libraries', icon: <DatabaseOutlined />, label: '知识库' }],
      }
    }
    if (topKey === '/search') {
      return {
        title: '文档搜索',
        items: [{ key: '/search', icon: <SearchOutlined />, label: '全文检索' }],
      }
    }
    if (topKey === '/chat') {
      return {
        title: 'AI智能问答',
        items: [{ key: '/chat', icon: <MessageOutlined />, label: '知识问答' }],
      }
    }
    if (topKey === '/graph') {
      return {
        title: '知识图谱',
        items: [
          { key: '/graph', icon: <ApartmentOutlined />, label: '全景图谱' },
        ],
      }
    }
    if (topKey === '/profile') {
      return {
        title: '个人中心',
        items: [{ key: '/profile', icon: <UserOutlined />, label: '账号资料' }],
      }
    }
    if (topKey === '/notifications') {
      return {
        title: '通知',
        items: [{ key: '/notifications', icon: <BellOutlined />, label: '全部通知' }],
      }
    }
    if (topKey === '/admin/feedback') {
      return {
        title: '反馈处理',
        items: [
          {
            key: '/admin/feedback',
            icon: <CommentOutlined />,
            label: '反馈处理',
          },
        ],
      }
    }
    if (topKey === '/admin') {
      return {
        title: '系统管理',
        items: [
          { key: '/admin/users', icon: <UserOutlined />, label: '用户管理' },
          { key: '/admin/roles', icon: <SafetyCertificateOutlined />, label: '角色权限' },
          { key: '/admin/teams', icon: <TeamOutlined />, label: '团队管理' },
          { key: '/admin/categories', icon: <ApartmentOutlined />, label: '分类管理' },
          { key: '/admin/notifications', icon: <BellOutlined />, label: '发送通知' },
          { key: '/admin/feedback', icon: <CommentOutlined />, label: '反馈处理' },
          { key: '/admin/observability', icon: <FundOutlined />, label: '系统状态' },
        ],
      }
    }
    return {
      title: '首页大盘',
      items: [{ key: '/dashboard', icon: <HomeOutlined />, label: '工作概览' }],
    }
  }, [topKey, user])

  return (
    <Layout className="kh-root">
      <Header className="kh-header" style={{ background: colorBgContainer }}>
        <div className="kh-logo" onClick={() => navigate('/dashboard')}>
          <BrandLogo />
          <span className="kh-logo-text">Knowledge Hub</span>
        </div>
        <Menu
          className="kh-top-menu"
          mode="horizontal"
          selectedKeys={[topKey === '/admin' ? '/admin/users' : topKey]}
          items={topItems}
          onClick={({ key }) => navigate(key)}
        />
        <div className="kh-header-right">
          <Badge count={unread} size="small" className="kh-bell">
            <BellOutlined
              style={{ fontSize: 18, cursor: 'pointer' }}
              onClick={() => navigate('/notifications')}
            />
          </Badge>
          <Dropdown
            menu={{
              items: [
                ...(can(user, 'profile')
                  ? [
                      { key: 'profile', label: '个人中心' },
                      { type: 'divider' as const },
                    ]
                  : []),
                { key: 'logout', label: '退出登录' },
              ],
              onClick: ({ key }) => {
                if (key === 'profile') navigate('/profile')
                if (key === 'logout') {
                  authApi.logout().catch(() => undefined)
                  clearAuth()
                  navigate('/login')
                }
              },
            }}
          >
            <div className="kh-user">
              <Avatar size={28} icon={<UserOutlined />} src={user?.avatar || undefined} />
              <span>{displayName(user)}</span>
              {myTeams.slice(0, 2).map((team) => (
                <Tag key={team.id} style={{ marginInlineEnd: 0 }}>
                  {team.teamName}
                </Tag>
              ))}
            </div>
          </Dropdown>
        </div>
      </Header>
      <Layout>
        <Sider
          className="kh-sider"
          theme="light"
          width={220}
          collapsedWidth={64}
          collapsible
          collapsed={collapsed}
          trigger={null}
        >
          {!collapsed ? <div className="kh-sider-title">{side.title}</div> : null}
          <Menu
            mode="inline"
            selectedKeys={[location.pathname]}
            items={side.items}
            onClick={({ key }) => navigate(key)}
          />
          <div className="kh-sider-bottom" onClick={() => setCollapsed((v) => !v)}>
            {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            {!collapsed ? <span>收起菜单</span> : null}
          </div>
        </Sider>
        <Content className="kh-content">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  )
}
