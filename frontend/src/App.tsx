import { Navigate, Route, Routes } from 'react-router-dom';
import PublicPage from './pages/PublicPage.jsx';
import BuildingsPage from './pages/BuildingsPage.jsx';
import BuildingInfoPage from './pages/BuildingInfoPage.jsx';
import AdminLogin from './pages/AdminLogin.jsx';
import AdminHome from './pages/AdminHome.jsx';
import AdminRecorder from './pages/AdminRecorder.jsx';
import AdminRouteReview from './pages/AdminRouteReview.jsx';
import AdminResetPassword from './pages/AdminResetPassword.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<PublicPage />} />
      <Route path="/buildings" element={<BuildingsPage />} />
      <Route path="/buildings/:id" element={<BuildingInfoPage />} />
      <Route path="/admin/login" element={<AdminLogin />} />
      <Route path="/admin/reset-password" element={<AdminResetPassword />} />
      <Route path="/admin" element={<AdminHome />} />
      <Route path="/admin/record" element={<AdminRecorder />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
