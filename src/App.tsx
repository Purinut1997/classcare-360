import { lazy, Suspense, useMemo } from 'react';
import { AlertTriangle, LogIn, RefreshCw } from 'lucide-react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';

import { getInitialRouteForSession, getPostAuthRouteForSession, getRouteGuardPreview, withDemoContext } from './lib/auth';
import { appEnv } from './lib/env';
import { canUseModule, getEntitlementSummary } from './lib/entitlements';
import { canManageWorkspace, hasWorkspaceCapability, roleLabels, type WorkspaceCapabilityKey } from './lib/roles';
import { getSessionLoadErrorMessage, useAppSession } from './lib/session';
import { isSupabaseReady } from './lib/supabaseClient';
import { NexusAuroraLoader } from './components/system/NexusAuroraLoader';
import { SiteCreditFooter } from './components/brand/SiteCreditFooter';
import { AppShell } from './layouts/AppShell';
import { appNavItems, appViewCopy, superadminNavItem } from './routes/appRoutes';
import { RequireRouteAccess } from './routes/RouteGuards';
import './styles/globals.css';
import './styles/nexus.css';
import type { AppSessionContext, WorkspaceRole } from './types/core';

const CompleteProfilePage = lazy(() =>
  import('./pages/auth/CompleteProfilePage').then((module) => ({
    default: module.CompleteProfilePage,
  })),
);
const LoginPage = lazy(() =>
  import('./pages/auth/LoginPage').then((module) => ({
    default: module.LoginPage,
  })),
);
const ResetPasswordPage = lazy(() =>
  import('./pages/auth/ResetPasswordPage').then((module) => ({
    default: module.ResetPasswordPage,
  })),
);
const LandingPage = lazy(() =>
  import('./pages/marketing/LandingPage').then((module) => ({
    default: module.LandingPage,
  })),
);
const PricingPage = lazy(() =>
  import('./pages/auth/PricingPage').then((module) => ({
    default: module.PricingPage,
  })),
);
const PublicReportLookupPage = lazy(() =>
  import('./pages/public/PublicReportLookupPage').then((module) => ({
    default: module.PublicReportLookupPage,
  })),
);
const PublicSupportPage = lazy(() =>
  import('./pages/public/PublicSupportPage').then((module) => ({
    default: module.PublicSupportPage,
  })),
);
const LegalDocumentPage = lazy(() =>
  import('./pages/public/LegalDocumentPage').then((module) => ({
    default: module.LegalDocumentPage,
  })),
);
const StudentExamPortalPage = lazy(() =>
  import('./pages/public/StudentExamPortalPage').then((module) => ({
    default: module.StudentExamPortalPage,
  })),
);
const AuditCenterPage = lazy(() =>
  import('./pages/app/AuditCenterPage').then((module) => ({
    default: module.AuditCenterPage,
  })),
);
const AttendancePage = lazy(() =>
  import('./pages/app/AttendancePage').then((module) => ({
    default: module.AttendancePage,
  })),
);
const StudentHealthPage = lazy(() =>
  import('./pages/app/StudentHealthPage').then((module) => ({
    default: module.StudentHealthPage,
  })),
);
const DashboardPage = lazy(() =>
  import('./pages/app/DashboardPage').then((module) => ({
    default: module.DashboardPage,
  })),
);
const SystemOverviewPage = lazy(() =>
  import('./pages/app/SystemOverviewPage').then((module) => ({
    default: module.SystemOverviewPage,
  })),
);
const DataSafetyCenterPage = lazy(() =>
  import('./pages/app/DataSafetyCenterPage').then((module) => ({
    default: module.DataSafetyCenterPage,
  })),
);
const ImportExportPage = lazy(() =>
  import('./pages/app/ImportExportPage').then((module) => ({
    default: module.ImportExportPage,
  })),
);
const HelpCenterPage = lazy(() =>
  import('./pages/app/HelpCenterPage').then((module) => ({
    default: module.HelpCenterPage,
  })),
);
const NotificationsPage = lazy(() =>
  import('./pages/app/NotificationsPage').then((module) => ({
    default: module.NotificationsPage,
  })),
);
const PackagePage = lazy(() =>
  import('./pages/app/PackagePage').then((module) => ({
    default: module.PackagePage,
  })),
);
const ReportsPage = lazy(() =>
  import('./pages/app/ReportsPage').then((module) => ({
    default: module.ReportsPage,
  })),
);
const DailySchoolBriefPage = lazy(() =>
  import('./pages/app/DailySchoolBriefPage').then((module) => ({
    default: module.DailySchoolBriefPage,
  })),
);
const SchoolCalendarPage = lazy(() =>
  import('./pages/app/SchoolCalendarPage').then((module) => ({
    default: module.SchoolCalendarPage,
  })),
);
const SchedulePage = lazy(() =>
  import('./pages/app/SchedulePage').then((module) => ({
    default: module.SchedulePage,
  })),
);
const ScoresPage = lazy(() =>
  import('./pages/app/ScoresPage').then((module) => ({
    default: module.ScoresPage,
  })),
);
const AcademicHubPage = lazy(() =>
  import('./pages/app/AcademicHubPage').then((module) => ({
    default: module.AcademicHubPage,
  })),
);
const SavingsPage = lazy(() =>
  import('./pages/app/SavingsPage').then((module) => ({
    default: module.SavingsPage,
  })),
);
const BehaviorPage = lazy(() =>
  import('./pages/app/BehaviorPage').then((module) => ({
    default: module.BehaviorPage,
  })),
);
const ClassroomOperationsPage = lazy(() =>
  import('./pages/app/ClassroomOperationsPage').then((module) => ({
    default: module.ClassroomOperationsPage,
  })),
);
const DesirableCharacteristicsPage = lazy(() =>
  import('./pages/app/DesirableCharacteristicsPage').then((module) => ({
    default: module.DesirableCharacteristicsPage,
  })),
);
const RandomizerPage = lazy(() =>
  import('./pages/app/RandomizerPage').then((module) => ({
    default: module.RandomizerPage,
  })),
);
const StudentsPage = lazy(() =>
  import('./pages/app/StudentsPage').then((module) => ({
    default: module.StudentsPage,
  })),
);
const SystemSetupPage = lazy(() =>
  import('./pages/app/SystemSetupPage').then((module) => ({
    default: module.SystemSetupPage,
  })),
);
const OmrAssessmentPage = lazy(() =>
  import('./pages/app/OmrAssessmentPage').then((module) => ({
    default: module.OmrAssessmentPage,
  })),
);
const WorkspaceSettingsPage = lazy(() =>
  import('./pages/app/WorkspaceSettingsPage').then((module) => ({
    default: module.WorkspaceSettingsPage,
  })),
);
const WorkspaceSetupPage = lazy(() =>
  import('./pages/app/WorkspaceSetupPage').then((module) => ({
    default: module.WorkspaceSetupPage,
  })),
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((module) => ({
    default: module.NotFoundPage,
  })),
);
const PortalHome = lazy(() =>
  import('./pages/portal/PortalHome').then((module) => ({
    default: module.PortalHome,
  })),
);
const PortalInvitationsPage = lazy(() =>
  import('./pages/portal/PortalInvitationsPage').then((module) => ({
    default: module.PortalInvitationsPage,
  })),
);
const SuperadminDashboard = lazy(() =>
  import('./pages/superadmin/SuperadminDashboard').then((module) => ({
    default: module.SuperadminDashboard,
  })),
);

const workspaceSelectionRoles: WorkspaceRole[] = ['superadmin', 'teacher_owner', 'teacher_member', 'viewer'];
const classroomUserRoles: WorkspaceRole[] = ['superadmin', 'teacher_owner', 'teacher_member'];
const reportViewerRoles: WorkspaceRole[] = ['superadmin', 'teacher_owner', 'teacher_member', 'viewer'];

const navCapability: Partial<Record<string, WorkspaceCapabilityKey>> = {
  students: 'students.write',
  'teacher-work': 'attendance.write',
  'student-health': 'student_care.write',
  scores: 'scores.write',
  savings: 'savings.write',
  behavior: 'behavior.write',
  'desirable-characteristics': 'behavior.write',
  'import-export': 'data.bulk',
  'data-safety': 'recovery.restore',
  'academic-year': 'workspace.manage',
};

function hasNavCapability(session: AppSessionContext, key: string) {
  const capability = navCapability[key];
  return !capability || hasWorkspaceCapability(session, capability);
}

function getAppShellNavItems(session: AppSessionContext | null, currentSearch = '') {
  if (!session) return appNavItems.filter((item) => item.key === 'overview');

  const navKeysByRole: Record<WorkspaceRole, string[]> = {
    parent: [],
    student: [],
    viewer: ['overview', 'system-overview', 'reports', 'daily-brief', 'workspace-settings', 'help-center'],
    teacher_member: ['overview', 'system-overview', 'students', 'teacher-work', 'student-health', 'schedule', 'scores', 'omr-scanner', 'academic-hub', 'savings', 'behavior', 'desirable-characteristics', 'classroom-operations', 'parent-access', 'automation', 'randomizer', 'math-games', 'reports', 'daily-brief', 'school-calendar', 'data-safety', 'help-center', 'notifications', 'workspace-settings', 'period-locks', 'workspace-switch'],
    teacher_owner: ['overview', 'system-overview', 'students', 'teacher-work', 'student-health', 'schedule', 'scores', 'omr-scanner', 'academic-hub', 'savings', 'behavior', 'desirable-characteristics', 'classroom-operations', 'parent-access', 'automation', 'randomizer', 'math-games', 'reports', 'daily-brief', 'school-calendar', 'import-export', 'data-safety', 'help-center', 'notifications', 'workspace-settings', 'period-locks', 'academic-year', 'workspace-switch'],
    superadmin: ['overview', 'system-overview', 'students', 'teacher-work', 'student-health', 'schedule', 'scores', 'omr-scanner', 'academic-hub', 'savings', 'behavior', 'desirable-characteristics', 'classroom-operations', 'parent-access', 'automation', 'randomizer', 'math-games', 'reports', 'daily-brief', 'school-calendar', 'import-export', 'data-safety', 'help-center', 'notifications', 'workspace-settings', 'period-locks', 'academic-year', 'workspace-switch', 'setup', 'audit'],
  };

  const allowedKeys = new Set(navKeysByRole[session.profile.role]);
  if (session.profile.role !== 'superadmin' && (session.workspaceCount ?? 0) <= 1) {
    allowedKeys.delete('workspace-switch');
  }
  const visibleItems = appNavItems
    .filter((item) => allowedKeys.has(item.key))
    .filter((item) => hasNavCapability(session, item.key))
    .map((item) => ({ ...item, path: withDemoContext(item.path, currentSearch) }));

  return session.profile.role === 'superadmin'
    ? [...visibleItems, { ...superadminNavItem, path: withDemoContext(superadminNavItem.path, currentSearch) }]
    : visibleItems;
}

function getAllowedRolesForNavItem(key: string) {
  if (key === 'system-overview') return reportViewerRoles;
  if (key === 'reports') return reportViewerRoles;
  if (key === 'daily-brief') return reportViewerRoles;
  if (key === 'help-center') return reportViewerRoles;
  if (key === 'audit') return ['superadmin'] as WorkspaceRole[];
  if (key === 'setup' || key === 'superadmin-dashboard') return ['superadmin'] as WorkspaceRole[];
  if (key === 'workspace-switch') return workspaceSelectionRoles;
  if (key === 'period-locks') return classroomUserRoles;
  if (key === 'workspace-settings' || key === 'package') return reportViewerRoles;
  if (key === 'academic-year' || key === 'import-export') {
    return ['superadmin', 'teacher_owner'] as WorkspaceRole[];
  }
  if (key === 'data-safety') return classroomUserRoles;
  if (key === 'school-calendar') return classroomUserRoles;
  if (key === 'desirable-characteristics') return classroomUserRoles;
  if (key === 'academic-hub') return classroomUserRoles;
  if (key === 'omr-scanner') return classroomUserRoles;

  return classroomUserRoles;
}

function SessionStateScreen({ detail, title }: { detail: string; title: string }) {
  return <NexusAuroraLoader message={detail} title={title} variant="page" />;
}

function SessionRecoveryScreen({ detail, onRetry, loginPath }: { detail: string; onRetry: () => void; loginPath: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f8fb] px-4 py-10">
      <section aria-live="assertive" className="w-full max-w-xl rounded-3xl border border-amber-200 bg-white p-7 shadow-xl shadow-slate-900/5 sm:p-9" role="alert">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-amber-50 text-amber-700 ring-1 ring-amber-200">
          <AlertTriangle aria-hidden="true" size={26} />
        </div>
        <p className="mt-5 text-xs font-black uppercase tracking-[0.12em] text-sky-800">ClassCare 360 · ตรวจสอบบัญชี</p>
        <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-950">เปิดข้อมูลบัญชีไม่สำเร็จ</h1>
        <p className="mt-3 text-sm font-semibold leading-6 text-slate-600">{detail}</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 text-sm font-black text-white transition hover:bg-slate-800" onClick={onRetry} type="button">
            <RefreshCw aria-hidden="true" size={16} /> ลองอีกครั้ง
          </button>
          <Link className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 transition hover:bg-slate-50" to={loginPath}>
            <LogIn aria-hidden="true" size={16} /> ไปหน้าเข้าสู่ระบบ
          </Link>
        </div>
        <p className="mt-5 border-t border-slate-100 pt-4 text-xs font-semibold leading-5 text-slate-500">ระบบยังไม่เปิดข้อมูลโรงเรียนจนกว่าจะตรวจสอบสิทธิ์บัญชีได้ เพื่อป้องกันข้อมูลข้ามบัญชี</p>
      </section>
    </main>
  );
}

function AppDashboardRoute({ session }: { session: AppSessionContext | null }) {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const requestedView = searchParams.get('view') || 'overview';
  const shellNavItems = getAppShellNavItems(session, location.search);
  const routeNavItems = [...appNavItems, superadminNavItem];
  const activeNavItem = routeNavItems.find((item) => item.key === requestedView) ?? appNavItems[0];
  const activeCopy = appViewCopy[activeNavItem.key] ?? appViewCopy.overview;
  const allowedRoles = getAllowedRolesForNavItem(activeNavItem.key);

  const guardPreview = useMemo(() => (session ? getRouteGuardPreview(session, activeNavItem.moduleKey) : []), [activeNavItem.moduleKey, session]);

  if (!session) {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        {null}
      </RequireRouteAccess>
    );
  }

  const entitlementSummary = getEntitlementSummary(session.subscription);
  const initialRoute = getInitialRouteForSession(session);
  const canManageCurrentWorkspace = canManageWorkspace(session.profile.role);
  const activeModuleEnabled = canUseModule(session.subscription, activeNavItem.moduleKey);

  if (!hasNavCapability(session, activeNavItem.key)) {
    return (
      <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
        <main className="app-page">
          <section className="mx-auto max-w-2xl rounded-3xl border border-amber-200 bg-amber-50 p-6 text-center shadow-sm">
            <h1 className="text-xl font-black text-slate-950">ยังไม่ได้รับสิทธิ์เข้าเมนูนี้</h1>
            <p className="mt-2 text-sm font-semibold leading-6 text-slate-700">ให้เจ้าของโรงเรียนตรวจสิทธิ์ของคุณในศูนย์จัดการโรงเรียน แล้วลองเข้าใหม่</p>
          </section>
        </main>
      </AppShell>
    );
  }

  const topbarBadges = ['Phase 2 Foundation', appEnv.timezone, roleLabels[session.profile.role], canManageCurrentWorkspace ? 'จัดการ workspace ได้' : 'ดูตามสิทธิ์'];

  if (activeNavItem.key === 'system-overview') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <SystemOverviewPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'students') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <StudentsPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'teacher-work') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <AttendancePage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'student-health') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <StudentHealthPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'automation') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView="notifications" navItems={shellNavItems} session={session}>
          <NotificationsPage initialTab="early-warning" session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'schedule') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <SchedulePage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'reports') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <ReportsPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'daily-brief') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <DailySchoolBriefPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'school-calendar') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <SchoolCalendarPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'scores') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <ScoresPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'omr-scanner') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <OmrAssessmentPage key={`${session?.workspace?.id || 'demo'}:${session?.profile?.id || 'guest'}`} session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'academic-hub') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <AcademicHubPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'savings') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <SavingsPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'behavior') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <BehaviorPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'desirable-characteristics') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <DesirableCharacteristicsPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (['classroom-operations', 'parent-access', 'period-locks', 'academic-year'].includes(activeNavItem.key)) {
    const operationsMode = activeNavItem.key === 'parent-access' ? 'parent' : activeNavItem.key === 'period-locks' ? 'locks' : activeNavItem.key === 'academic-year' ? 'year' : 'duty';
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <ClassroomOperationsPage mode={operationsMode} session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'randomizer') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <RandomizerPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'import-export') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <ImportExportPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'data-safety') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <DataSafetyCenterPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'notifications') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <NotificationsPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'help-center') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <HelpCenterPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'setup') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <SystemSetupPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'workspace-settings') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <WorkspaceSettingsPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'audit') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <AuditCenterPage session={session} />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  if (activeNavItem.key === 'superadmin-dashboard') {
    return (
      <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} requireWorkspace={false} session={session}>
        <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
          <SuperadminDashboard embedded />
        </AppShell>
      </RequireRouteAccess>
    );
  }

  return (
    <RequireRouteAccess allowedRoles={allowedRoles} featureName={activeNavItem.label} moduleKey={activeNavItem.moduleKey} session={session}>
      <AppShell activeView={activeNavItem.key} navItems={shellNavItems} session={session}>
        <DashboardPage activeLabel={activeNavItem.label} activeModules={entitlementSummary.activeModules} badges={topbarBadges} copy={activeCopy} entitlementLabel={entitlementSummary.label} guardPreview={guardPreview} initialRoute={initialRoute} isModuleEnabled={activeModuleEnabled} session={session} supabaseStatus={isSupabaseReady ? 'เชื่อม Supabase แล้ว' : 'รอ .env.local'} />
      </AppShell>
    </RequireRouteAccess>
  );
}

function PackageRoute({ session }: { session: AppSessionContext | null }) {
  return (
    <RequireRouteAccess allowedRoles={getAllowedRolesForNavItem('package')} featureName="จัดการแพ็กเกจ" moduleKey="payment" session={session}>
      <AppShell activeView="package" navItems={getAppShellNavItems(session)} session={session || undefined}>
        {session ? <PackagePage session={session} /> : null}
      </AppShell>
    </RequireRouteAccess>
  );
}

function WorkspaceSetupRoute({ session }: { session: AppSessionContext | null }) {
  if (!session) {
    return (
      <RequireRouteAccess allowedRoles={workspaceSelectionRoles} featureName="เลือกหรือสร้าง workspace" requireWorkspace={false} session={session}>
        {null}
      </RequireRouteAccess>
    );
  }

  return (
    <RequireRouteAccess allowedRoles={workspaceSelectionRoles} featureName="เลือกหรือสร้าง workspace" requireWorkspace={false} session={session}>
      <WorkspaceSetupPage session={session} />
    </RequireRouteAccess>
  );
}

function SuperadminRoute({ session }: { session: AppSessionContext | null }) {
  const { search } = useLocation();

  if (session?.profile.role === 'superadmin') {
    return <Navigate replace to={withDemoContext('/app/dashboard?view=superadmin-dashboard', search)} />;
  }

  return (
    <RequireRouteAccess allowedRoles={['superadmin']} featureName="Superadmin Dashboard" requireWorkspace={false} session={session}>
      {null}
    </RequireRouteAccess>
  );
}

function PortalRoute({ moduleKey, role, session }: { moduleKey: 'parent_portal' | 'student_portal'; role: 'parent' | 'student'; session: AppSessionContext | null }) {
  return (
    <RequireRouteAccess allowedRoles={[role]} featureName={role === 'parent' ? 'Parent Portal' : 'Student Portal'} moduleKey={moduleKey} session={session}>
      {session ? <PortalHome portalRole={role} session={session} /> : null}
    </RequireRouteAccess>
  );
}

function PortalInvitationsRoute({ session }: { session: AppSessionContext | null }) {
  return (
    <RequireRouteAccess featureName="รับคำเชิญ Portal" requireWorkspace={false} session={session}>
      {session ? <PortalInvitationsPage session={session} /> : null}
    </RequireRouteAccess>
  );
}

function AppRoutes() {
  const location = useLocation();
  const { error, retry, session, state } = useAppSession(location.search);
  const isPublicRoute =
    ['/', '/login', '/pricing', '/public/report', '/support', '/report-lookup', '/privacy', '/terms'].includes(location.pathname) ||
    location.pathname === '/exam' ||
    location.pathname.startsWith('/exam/');
  const loginPath = `/login?redirect=${encodeURIComponent(`${location.pathname}${location.search}`)}`;

  if (state === 'loading' && !isPublicRoute) {
    return <SessionStateScreen detail="กำลังตรวจสอบสิทธิ์ความปลอดภัยและเตรียมข้อมูลผู้ใช้" title="กำลังเข้าสู่ระบบ" />;
  }

  if (state === 'error' && !isPublicRoute) {
    return <SessionRecoveryScreen detail={getSessionLoadErrorMessage(error)} loginPath={loginPath} onRetry={retry} />;
  }

  if (session?.profile.needsProfile && !['/auth/complete-profile', '/auth/reset-password'].includes(location.pathname)) {
    return <Navigate replace to="/auth/complete-profile" />;
  }

  // An OAuth callback from an older link can still land here. Once a profile
  // exists, never show the first-time setup page again: route by real workspace
  // membership instead (dashboard when the user already has a workspace).
  if (session && !session.profile.needsProfile && location.pathname === '/auth/complete-profile') {
    return <Navigate replace to={getInitialRouteForSession(session)} />;
  }

  if (session && location.pathname === '/login') {
    const redirectTo = new URLSearchParams(location.search).get('redirect');
    return <Navigate replace to={withDemoContext(getPostAuthRouteForSession(session, redirectTo), location.search)} />;
  }

  const showStandaloneFooter =
    location.pathname !== '/' && location.pathname !== '/app/dashboard';
  const isDarkFooterRoute = location.pathname === '/login';

  return (
    <>
      <Routes>
        <Route element={<LandingPage session={session} />} path="/" />
        <Route element={<LoginPage session={session} sessionWarning={state === 'error' ? getSessionLoadErrorMessage(error) : null} />} path="/login" />
        <Route element={session ? <CompleteProfilePage /> : <Navigate replace to="/login" />} path="/auth/complete-profile" />
        <Route element={session ? <ResetPasswordPage /> : <Navigate replace to="/login?mode=forgot" />} path="/auth/reset-password" />
        <Route element={<PricingPage />} path="/pricing" />
        <Route element={<PublicReportLookupPage />} path="/public/report" />
        <Route element={<PublicSupportPage />} path="/support" />
        <Route element={<LegalDocumentPage docType="privacy" />} path="/privacy" />
        <Route element={<LegalDocumentPage docType="terms" />} path="/terms" />
        <Route element={<StudentExamPortalPage />} path="/exam" />
        <Route element={<StudentExamPortalPage />} path="/exam/:pin" />
        <Route element={<Navigate replace to="/public/report" />} path="/report-lookup" />
        <Route element={<AppDashboardRoute session={session} />} path="/app/dashboard" />
        <Route element={<WorkspaceSetupRoute session={session} />} path="/app/select-workspace" />
        <Route element={<PackageRoute session={session} />} path="/app/package" />
        <Route element={<SuperadminRoute session={session} />} path="/superadmin/dashboard" />
        <Route element={<PortalInvitationsRoute session={session} />} path="/portal/invitations" />
        <Route element={<PortalRoute moduleKey="parent_portal" role="parent" session={session} />} path="/portal/parent" />
        <Route element={<PortalRoute moduleKey="student_portal" role="student" session={session} />} path="/portal/student" />
        <Route element={<NotFoundPage />} path="*" />
      </Routes>
      {showStandaloneFooter ? (
        <SiteCreditFooter variant={isDarkFooterRoute ? 'dark' : 'light'} />
      ) : null}
    </>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<SessionStateScreen detail="กำลังเปิดหน้าและจัดเตรียมโมดูลสำหรับการใช้งาน" title="กำลังจัดเตรียมห้องเรียน" />}>
        <AppRoutes />
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
