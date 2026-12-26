import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Timer,
} from 'lucide-react';
import type { JobPriority, JobStatus, LogLevel, WorkerState } from '../shared/types.ts';

export function JobStatusLabel({ status }: { status: JobStatus }) {
  switch (status) {
    case 'SUCCEEDED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Succeeded
        </span>
      );
    case 'RUNNING':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap">
          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
          Running
        </span>
      );
    case 'PENDING':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Pending
        </span>
      );
    case 'SCHEDULED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
          <Timer className="w-3.5 h-3.5 shrink-0" />
          Scheduled
        </span>
      );
    case 'RETRYING':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
          <RefreshCw className="w-3.5 h-3.5 shrink-0" />
          Retrying
        </span>
      );
    case 'FAILED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Failed
        </span>
      );
    case 'CANCELLED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
          <Ban className="w-3.5 h-3.5 shrink-0" />
          Cancelled
        </span>
      );
  }
}

export function PriorityLabel({ priority }: { priority: JobPriority }) {
  const color =
    priority === 'HIGH'
      ? 'text-rose-700 dark:text-rose-400 font-semibold'
      : priority === 'NORMAL'
        ? 'text-slate-700 dark:text-slate-300 font-medium'
        : 'text-slate-500 dark:text-slate-400 font-normal';
  const text = priority === 'HIGH' ? 'High' : priority === 'NORMAL' ? 'Normal' : 'Low';
  return <span className={`text-xs whitespace-nowrap ${color}`}>{text}</span>;
}

export function WorkerStateLabel({ state }: { state: WorkerState }) {
  switch (state) {
    case 'BUSY':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap">
          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
          Busy
        </span>
      );
    case 'IDLE':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Idle
        </span>
      );
    case 'CRASHED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Crashed
        </span>
      );
    case 'STOPPED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
          <Ban className="w-3.5 h-3.5 shrink-0" />
          Stopped
        </span>
      );
  }
}

export function LogLevelLabel({ level }: { level: LogLevel }) {
  if (level === 'ERROR') {
    return <span className="font-mono text-xs font-semibold text-rose-700 dark:text-rose-400">ERROR</span>;
  }
  if (level === 'WARN') {
    return <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">WARN</span>;
  }
  return <span className="font-mono text-xs font-medium text-slate-600 dark:text-slate-400">INFO</span>;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diffSec = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < -60) return `in ${Math.round(Math.abs(diffSec) / 60)}m`;
  if (diffSec < 0) return `in ${Math.abs(diffSec)}s`;
  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}
