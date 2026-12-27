import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronRight,
  Download,
  PanelLeft,
  PanelRight,
  Plus,
  Send,
  Square,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react'
import {
  apiFetch,
  displayModelName,
  providerSlugFromModel,
  streamChatCompletion,
  type AdminModelsResponse,
  type AdminStatusResponse,
} from '@/lib/api'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { CopyButton, MarkdownBlock, ProviderLogo } from '@/components/shared'
import { GlassSelect } from '@/components/ui/glass-select'
import { cn } from '@/lib/utils'

interface ChatMsg {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string
  model?: string
  latencyMs?: number
  cacheHit?: boolean
  isCommand?: boolean
  error?: boolean
}

interface Conversation {
  id: string
  title: string
  model: string
  systemPrompt: string
  messages: ChatMsg[]
  updatedAt: number
}

const STORAGE_KEY = 'uni-claude.playground.conversations.v1'

function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    return JSON.parse(raw) as Conversation[]
  } catch {
    return []
  }
}

function saveConversations(list: Conversation[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 40)))
  } catch {
    /* ignore */
  }
}

function newConv(model: string): Conversation {
  return {
    id: crypto.randomUUID(),
    title: 'New Chat',
    model,
    systemPrompt: '',
    messages: [],
    updatedAt: Date.now(),
  }
}

const QUICK_COMMANDS = ['/uni-status', '/uni-quota', '/uni-free', '/uni-models', '/uni-help']

export default function PlaygroundPage() {
  const { data: status } = useQuery<AdminStatusResponse>({
    queryKey: ['status'],
    queryFn: () => apiFetch('/admin/api/status'),
  })
  const { data: modelsData } = useQuery<AdminModelsResponse>({
    queryKey: ['models'],
    queryFn: () => apiFetch('/admin/api/models'),
  })

  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations())
  const [activeId, setActiveId] = useState<string>(() => loadConversations()[0]?.id || '')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [railOpen, setRailOpen] = useState(true)
  const [input, setInput] = useState('')
  const [temperature, setTemperature] = useState(0.7)
  const [maxTokens, setMaxTokens] = useState(0)
  const [streaming, setStreaming] = useState(false)
  const [openReasoning, setOpenReasoning] = useState<Record<string, boolean>>({})
  const abortRef = useRef<AbortController | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)

  const defaultModel = status?.model || modelsData?.models?.[0] || 'auto'

  useEffect(() => {
    if (conversations.length === 0) {
      const c = newConv(defaultModel)
      setConversations([c])
      setActiveId(c.id)
    } else if (!conversations.some((c) => c.id === activeId)) {
      setActiveId(conversations[0].id)
    }
  }, [conversations, activeId, defaultModel])

  useEffect(() => {
    if (conversations.length > 0) saveConversations(conversations)
  }, [conversations])

  const active = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? conversations[0],
    [conversations, activeId],
  )

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [active?.messages.length, streaming])

  const updateConv = (id: string, fn: (c: Conversation) => Conversation) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? fn(c) : c)))
  }

  const handleNew = () => {
    const c = newConv(active?.model || defaultModel)
    setConversations((prev) => [c, ...prev])
    setActiveId(c.id)
  }

  const handleDelete = (id: string) => {
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== id)
      if (next.length === 0) {
        const fresh = newConv(defaultModel)
        setActiveId(fresh.id)
        return [fresh]
      }
      if (activeId === id) setActiveId(next[0].id)
      return next
    })
  }

  const handleExport = () => {
    if (!active) return
    const md = active.messages
      .map((m) => `### ${m.role === 'user' ? 'User' : `Assistant (${m.model || active.model})`}\n\n${m.content}`)
      .join('\n\n---\n\n')
    const blob = new Blob([md], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${active.title.replace(/[^\w-]+/g, '-').toLowerCase() || 'chat'}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  const sendMessage = async (overrideText?: string) => {
    if (!active || streaming) return
    const text = (overrideText ?? input).trim()
    if (!text) return
    if (!overrideText) setInput('')

    const userMsg: ChatMsg = { id: crypto.randomUUID(), role: 'user', content: text }
    const assistantId = crypto.randomUUID()
    const assistantMsg: ChatMsg = {
      id: assistantId,
      role: 'assistant',
      content: '',
      model: active.model || defaultModel,
    }
    const convId = active.id
    const isFirst = active.messages.length === 0

    updateConv(convId, (c) => ({
      ...c,
      title: isFirst ? text.slice(0, 42) : c.title,
      updatedAt: Date.now(),
      messages: [...c.messages, userMsg, assistantMsg],
    }))

    // Zero-token fast-path for /uni-* commands
    if (text.startsWith('/uni') || text.startsWith('/u')) {
      setStreaming(true)
      try {
        const start = performance.now()
        const res = await apiFetch<{ ok?: boolean; markdown?: string; message?: string }>(
          '/admin/api/commands/execute',
          { method: 'POST', body: JSON.stringify({ command: text, interface: 'panel' }) },
        )
        const content = res.markdown || res.message || JSON.stringify(res, null, 2)
        updateConv(convId, (c) => ({
          ...c,
          messages: c.messages.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content,
                  isCommand: true,
                  model: 'uni-claude-inline',
                  latencyMs: Math.round(performance.now() - start),
                }
              : m,
          ),
        }))
      } catch (e) {
        updateConv(convId, (c) => ({
          ...c,
          messages: c.messages.map((m) =>
            m.id === assistantId
              ? { ...m, content: e instanceof Error ? e.message : String(e), error: true }
              : m,
          ),
        }))
      } finally {
        setStreaming(false)
      }
      return
    }

    const history: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = []
    if (active.systemPrompt.trim()) {
      history.push({ role: 'system', content: active.systemPrompt.trim() })
    }
    for (const m of active.messages) {
      if (!m.isCommand && !m.error) history.push({ role: m.role, content: m.content })
    }
    history.push({ role: 'user', content: text })

    const controller = new AbortController()
    abortRef.current = controller
    setStreaming(true)
    try {
      const result = await streamChatCompletion({
        model: active.model || defaultModel,
        messages: history,
        temperature,
        max_tokens: maxTokens > 0 ? maxTokens : undefined,
        signal: controller.signal,
        onMeta: (meta) => {
          updateConv(convId, (c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    model: meta.model || m.model,
                    cacheHit: meta.cacheHit ?? m.cacheHit,
                    isCommand: Boolean(meta.commandHeader),
                  }
                : m,
            ),
          }))
        },
        onDelta: (delta, think) => {
          updateConv(convId, (c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: m.content + delta,
                    reasoning: think ? (m.reasoning || '') + think : m.reasoning,
                  }
                : m,
            ),
          }))
        },
      })
      updateConv(convId, (c) => ({
        ...c,
        messages: c.messages.map((m) =>
          m.id === assistantId
            ? { ...m, latencyMs: result.latencyMs, cacheHit: result.cacheHit, model: result.model || m.model }
            : m,
        ),
      }))
    } catch (e) {
      if (controller.signal.aborted) {
        toast.info('Generation stopped')
      } else {
        const msg = e instanceof Error ? e.message : String(e)
        updateConv(convId, (c) => ({
          ...c,
          messages: c.messages.map((m) =>
            m.id === assistantId ? { ...m, content: msg, error: true } : m,
          ),
        }))
        toast.error(msg)
      }
    } finally {
      abortRef.current = null
      setStreaming(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Conversations Sidebar */}
      {sidebarOpen && (
        <aside className="flex w-64 shrink-0 flex-col border-r bg-card/40">
          <div className="flex items-center justify-between gap-2 border-b p-3">
            <span className="text-xs font-medium text-muted-foreground">Conversations</span>
            <Button size="xs" variant="outline" onClick={handleNew}>
              <Plus className="size-3" /> New
            </Button>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {conversations.map((c) => (
              <div
                key={c.id}
                onClick={() => setActiveId(c.id)}
                className={cn(
                  'group flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-xs transition-colors',
                  c.id === active?.id ? 'bg-accent text-accent-foreground font-medium' : 'hover:bg-muted/60',
                )}
              >
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    handleDelete(c.id)
                  }}
                  className="opacity-0 text-muted-foreground transition-opacity hover:text-destructive group-hover:opacity-100"
                  aria-label="Delete conversation"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        </aside>
      )}

      {/* Center Transcript + Composer */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Button size="icon-sm" variant="ghost" onClick={() => setSidebarOpen((v) => !v)} title="Toggle sidebar">
              <PanelLeft className="size-4" />
            </Button>
            <ProviderLogo providerId={providerSlugFromModel(active?.model || defaultModel)} className="size-5" />
            <span className="truncate text-sm font-medium">{displayModelName(active?.model || defaultModel)}</span>
            {streaming && (
              <Badge variant="outline" className="animate-pulse text-[10px]">
                streaming…
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Button size="icon-sm" variant="ghost" onClick={handleExport} title="Export Markdown">
              <Download className="size-4" />
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => setRailOpen((v) => !v)} title="Toggle settings">
              <PanelRight className="size-4" />
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
          <div className="mx-auto max-w-3xl space-y-6">
            {(active?.messages ?? []).length === 0 ? (
              <div className="pt-16 text-center">
                <img src="/admin/uc-logo.png?v=2" alt="Uni-Claude" className="mx-auto mb-4 size-14 rounded-2xl object-cover ring-1 ring-white/15" />
                <h2 className="text-xl font-semibold tracking-tight">Uni-Claude Playground</h2>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  Stream live from any configured provider or run zero-token <code className="font-mono">/uni-*</code> commands right here.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {QUICK_COMMANDS.map((cmd) => (
                    <Button key={cmd} variant="outline" size="xs" onClick={() => void sendMessage(cmd)}>
                      <Terminal className="size-3" /> {cmd}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              active?.messages.map((m) => (
                <div key={m.id} className={cn('flex flex-col', m.role === 'user' ? 'items-end' : 'items-start')}>
                  {m.role === 'user' ? (
                    <div className="max-w-[82%] rounded-3xl rounded-tr-lg bg-primary px-4 py-2.5 text-sm text-primary-foreground whitespace-pre-wrap">
                      {m.content}
                    </div>
                  ) : (
                    <div className="group w-full max-w-[92%] space-y-2">
                      {m.reasoning && (
                        <div className="rounded-2xl border bg-muted/30 px-3 py-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setOpenReasoning((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                            className="flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground"
                          >
                            <ChevronRight className={cn('size-3.5 transition-transform', openReasoning[m.id] && 'rotate-90')} />
                            Thinking
                          </button>
                          {openReasoning[m.id] && (
                            <p className="mt-1.5 whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
                              {m.reasoning}
                            </p>
                          )}
                        </div>
                      )}
                      <div
                        className={cn(
                          'rounded-3xl rounded-tl-lg border bg-card px-4 py-3 text-sm',
                          m.error && 'border-destructive/40 text-destructive',
                        )}
                      >
                        {m.content ? (
                          <MarkdownBlock content={m.content} />
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="size-1.5 animate-pulse rounded-full bg-foreground" />
                            Thinking…
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] text-muted-foreground">
                        {m.isCommand && (
                          <Badge variant="outline" className="gap-1 border-emerald-500/40 text-[10px] text-emerald-500">
                            <Zap className="size-2.5" /> 0 tokens
                          </Badge>
                        )}
                        {m.cacheHit && (
                          <Badge variant="outline" className="border-sky-500/40 text-[10px] text-sky-500">
                            Cache HIT
                          </Badge>
                        )}
                        {m.model && <span className="font-mono">{displayModelName(m.model)}</span>}
                        {m.latencyMs != null && <span className="font-mono tabular-nums">{m.latencyMs}ms</span>}
                        {m.content && <CopyButton text={m.content} className="size-6 border-0 bg-transparent opacity-60 hover:opacity-100" />}
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={endRef} />
          </div>
        </div>

        {/* Liquid Composer */}
        <div className="border-t bg-background/80 p-4 backdrop-blur">
          <div className="mx-auto max-w-3xl">
            <div className="flex items-end gap-2 rounded-3xl border bg-card p-2 shadow-sm focus-within:border-ring">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void sendMessage()
                  }
                }}
                rows={1}
                placeholder="Message Uni-Claude or type /uni-status, /uni-quota…"
                className="min-h-10 max-h-40 resize-none border-0 bg-transparent px-3 py-2 text-sm shadow-none focus-visible:ring-0"
              />
              {streaming ? (
                <Button size="icon" variant="destructive" className="rounded-full" onClick={() => abortRef.current?.abort()}>
                  <Square className="size-3.5" />
                </Button>
              ) : (
                <Button size="icon" className="rounded-full" disabled={!input.trim()} onClick={() => void sendMessage()}>
                  <Send className="size-3.5" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Right Settings Rail */}
      {railOpen && active && (
        <aside className="hidden w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l bg-card/40 p-4 lg:flex">
          <div>
            <label className="text-xs font-semibold text-foreground">Model</label>
            <div className="mt-1.5">
              <GlassSelect
                value={active.model || defaultModel}
                onChange={(m) => updateConv(active.id, (c) => ({ ...c, model: m }))}
                searchable
                align="right"
                placeholder="Select model…"
                options={[
                  { value: defaultModel, label: `Default (${displayModelName(defaultModel)})`, hint: defaultModel },
                  ...(modelsData?.models ?? [])
                    .filter((m) => m !== defaultModel)
                    .map((m) => ({
                      value: m,
                      label: displayModelName(m),
                      hint: providerSlugFromModel(m),
                    })),
                ]}
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">System Prompt</label>
            <Textarea
              value={active.systemPrompt}
              onChange={(e) => updateConv(active.id, (c) => ({ ...c, systemPrompt: e.target.value }))}
              rows={4}
              placeholder="Optional system instruction…"
              className="mt-1.5 text-xs"
            />
          </div>
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">Temperature</span>
              <span className="font-mono tabular-nums">{temperature.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
              className="mt-2 w-full accent-primary"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Max Output Tokens (0 = auto)</label>
            <Input
              type="number"
              min={0}
              value={maxTokens}
              onChange={(e) => setMaxTokens(Number(e.target.value) || 0)}
              className="mt-1.5 font-mono text-xs"
            />
          </div>
          <div className="mt-auto space-y-2 border-t pt-4">
            <div className="text-[11px] font-medium text-muted-foreground">Quick Slash Commands</div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => void sendMessage(cmd)}
                  className="rounded-lg border bg-background px-2 py-1 font-mono text-[10px] hover:bg-muted"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>
        </aside>
      )}
    </div>
  )
}
