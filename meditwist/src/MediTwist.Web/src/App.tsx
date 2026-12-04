import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Shell, SandboxBanner, Footer } from './components/Shell';
import { ErrorState, Loading } from './components/ui';
import { canOpen, isPatientOnly, type NavKey } from './lib/roles';
import { AccessPage } from './pages/Access';
import { ApprovalDetailPage, ApprovalsPage, UpdatesPage } from './pages/Approvals';
import { BuilderListPage, BuilderPage } from './pages/Builder';
import { ConfigPage } from './pages/Config';
import { DemoPage } from './pages/Demo';
import { HomePage } from './pages/Home';
import { AuditPage, InsightsPage } from './pages/Insights';
import { NotAllowedPage, NotFoundPage, OfflinePage } from './pages/Offline';
import { PathwayPage, PathwaysPage } from './pages/Pathways';
import { MyInformation, PatientPathway } from './pages/Patient';
import { PlatformPage } from './pages/Platform';
import { CardPage, SearchPage } from './pages/Search';
import { SetupPage } from './pages/Setup';
import { ToolsPage } from './pages/Tools';
import { useSession } from './state/session';

/** Hides screens that belong to another role. The server enforces the same rules again. */
function Guard({ need, children }: { need: NavKey; children: ReactNode }) {
  const { roles } = useSession();
  return canOpen(roles, need) ? <>{children}</> : <NotAllowedPage />;
}

/** Moves focus to the main region after navigation so screen readers announce the new page. */
function FocusOnNavigate() {
  const { pathname } = useLocation();
  useEffect(() => {
    const main = document.getElementById('main');
    if (main && document.activeElement !== main && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Bare({ children }: { children: ReactNode }) {
  return (
    <div className="app app-bare">
      <SandboxBanner />
      <main id="main" tabIndex={-1} className="bare-main">{children}</main>
      <Footer />
    </div>
  );
}

export function App() {
  const { status, error, isPlatform, roles, reload } = useSession();
  const location = useLocation();

  if (status === 'loading') return <Bare><Loading /></Bare>;
  if (status === 'error' && error) return <Bare><ErrorState error={error} onRetry={() => void reload()} /></Bare>;

  if (status === 'offline') {
    return (
      <Shell>
        <Routes>
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="*" element={<OfflinePage />} />
        </Routes>
      </Shell>
    );
  }

  if (status === 'anonymous') {
    if (location.pathname === '/offline') return <Bare><OfflinePage /></Bare>;
    return <AccessPage />;
  }

  if (isPlatform) {
    return (
      <Shell>
        <FocusOnNavigate />
        <Routes>
          <Route path="/platform" element={<PlatformPage />} />
          <Route path="*" element={<Navigate to="/platform" replace />} />
        </Routes>
      </Shell>
    );
  }

  const patient = isPatientOnly(roles);
  return (
    <Shell>
      <FocusOnNavigate />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/search" element={<Guard need="search"><SearchPage /></Guard>} />
        <Route path="/cards/:id" element={<CardPage />} />
        <Route path="/pathways" element={<Guard need="pathways"><PathwaysPage /></Guard>} />
        <Route path="/pathways/:id" element={patient ? <PatientRedirect /> : <PathwayPage />} />
        <Route path="/builder" element={<Guard need="builder"><BuilderListPage /></Guard>} />
        <Route path="/builder/:id" element={<Guard need="builder"><BuilderPage /></Guard>} />
        <Route path="/approvals" element={<Guard need="approvals"><ApprovalsPage /></Guard>} />
        <Route path="/approvals/:id" element={<Guard need="approvals"><ApprovalDetailPage /></Guard>} />
        <Route path="/updates" element={<Guard need="updates"><UpdatesPage /></Guard>} />
        <Route path="/tools" element={<ToolsPage />} />
        <Route path="/setup" element={<Guard need="setup"><SetupPage /></Guard>} />
        <Route path="/config" element={<Guard need="config"><ConfigPage /></Guard>} />
        <Route path="/insights" element={<Guard need="insights"><InsightsPage /></Guard>} />
        <Route path="/audit" element={<Guard need="audit"><AuditPage /></Guard>} />
        <Route path="/platform" element={<NotAllowedPage />} />
        <Route path="/demo" element={<DemoPage />} />
        <Route path="/patient" element={<MyInformation />} />
        <Route path="/patient/:id" element={<PatientPathway />} />
        <Route path="/offline" element={<OfflinePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Shell>
  );
}

function PatientRedirect() {
  const { pathname, search } = useLocation();
  return <Navigate to={pathname.replace('/pathways/', '/patient/') + search} replace />;
}
