import { Navigate, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useAuth } from './auth'
import AppLayout from './layouts/AppLayout'
import LoginPage from './pages/LoginPage'
import DashboardPage from './pages/DashboardPage'
import SearchPage from './pages/SearchPage'
import DocumentsPage from './pages/DocumentsPage'
import LibrariesPage from './pages/LibrariesPage'
import DocumentDetailPage from './pages/DocumentDetailPage'
import DocumentEditPage from './pages/DocumentEditPage'
import ChatPage from './pages/ChatPage'
import GraphPage from './pages/GraphPage'
import ProfilePage from './pages/ProfilePage'
import UsersPage from './pages/admin/UsersPage'
import RolesPage from './pages/admin/RolesPage'
import TeamsPage from './pages/admin/TeamsPage'
import ReviewsPage from './pages/admin/ReviewsPage'
import CategoriesPage from './pages/admin/CategoriesPage'
import FavoritesPage from './pages/FavoritesPage'
import DocumentVersionsPage from './pages/DocumentVersionsPage'
import SharePage from './pages/SharePage'
import NotificationsPage from './pages/NotificationsPage'
import BroadcastPage from './pages/admin/BroadcastPage'
import FeedbackAdminPage from './pages/admin/FeedbackAdminPage'
import ObservabilityPage from './pages/admin/ObservabilityPage'
import { can, isAdmin, isReviewer } from './utils'

function Guard({ children }: { children: ReactNode }) {
  const user = useAuth()
  if (!user) return <Navigate to="/login" replace />
  return children
}

function Perm({ code, children }: { code: string; children: ReactNode }) {
  const user = useAuth()
  if (!can(user, code)) return <Navigate to="/dashboard" replace />
  return children
}

export default function App() {
  const user = useAuth()
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
      <Route path="/share/:code" element={<SharePage />} />
      <Route
        path="/"
        element={
          <Guard>
            <AppLayout />
          </Guard>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route
          path="libraries"
          element={
            <Perm code="document:list">
              <LibrariesPage />
            </Perm>
          }
        />
        <Route
          path="documents"
          element={
            <Perm code="document:list">
              <DocumentsPage key="all" />
            </Perm>
          }
        />
        <Route
          path="documents/mine"
          element={
            <Perm code="document:list">
              <DocumentsPage key="mine" mine />
            </Perm>
          }
        />
        <Route
          path="favorites"
          element={
            <Perm code="document:list">
              <FavoritesPage />
            </Perm>
          }
        />
        <Route
          path="documents/new"
          element={
            <Perm code="document:create">
              <DocumentEditPage />
            </Perm>
          }
        />
        <Route
          path="documents/:id/versions"
          element={
            <Perm code="document:list">
              <DocumentVersionsPage />
            </Perm>
          }
        />
        <Route
          path="documents/:id/edit"
          element={
            <Perm code="document:edit">
              <DocumentEditPage />
            </Perm>
          }
        />
        <Route
          path="documents/:id"
          element={
            <Perm code="document:list">
              <DocumentDetailPage />
            </Perm>
          }
        />
        <Route
          path="search"
          element={
            <Perm code="search">
              <SearchPage />
            </Perm>
          }
        />
        <Route
          path="chat"
          element={
            <Perm code="search">
              <ChatPage />
            </Perm>
          }
        />
        <Route
          path="graph"
          element={
            isAdmin(user) ? (
              <GraphPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route
          path="profile"
          element={
            <Perm code="profile">
              <ProfilePage />
            </Perm>
          }
        />
        <Route
          path="admin/users"
          element={isAdmin(user) ? <UsersPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="admin/roles"
          element={isAdmin(user) ? <RolesPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="admin/teams"
          element={isAdmin(user) ? <TeamsPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="admin/notifications"
          element={isAdmin(user) ? <BroadcastPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="admin/categories"
          element={isAdmin(user) ? <CategoriesPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="admin/reviews"
          element={isReviewer(user) ? <ReviewsPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="admin/feedback"
          element={
            isReviewer(user) ? (
              <FeedbackAdminPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
        <Route
          path="admin/observability"
          element={
            isAdmin(user) ? (
              <ObservabilityPage />
            ) : (
              <Navigate to="/dashboard" replace />
            )
          }
        />
      </Route>
      <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
    </Routes>
  )
}
