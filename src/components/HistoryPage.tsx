import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { JobLogRecord, LogLevel } from '../shared/types.ts';
import { LogLevelLabel } from './StatusText.tsx';

interface HistoryPageProps {
  onSelectJob: (jobId: string) => void;
  refreshSignal: number;
}

const LEVELS: Array<{ value: LogLevel | ''; label: string }> = [
  { value: '', label: 'All Levels' },
  { value: 'INFO', label: 'Info' },
  { value: 'WARN', label: 'Warn' },
  { value: 'ERROR', label: 'Error' },
];

export function HistoryPage({ onSelectJob, refreshSignal }: HistoryPageProps) {
  const [logs, setLogs] = useState<JobLogRecord[]>([]);
  const [level, setLevel] = useState<LogLevel | ''>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await api.listHistory(level, 150);
      setLogs(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load execution history.');
    } finally {
      setLoading(false);
    }
  }, [level]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Execution History
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Chronological audit stream persisted in <code className="font-mono text-xs">job_execution_logs</code>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        {LEVELS.map((l) => (
          <button
            key={l.value || 'ALL'}
            type="button"
            onClick={() => setLevel(l.value)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              level === l.value
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {l.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5">Timestamp</th>
                <th className="py-3 px-3">Level</th>
                <th className="py-3 px-3">Job</th>
                <th className="py-3 px-3">Worker</th>
                <th className="py-3 px-5">Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={5} className="py-3 px-5">
                      <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 px-5 text-center text-slate-500 dark:text-slate-400">
                    No execution log entries match the selected filter.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <LogLevelLabel level={log.level} />
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectJob(log.jobId)}
                        className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer max-w-[180px] truncate block"
                      >
                        {log.jobName || log.jobId.slice(0, 8)}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {log.workerId ?? 'scheduler'}
                    </td>
                    <td className="py-2.5 px-5 text-slate-700 dark:text-slate-300 max-w-xl break-words">
                      {log.message}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
