import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from './components/dashboard/DashboardLayout';
import { AuthGuestGuard } from './components/routing/AuthGuestGuard';
import { DashboardRouteGuard } from './components/routing/DashboardRouteGuard';
import { AuthProvider } from './context/AuthContext';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { SignupPage } from './pages/auth/SignupPage';
import { ChatbotPage } from './pages/dashboard/ChatbotPage';
import { CodingAssistantPage } from './pages/dashboard/CodingAssistantPage';
import { DashboardHomePage } from './pages/dashboard/DashboardHomePage';
import { FlashcardsPage } from './pages/dashboard/FlashcardsPage';
import { NotesGeneratorPage } from './pages/dashboard/NotesGeneratorPage';
import { PdfAssistantPage } from './pages/dashboard/PdfAssistantPage';
import { ProfilePage } from './pages/dashboard/ProfilePage';
import { QuizGeneratorPage } from './pages/dashboard/QuizGeneratorPage';
import { SavedResourcesPage } from './pages/dashboard/SavedResourcesPage';
import { SettingsPage } from './pages/dashboard/SettingsPage';
import { StudyPlannerPage } from './pages/dashboard/StudyPlannerPage';

export function AppRoutes() {
  return (
    <AuthProvider>
      <Routes>
        {/* Entry redirect directly to Login */}
        <Route path="/" element={<Navigate to="/login" replace />} />

        {/* Authentication Pages */}
        <Route
          path="/login"
          element={
            <AuthGuestGuard>
              <LoginPage />
            </AuthGuestGuard>
          }
        />
        <Route
          path="/signup"
          element={
            <AuthGuestGuard>
              <SignupPage />
            </AuthGuestGuard>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <AuthGuestGuard>
              <ForgotPasswordPage />
            </AuthGuestGuard>
          }
        />
        {/* Reset Password stays accessible during email recovery sessions */}
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* Protected Student Dashboard & Tool Routes */}
        <Route
          path="/dashboard"
          element={
            <DashboardRouteGuard>
              <DashboardLayout />
            </DashboardRouteGuard>
          }
        >
          <Route index element={<DashboardHomePage />} />
          <Route path="chat" element={<ChatbotPage />} />
          <Route path="pdf" element={<PdfAssistantPage />} />
          <Route path="notes" element={<NotesGeneratorPage />} />
          <Route path="quiz" element={<QuizGeneratorPage />} />
          <Route path="coding" element={<CodingAssistantPage />} />
          <Route path="planner" element={<StudyPlannerPage />} />
          <Route path="flashcards" element={<FlashcardsPage />} />
          <Route path="saved" element={<SavedResourcesPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>

        {/* Fallback redirects to Login */}
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </AuthProvider>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;
