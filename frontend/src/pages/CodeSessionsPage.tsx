import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Code2, FolderOpen, Plus, Send, Square, Trash2 } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState, MarkdownBlock } from '@/components/shared'
import { cn } from '@/lib/utils'

interface CodeBootstrap {
  available: boolean
  message?: string | null
  epoch: string
  default_model?: string | null
  models: Array<{ id?: string; name?: string; display_name?: string }>
}

interface CodeSessionSummary {
  id: string
  title?: string
  cwd: string
  harness?: string
  model?: string | null
  status?: string
  revision: number
  updated_at?: string
}

interface CodeItem {
  id?: string
  role?: string
  kind?: string
  type?: string
  text?: string
  content?: string
  markdown?: string
}

export default function CodeSessionsPage() {
  const qc = useQueryClient()
  const [selectedId, setSelectedId] = useState<string>('')
  const [newCwd, setNewCwd] = useState('')
  const [prompt, setPrompt] = useState('')

  const { data: bootstrap, isError: bootstrapError } = useQuery<CodeBootstrap>({
    queryKey: ['code-bootstrap'],
    queryFn: () => apiFetch('/admin/api/code/bootstrap'),
    retry: false,
  })

  const { data: sessionsResp } = useQuery<{ sessions?: CodeSessionSummary[] } | CodeSessionSummary[]>({
    queryKey: ['code-sessions'],
    queryFn: () => apiFetch('/admin/api/code/sessions'),
    enabled: Boolean(bootstrap?.available),
    refetchInterval: 5000,
  })

  const sessions = Array.isArray(sessionsResp) ? sessionsResp : sessionsResp?.sessions ?? []
  const active = sessions.find((s) => s.id === selectedId) ?? sessions[0]

  useEffect(() => {
    if (!selectedId && sessions[0]?.id) setSelectedId(sessions[0].id)
  }, [sessions, selectedId])

  const { data: itemsResp } = useQuery<{ items?: CodeItem[] } | CodeItem[]>({
    queryKey: ['code-items', active?.id],
    queryFn: () => apiFetch(`/admin/api/code/sessions/${active?.id}/items`),
    enabled: Boolean(active?.id),
    refetchInterval: 2500,
  })
  const items = Array.isArray(itemsResp) ? itemsResp : itemsResp?.items ?? []

  const pickFolder = useMutation({
    mutationFn: () => apiFetch<{ path?: string | null }>('/admin/api/code/folder-picker', { method: 'POST', body: '{}' }),
    onSuccess: (res) => {
      if (res.path) setNewCwd(res.path)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const createSession = useMutation({
    mutationFn: (cwd: string) =>
      apiFetch<CodeSessionSummary>('/admin/api/code/sessions', {
        method: 'POST',
        body: JSON.stringify({ session_id: crypto.randomUUID(), cwd, harness: 'codex' }),
      }),
    onSuccess: (created) => {
      setNewCwd('')
      setSelectedId(created.id)
      void qc.invalidateQueries({ queryKey: ['code-sessions'] })
      toast.success('Created code session')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const sendTurn = useMutation({
    mutationFn: () => {
      if (!active || !bootstrap) throw new Error('No active session')
      return apiFetch(`/admin/api/code/sessions/${active.id}/turns`, {
        method: 'POST',
        body: JSON.stringify({
          operation_id: crypto.randomUUID(),
          expected_revision: active.revision,
          expected_epoch: bootstrap.epoch,
          text: prompt.trim(),
        }),
      })
    },
    onSuccess: () => {
      setPrompt('')
      void qc.invalidateQueries({ queryKey: ['code-items', active?.id] })
      void qc.invalidateQueries({ queryKey: ['code-sessions'] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const stopRun = useMutation({
    mutationFn: () => {
      if (!active) throw new Error('No active session')
      return apiFetch(`/admin/api/code/sessions/${active.id}/stop`, {
        method: 'POST',
        body: JSON.stringify({ operation_id: crypto.randomUUID() }),
      })
    },
    onSuccess: () => toast.info('Stop requested'),
  })

  const deleteSession = useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/api/code/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setSelectedId('')
      void qc.invalidateQueries({ queryKey: ['code-sessions'] })
      toast.success('Session deleted')
    },
  })

  if (bootstrapError || (bootstrap && !bootstrap.available)) {
    return (
      <div className="uc-page-enter mx-auto max-w-2xl py-16">
        <EmptyState
          icon={Code2}
          title="Code Sessions Unavailable"
          description={bootstrap?.message || 'Enable the Codex code-sessions harness in your Uni-Claude configuration to manage live repository coding sessions.'}
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <aside className="flex w-72 shrink-0 flex-col border-r bg-card/40">
        <div className="space-y-2 border-b p-3">
          <div className="text-xs font-medium text-muted-foreground">New Code Session</div>
          <div className="flex items-center gap-1.5">
            <Input
              value={newCwd}
              onChange={(e) => setNewCwd(e.target.value)}
              placeholder="C:\path\to\repo"
              className="font-mono text-xs"
            />
            <Button size="icon-sm" variant="outline" onClick={() => pickFolder.mutate()} title="Browse folder">
              <FolderOpen className="size-3.5" />
            </Button>
          </div>
          <Button
            size="xs"
            className="w-full"
            disabled={!newCwd.trim() || createSession.isPending}
            onClick={() => createSession.mutate(newCwd.trim())}
          >
            <Plus className="size-3" /> Start Session
          </Button>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {sessions.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">No sessions yet.</p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                onClick={() => setSelectedId(s.id)}
                className={cn(
                  'group flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-xs transition-colors',
                  active?.id === s.id ? 'bg-accent text-accent-foreground' : 'hover:bg-muted/60',
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{s.title || s.cwd.split(/[\\/]/).pop() || s.id.slice(0, 8)}</div>
                  <div className="truncate font-mono text-[10px] text-muted-foreground">{s.cwd}</div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    deleteSession.mutate(s.id)
                  }}
                  className="opacity-0 text-muted-foreground hover:text-destructive group-hover:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {active ? (
          <>
            <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{active.title || active.cwd}</div>
                <div className="truncate font-mono text-[11px] text-muted-foreground">{active.cwd}</div>
              </div>
              <Badge variant="outline">{active.status || 'ready'}</Badge>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              {items.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  Send a task below to start working in this repository.
                </p>
              ) : (
                items.map((item, i) => {
                  const text = item.markdown || item.text || item.content || ''
                  return (
                    <div
                      key={item.id || i}
                      className={cn(
                        'rounded-2xl border px-4 py-3 text-sm',
                        item.role === 'user' ? 'ms-auto max-w-xl bg-primary text-primary-foreground' : 'bg-card',
                      )}
                    >
                      {item.role === 'user' ? text : <MarkdownBlock content={text} />}
                    </div>
                  )
                })
              )}
            </div>
            <div className="border-t p-4">
              <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-3xl border bg-card p-2">
                <Textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      if (prompt.trim()) sendTurn.mutate()
                    }
                  }}
                  rows={1}
                  placeholder="Describe the change you want to make…"
                  className="min-h-10 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
                />
                <Button size="icon" variant="outline" className="rounded-full" onClick={() => stopRun.mutate()}>
                  <Square className="size-3.5" />
                </Button>
                <Button
                  size="icon"
                  className="rounded-full"
                  disabled={!prompt.trim() || sendTurn.isPending}
                  onClick={() => sendTurn.mutate()}
                >
                  <Send className="size-3.5" />
                </Button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-8">
            <EmptyState
              icon={Code2}
              title="Select or create a Code Session"
              description="Pick a local repository folder on the left to start an interactive coding session."
            />
          </div>
        )}
      </div>
    </div>
  )
}
