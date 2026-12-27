import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDownToLine, Pause, Play, RefreshCw, ScrollText } from 'lucide-react'
import { apiFetch, type LogsResponse } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/shared'
import { cn } from '@/lib/utils'

const LEVELS = ['ALL', 'DEBUG', 'INFO', 'WARNING', 'ERROR'] as const

const LEVEL_STYLES: Record<string, string> = {
  DEBUG: 'bg-muted text-muted-foreground',
  INFO: 'bg-sky-600/15 text-sky-700 dark:text-sky-400',
  WARNING: 'bg-amber-600/15 text-amber-700 dark:text-amber-400',
  ERROR: 'bg-destructive/15 text-destructive',
  CRITICAL: 'bg-destructive text-destructive-foreground',
}

export default function LogsPage() {
  const [level, setLevel] = useState<string>('ALL')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [paused, setPaused] = useState(false)
  const [expanded, setExpanded] = useState<Record<number, boolean>>({})

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchInput.trim()), 250)
    return () => window.clearTimeout(t)
  }, [searchInput])

  const params = new URLSearchParams({ lines: '250' })
  if (level !== 'ALL') params.set('level', level)
  if (search) params.set('query', search)

  const { data, isFetching, refetch } = useQuery<LogsResponse>({
    queryKey: ['logs', level, search],
    queryFn: () => apiFetch(`/admin/api/logs?${params.toString()}`),
    refetchInterval: paused ? false : 3000,
  })

  const entries = data?.entries ?? []

  const downloadLogs = () => {
    const text = entries.map((e) => `${e.timestamp} [${e.level}] ${e.module || ''} ${e.message}`).join('\n')
    const blob = new Blob([text], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `uni-claude-logs-${new Date().toISOString().slice(0, 10)}.log`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="uc-page-enter">
      <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
        <PageHeader
          embedded
          title="Live Logs"
          description={data?.path ? `Tailing ${data.path}` : 'Structured server logs.'}
          actions={
            <>
              <Button variant="outline" size="sm" onClick={() => setPaused((v) => !v)}>
                {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
                {paused ? 'Resume' : 'Pause'}
              </Button>
              <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
                <RefreshCw className={cn('size-3.5', isFetching && 'animate-spin')} />
                Refresh
              </Button>
              <Button variant="outline" size="sm" onClick={downloadLogs} disabled={entries.length === 0}>
                <ArrowDownToLine className="size-3.5" /> Export
              </Button>
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-2 px-6 py-3">
          <div className="flex flex-wrap gap-1.5">
            {LEVELS.map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => setLevel(lv)}
                className={cn(
                  'rounded-full border px-3 py-1 font-mono text-[11px] font-medium transition-colors',
                  level === lv ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                )}
              >
                {lv}
              </button>
            ))}
          </div>
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Filter log text…"
            className="min-w-52 flex-1"
          />
          <Badge variant="outline" className="font-mono text-xs">
            {entries.length} entries
          </Badge>
        </div>

        <div className="max-h-[68vh] overflow-y-auto p-4">
          {entries.length === 0 ? (
            <div className="py-10 text-center">
              <ScrollText className="mx-auto mb-3 size-6 text-muted-foreground/60" />
              <p className="text-sm font-medium">No matching log entries</p>
              <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                Try switching level filter to ALL or clearing your search query.
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {entries.map((entry, idx) => {
                const isLong = entry.message.length > 220
                const isOpen = Boolean(expanded[idx])
                return (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    className="flex items-start gap-2 rounded-lg px-2 py-1 font-mono text-[11px] leading-relaxed hover:bg-muted/50"
                  >
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {entry.timestamp.slice(11, 19) || entry.timestamp}
                    </span>
                    <Badge
                      variant="secondary"
                      className={cn('h-4 shrink-0 rounded px-1 font-mono text-[10px]', LEVEL_STYLES[entry.level] || '')}
                    >
                      {entry.level}
                    </Badge>
                    <div className="min-w-0 flex-1 break-words whitespace-pre-wrap">
                      {entry.module && (
                        <span className="me-1.5 rounded bg-muted px-1 py-px text-[10px] text-muted-foreground">
                          {entry.module.split('.').slice(-1)[0]}
                        </span>
                      )}
                      {isLong && !isOpen ? `${entry.message.slice(0, 220)}…` : entry.message}
                      {isLong && (
                        <button
                          type="button"
                          onClick={() => setExpanded((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                          className="ms-1.5 text-[10px] text-muted-foreground underline hover:text-foreground"
                        >
                          {isOpen ? 'collapse' : 'expand'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
