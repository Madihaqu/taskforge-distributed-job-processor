/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Activity,
  AlertOctagon,
  BookOpen,
  Cpu,
  History,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  Moon,
  Plus,
  PlusSquare,
  Sun,
  X,
} from 'lucide-react';
import { auth, logOut, signInWithGoogle } from './lib/firebase.ts';
import { api } from './lib/api.ts';
import type { DashboardMetrics, JobStatus, UserProfile } from './shared/types.ts';
import { AuthGate } from './components/AuthGate.tsx';
import { OverviewPage } from './components/OverviewPage.tsx';
import { JobsPage } from './components/JobsPage.tsx';
import { CreateJobPage } from './components/CreateJobPage.tsx';
import { JobDetailPage } from './components/JobDetailPage.tsx';
import { WorkersPage } from './components/WorkersPage.tsx';
import { HistoryPage } from './components/HistoryPage.tsx';
import { ApiDocsPage } from './components/ApiDocsPage.tsx';

type NavView =
  | 'overview'
  | 'jobs'
  | 'create'
  | 'detail'
  | 'workers'
  | 'dlq'
  | 'history'
  | 'docs';

const NAV_ITEMS: Array<{ id: Exclude<NavView, 'detail'>; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'jobs', label: 'All Jobs', icon: ListTodo },
  { id: 'create', label: 'Create Job', icon: PlusSquare },
  { id: 'workers', label: 'Workers', icon: Cpu },
  { id: 'dlq', label: 'Dead Letter Queue', icon: AlertOctagon },
  { id: 'history', label: 'Execution History', icon: History },
  { id: 'docs', label: 'API Docs', icon: BookOpen },
];

const VIEW_TITLES: Record<NavView, string> = {
  overview: 'Overview',
  jobs: 'All Jobs',
  create: 'Create Job',
  detail: 'Job Details',
  workers: 'Worker Monitoring',
  dlq: 'Dead Letter Queue',
  history: 'Execution History',
  docs: 'API Documentation',
};

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('taskforge-theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return true;
    } catch {
      return true;
    }
  });

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [view, setView] = useState<NavView>('overview');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [jobsInitialStatus, setJobsInitialStatus] = useState<JobStatus | ''>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [runningBatch, setRunningBatch] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('taskforge-theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage access restrictions in sandboxed iframes.
    }
  }, [darkMode]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadMetrics = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      setMetricsLoading(true);
      const data = await api.getMetrics();
      setMetrics(data);
    } catch (error) {
      console.error('Failed to load metrics:', error);
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setMetrics(null);
        setAuthReady(true);
        return;
      }
      try {
        const profile = await api.me();
        setUser(profile);
        setAuthError(null);
      } catch (err: unknown) {
        setAuthError(err instanceof Error ? err.message : 'Unable to verify session.');
        setUser(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadMetrics();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadMetrics();
        setRefreshSignal((s) => s + 1);
      }
    }, 3500);
    return () => clearInterval(timer);
  }, [user, loadMetrics]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setUser(null);
    setMetrics(null);
    setView('overview');
  };

  const navigate = (nextView: NavView) => {
    setView(nextView);
    setMobileMenuOpen(false);
    if (nextView === 'jobs') {
      setJobsInitialStatus('');
    }
  };

  const handleSelectJob = (jobId: string) => {
    setSelectedJobId(jobId);
    setView('detail');
    setMobileMenuOpen(false);
  };

  const handleRunBatch = async (mode: 'concurrency' | 'mixed') => {
    setRunningBatch(true);
    try {
      const res = await api.runBatchDemo(mode);
      setToast(`Enqueued ${res.count} jobs. Concurrent workers are claiming them via SKIP LOCKED.`);
      await loadMetrics();
      setRefreshSignal((s) => s + 1);
    } catch (err: unknown) {
      setToast(err instanceof Error ? err.message : 'Unable to start batch demo.');
    } finally {
      setRunningBatch(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 text-sm">
        <Activity className="w-4 h-4 mr-2 animate-pulse text-blue-600" />
        Loading TaskForge...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        onSignIn={() => void handleSignIn()}
        signingIn={signingIn}
        error={authError}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
      />
    );
  }

  const dlqBadgeCount = metrics?.dlqCount ?? 0;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[248px] shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-14 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap cursor-pointer"
          >
            TaskForge
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id || (view === 'detail' && item.id === 'jobs');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.id === 'dlq' && dlqBadgeCount > 0 && (
                  <span className="font-mono text-xs tabular-nums text-rose-600 dark:text-rose-400 font-semibold">
                    {dlqBadgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {user.displayName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {user.email} · {user.role === 'ADMIN' ? 'Admin' : 'User'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 px-5 md:px-8 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">TaskForge</span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <span className="font-medium text-slate-900 dark:text-white truncate">
                {VIEW_TITLES[view]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => navigate('create')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Job
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 md:p-8 max-w-7xl w-full mx-auto">
          {toast && (
            <div
              role="status"
              className="mb-5 px-4 py-3 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/30 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between gap-4"
            >
              <span>{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss message"
                className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {view === 'overview' && (
            <OverviewPage
              metrics={metrics}
              loading={metricsLoading}
              userRole={user.role}
              runningBatch={runningBatch}
              onRunBatch={(m) => void handleRunBatch(m)}
              onNavigateCreate={() => navigate('create')}
              onNavigateJobs={(status) => {
                setJobsInitialStatus(status ?? '');
                setView('jobs');
              }}
              onNavigateDlq={() => navigate('dlq')}
              onNavigateWorkers={() => navigate('workers')}
              onSelectJob={handleSelectJob}
              onRefresh={() => void loadMetrics()}
            />
          )}

          {view === 'jobs' && (
            <JobsPage
              initialStatus={jobsInitialStatus}
              userRole={user.role}
              onSelectJob={handleSelectJob}
              onNavigateCreate={() => navigate('create')}
              refreshSignal={refreshSignal}
            />
          )}

          {view === 'dlq' && (
            <JobsPage
              dlqMode
              userRole={user.role}
              onSelectJob={handleSelectJob}
              onNavigateCreate={() => navigate('create')}
              refreshSignal={refreshSignal}
            />
          )}

          {view === 'create' && (
            <CreateJobPage
              onCancel={() => navigate('jobs')}
              onJobCreated={(job, deduplicated) => {
                void loadMetrics();
                setRefreshSignal((s) => s + 1);
                if (!deduplicated) {
                  setToast(`Enqueued "${job.name}" (${job.priority} priority).`);
                  setSelectedJobId(job.id);
                  setView('detail');
                }
              }}
            />
          )}

          {view === 'detail' && selectedJobId && (
            <JobDetailPage
              jobId={selectedJobId}
              userRole={user.role}
              onBack={() => navigate('jobs')}
              refreshSignal={refreshSignal}
            />
          )}

          {view === 'workers' && (
            <WorkersPage
              userRole={user.role}
              onSelectJob={handleSelectJob}
              refreshSignal={refreshSignal}
            />
          )}

          {view === 'history' && (
            <HistoryPage
              onSelectJob={handleSelectJob}
              refreshSignal={refreshSignal}
            />
          )}

          {view === 'docs' && <ApiDocsPage />}
        </main>
      </div>
    </div>
  );
}
