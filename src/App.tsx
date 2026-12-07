/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { Toaster } from 'sonner';
import PublicLayout from './layouts/PublicLayout';
import AdminLayout from './layouts/AdminLayout';
import Landing from './pages/public/Landing';
import DeliveryLanding from './pages/public/DeliveryLanding';
import Booking from './pages/public/Booking';
import Storefront from './pages/public/Storefront';
import DigitalMenu from './pages/public/DigitalMenu';
import Terms from './pages/public/Terms';
import CommunicationTerms from './pages/public/CommunicationTerms';
import Privacy from './pages/public/Privacy';
import AffiliatePortal from './pages/public/AffiliatePortal';
import AffiliateSalesPage from './pages/public/AffiliateSalesPage';
import LashAffiliateSalesPage from './pages/public/LashAffiliateSalesPage';
import KiwifySalesPage from './pages/public/KiwifySalesPage';
import MediaKitShowcase from './pages/public/MediaKitShowcase';
import Login from './pages/admin/Login';
import DeliveryLogin from './pages/admin/DeliveryLogin';
import Register from './pages/admin/Register';
import ForgotPassword from './pages/admin/ForgotPassword';
import ResetPassword from './pages/admin/ResetPassword';
import Dashboard from './pages/admin/Dashboard';
import Barbers from './pages/admin/Barbers';
import MyCommissions from './pages/admin/MyCommissions';
import Services from './pages/admin/Services';
import Agenda from './pages/admin/Agenda';
import Notifications from './pages/admin/Notifications';
import Clients from './pages/admin/Clients';
import Campaigns from './pages/admin/Campaigns';
import Settings from './pages/admin/Settings';
import Finances from './pages/admin/Finances';
import Packages from './pages/admin/Packages';
import Profile from './pages/admin/Profile';
import BookingSite from './pages/admin/BookingSite';
import MasterAdmin from './pages/admin/MasterAdmin';
import Subscription from './pages/admin/Subscription';
import Onboarding from './pages/admin/Onboarding';
import StoreDashboard from './pages/admin/StoreDashboard';
import StoreLayoutConfig from './pages/admin/StoreLayoutConfig';
import StoreCategories from './pages/admin/StoreCategories';
import StoreProducts from './pages/admin/StoreProducts';
import MenuDashboard from './pages/admin/MenuDashboard';
import MenuLayoutConfig from './pages/admin/MenuLayoutConfig';
import MenuCategories from './pages/admin/MenuCategories';
import MenuItems from './pages/admin/MenuItems';
import CommunicationHub from './pages/admin/CommunicationHub';
import ErrorBoundary from './components/ErrorBoundary';
import { BusinessConfigProvider } from './context/BusinessConfigContext';
import { getSessionAuth, getHomePathForRole, readStoredUserSegment, readStoredUserShowcaseMode } from './lib/auth';
import { isDeliverySegment } from './lib/segments';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const session = getSessionAuth();
  if (!session.isAuthenticated) {
    return <Navigate to="/admin/login" replace />;
  }
  return <>{children}</>;
}

function RequireMaster({ children }: { children: React.ReactNode }) {
  const session = getSessionAuth();
  if (!session.isAuthenticated) {
    return <Navigate to="/admin/login" replace />;
  }
  if (session.role !== 'master') {
    return <Navigate to={getHomePathForRole(session.role)} replace />;
  }
  return <>{children}</>;
}

function RequireOwnerOrMaster({ children }: { children: React.ReactNode }) {
  const session = getSessionAuth();
  if (!session.isAuthenticated) {
    return <Navigate to="/admin/login" replace />;
  }
  if (session.role === 'barber') {
    return <Navigate to="/admin/agenda" replace />;
  }
  return <>{children}</>;
}

function AdminCatchAllRedirect() {
  const session = getSessionAuth();
  if (!session.isAuthenticated) {
    return <Navigate to="/admin/login" replace />;
  }
  return <Navigate to={getHomePathForRole(session.role)} replace />;
}

function AdminIndexRoute() {
  const session = getSessionAuth();
  if (!session.isAuthenticated) {
    return <Navigate to="/admin/login" replace />;
  }
  if (session.role === 'barber') {
    return <Navigate to="/admin/agenda" replace />;
  }
  if (session.role === 'admin' && isDeliverySegment(readStoredUserSegment()) && !readStoredUserShowcaseMode()) {
    return <Navigate to="/admin/cardapio/dashboard" replace />;
  }
  return <Dashboard />;
}

const RESERVED_ROOT_PREFIXES = new Set(['admin', 'b', 'delivery', 'vendas', 'api', 'media-kit', 'lash', 'termos', 'termos-comunicacao', 'privacidade']);

function LegacyShopSubpathRedirect({ subpath }: { subpath: 'loja' | 'cardapio' }) {
  const { slug } = useParams<{ slug: string }>();
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!cleanSlug || RESERVED_ROOT_PREFIXES.has(cleanSlug)) {
    return <Navigate to="/" replace />;
  }
  return <Navigate to={`/b/${encodeURIComponent(cleanSlug)}/${subpath}`} replace />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider attribute="class" defaultTheme="light">
        <Toaster richColors position="top-right" />
        <BusinessConfigProvider>
          <BrowserRouter>
            <Routes>
            {/* Public Routes */}
            <Route path="/" element={<Landing />} />
            <Route path="/delivery" element={<DeliveryLanding />} />
            <Route path="/delivery/vendas" element={<DeliveryLanding />} />
            <Route path="/termos" element={<Terms />} />
            <Route path="/termos-comunicacao" element={<CommunicationTerms />} />
            <Route path="/privacidade" element={<Privacy />} />
            <Route path="/afiliado" element={<AffiliatePortal />} />
            <Route path="/parceiros" element={<AffiliatePortal />} />
            <Route path="/r/:code" element={<AffiliateSalesPage />} />
            <Route path="/lash" element={<LashAffiliateSalesPage />} />
            <Route path="/lash/:code" element={<LashAffiliateSalesPage />} />
            <Route path="/vendas" element={<KiwifySalesPage defaultChannel="kiwify" />} />
            <Route path="/vendas/delivery" element={<DeliveryLanding />} />
            <Route path="/vendas/:platform" element={<KiwifySalesPage />} />
            <Route path="/kiwify" element={<KiwifySalesPage defaultChannel="kiwify" />} />
            <Route path="/eduzz" element={<KiwifySalesPage defaultChannel="eduzz" />} />
            <Route path="/hotmart" element={<KiwifySalesPage defaultChannel="hotmart" />} />
            <Route path="/media-kit" element={<MediaKitShowcase />} />
            <Route path="/b/:slug" element={<PublicLayout />}>
              <Route index element={<Booking />} />
            </Route>
            <Route path="/b/:slug/loja" element={<Storefront />} />
            <Route path="/b/:slug/cardapio" element={<DigitalMenu />} />

            {/* Auth & Onboarding Routes */}
            <Route path="/cadastro" element={<Register />} />
            <Route path="/admin/cadastro" element={<Register />} />
            <Route path="/delivery/cadastro" element={<Register defaultSegment="delivery" />} />
            <Route path="/delivery/login" element={<DeliveryLogin />} />
            <Route path="/admin/recuperar-senha" element={<ForgotPassword />} />
            <Route path="/admin/redefinir-senha" element={<ResetPassword />} />

            {/* Admin Routes */}
            <Route path="/admin/login" element={<Login />} />
            <Route path="/admin" element={<RequireAuth><AdminLayout /></RequireAuth>}>
              <Route index element={<AdminIndexRoute />} />
              <Route path="onboarding" element={<RequireOwnerOrMaster><Onboarding /></RequireOwnerOrMaster>} />
              <Route path="agenda" element={<Agenda />} />
              <Route path="barbers" element={<RequireOwnerOrMaster><Barbers /></RequireOwnerOrMaster>} />
              <Route path="services" element={<RequireOwnerOrMaster><Services /></RequireOwnerOrMaster>} />
              <Route path="clients" element={<Clients />} />
              <Route path="finances" element={<RequireOwnerOrMaster><Finances /></RequireOwnerOrMaster>} />
              <Route path="packages" element={<Navigate to="/admin/services" replace />} />
              <Route path="profile" element={<RequireOwnerOrMaster><Profile /></RequireOwnerOrMaster>} />
              <Route path="campaigns" element={<RequireOwnerOrMaster><Campaigns /></RequireOwnerOrMaster>} />
              <Route path="comunicacao" element={<CommunicationHub />} />
              <Route path="notifications" element={<Navigate to="/admin/campaigns" replace />} />
              <Route path="booking-site" element={<Navigate to="/admin/profile" replace />} />
              <Route path="master" element={<RequireMaster><MasterAdmin /></RequireMaster>} />
              <Route path="loja" element={<RequireOwnerOrMaster><Navigate to="/admin/loja/dashboard" replace /></RequireOwnerOrMaster>} />
              <Route path="loja/dashboard" element={<RequireOwnerOrMaster><StoreDashboard /></RequireOwnerOrMaster>} />
              <Route path="loja/layout" element={<RequireOwnerOrMaster><StoreLayoutConfig /></RequireOwnerOrMaster>} />
              <Route path="loja/categorias" element={<RequireOwnerOrMaster><StoreCategories /></RequireOwnerOrMaster>} />
              <Route path="loja/estoque" element={<RequireOwnerOrMaster><StoreProducts /></RequireOwnerOrMaster>} />
              <Route path="cardapio" element={<RequireOwnerOrMaster><Navigate to="/admin/cardapio/dashboard" replace /></RequireOwnerOrMaster>} />
              <Route path="cardapio/dashboard" element={<RequireOwnerOrMaster><MenuDashboard /></RequireOwnerOrMaster>} />
              <Route path="cardapio/layout" element={<RequireOwnerOrMaster><MenuLayoutConfig /></RequireOwnerOrMaster>} />
              <Route path="cardapio/categorias" element={<RequireOwnerOrMaster><MenuCategories /></RequireOwnerOrMaster>} />
              <Route path="cardapio/itens" element={<RequireOwnerOrMaster><MenuItems /></RequireOwnerOrMaster>} />
              <Route path="assinatura" element={<RequireOwnerOrMaster><Subscription /></RequireOwnerOrMaster>} />
              <Route path="comissoes" element={<MyCommissions />} />
              <Route path="automacoes" element={<Navigate to="/admin" replace />} />
              <Route path="settings" element={<RequireOwnerOrMaster><Settings /></RequireOwnerOrMaster>} />
              <Route path="*" element={<AdminCatchAllRedirect />} />
            </Route>

            <Route path="/:slug/loja" element={<LegacyShopSubpathRedirect subpath="loja" />} />
            <Route path="/:slug/cardapio" element={<LegacyShopSubpathRedirect subpath="cardapio" />} />
            <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </BusinessConfigProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
