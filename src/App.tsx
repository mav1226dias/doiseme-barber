/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { Toaster } from 'sonner';
import ErrorBoundary from './components/ErrorBoundary';
import { BusinessConfigProvider } from './context/BusinessConfigContext';
import { getSessionAuth, getHomePathForRole, readStoredUserSegment, readStoredUserShowcaseMode } from './lib/auth';
import { isDeliverySegment } from './lib/segments';

const CHUNK_RETRY_KEY = 'doiseme_chunk_retry';
const CHUNK_RETRY_WINDOW_MS = 15_000;

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      const mod = await importer();
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.removeItem(CHUNK_RETRY_KEY);
        } catch {
          // ignore storage errors
        }
      }
      return mod;
    } catch (error) {
      if (typeof window !== 'undefined') {
        try {
          const raw = sessionStorage.getItem(CHUNK_RETRY_KEY);
          const lastTs = raw ? Number(raw) : 0;
          if (!lastTs || Date.now() - lastTs > CHUNK_RETRY_WINDOW_MS) {
            sessionStorage.setItem(CHUNK_RETRY_KEY, String(Date.now()));
            window.location.reload();
            return new Promise<{ default: T }>(() => {});
          }
        } catch {
          // ignore storage errors
        }
      }
      throw error;
    }
  });
}

const PublicLayout = lazyWithRetry(() => import('./layouts/PublicLayout'));
const AdminLayout = lazyWithRetry(() => import('./layouts/AdminLayout'));
const Landing = lazyWithRetry(() => import('./pages/public/Landing'));
const DeliveryLanding = lazyWithRetry(() => import('./pages/public/DeliveryLanding'));
const Booking = lazyWithRetry(() => import('./pages/public/Booking'));
const Storefront = lazyWithRetry(() => import('./pages/public/Storefront'));
const DigitalMenu = lazyWithRetry(() => import('./pages/public/DigitalMenu'));
const Terms = lazyWithRetry(() => import('./pages/public/Terms'));
const CommunicationTerms = lazyWithRetry(() => import('./pages/public/CommunicationTerms'));
const Privacy = lazyWithRetry(() => import('./pages/public/Privacy'));
const AffiliatePortal = lazyWithRetry(() => import('./pages/public/AffiliatePortal'));
const AffiliateSalesPage = lazyWithRetry(() => import('./pages/public/AffiliateSalesPage'));
const LashAffiliateSalesPage = lazyWithRetry(() => import('./pages/public/LashAffiliateSalesPage'));
const KiwifySalesPage = lazyWithRetry(() => import('./pages/public/KiwifySalesPage'));
const MediaKitShowcase = lazyWithRetry(() => import('./pages/public/MediaKitShowcase'));
const Login = lazyWithRetry(() => import('./pages/admin/Login'));
const DeliveryLogin = lazyWithRetry(() => import('./pages/admin/DeliveryLogin'));
const Register = lazyWithRetry(() => import('./pages/admin/Register'));
const ForgotPassword = lazyWithRetry(() => import('./pages/admin/ForgotPassword'));
const ResetPassword = lazyWithRetry(() => import('./pages/admin/ResetPassword'));
const Dashboard = lazyWithRetry(() => import('./pages/admin/Dashboard'));
const Barbers = lazyWithRetry(() => import('./pages/admin/Barbers'));
const MyCommissions = lazyWithRetry(() => import('./pages/admin/MyCommissions'));
const Services = lazyWithRetry(() => import('./pages/admin/Services'));
const Agenda = lazyWithRetry(() => import('./pages/admin/Agenda'));
const Clients = lazyWithRetry(() => import('./pages/admin/Clients'));
const Campaigns = lazyWithRetry(() => import('./pages/admin/Campaigns'));
const Settings = lazyWithRetry(() => import('./pages/admin/Settings'));
const Finances = lazyWithRetry(() => import('./pages/admin/Finances'));
const Profile = lazyWithRetry(() => import('./pages/admin/Profile'));
const MasterAdmin = lazyWithRetry(() => import('./pages/admin/MasterAdmin'));
const Subscription = lazyWithRetry(() => import('./pages/admin/Subscription'));
const Onboarding = lazyWithRetry(() => import('./pages/admin/Onboarding'));
const StoreDashboard = lazyWithRetry(() => import('./pages/admin/StoreDashboard'));
const StoreLayoutConfig = lazyWithRetry(() => import('./pages/admin/StoreLayoutConfig'));
const StoreCategories = lazyWithRetry(() => import('./pages/admin/StoreCategories'));
const StoreProducts = lazyWithRetry(() => import('./pages/admin/StoreProducts'));
const MenuDashboard = lazyWithRetry(() => import('./pages/admin/MenuDashboard'));
const MenuLayoutConfig = lazyWithRetry(() => import('./pages/admin/MenuLayoutConfig'));
const MenuCategories = lazyWithRetry(() => import('./pages/admin/MenuCategories'));
const MenuItems = lazyWithRetry(() => import('./pages/admin/MenuItems'));
const CommunicationHub = lazyWithRetry(() => import('./pages/admin/CommunicationHub'));

function RouteLoadingFallback() {
  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white flex flex-col items-center justify-center gap-3 p-6">
      <div className="w-8 h-8 rounded-full border-2 border-[#D4AF37]/25 border-t-[#D4AF37] animate-spin" />
      <p className="text-xs font-medium tracking-wide text-zinc-400">Carregando...</p>
    </div>
  );
}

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
            <Suspense fallback={<RouteLoadingFallback />}>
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
            </Suspense>
          </BrowserRouter>
        </BusinessConfigProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
