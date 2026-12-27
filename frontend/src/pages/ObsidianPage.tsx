import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import {
  ArrowRight,
  ArrowUpRight,
  Atom,
  BookOpen,
  Check,
  ChevronDown,
  Clipboard,
  Copy,
  FileText,
  Folder,
  FolderSearch,
  Globe,
  Hash,
  Link2,
  Network,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Unlink,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { apiFetch, formatCompactNumber } from '@/lib/api'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { MarkdownBlock, PageHeader } from '@/components/shared'
import { GlassSelect } from '@/components/ui/glass-select'
import { cn } from '@/lib/utils'

type VaultTab = 'graph' | 'sources' | 'notes' | 'context' | 'settings'

interface SourceResult {
  ok: boolean
  path: string
  title: string
  mode?: string
  source_scope?: string
  url?: string
  related?: string[]
  wired_backlinks?: string[]
  status?: ObsidianStatus
}

interface ObsidianConfig {
  enabled: boolean
  vault_path: string
  include_folders: string[]
  exclude_folders: string[]
  exclude_tags: string[]
  max_injected_notes: number
  max_context_chars: number
  min_relevance_score: number
  save_memories_folder: string
  inject_mode: string
  ai_instructions: string
  compact_mode: boolean
}

interface DetectedVault {
  name: string
  path: string
  open: boolean
}

interface ObsidianStatus {
  connected: boolean
  config: ObsidianConfig
  detected_vaults: DetectedVault[]
  stats: {
    notes: number
    links: number
    tags: number
    words: number
    orphans: number
    folders: number
    indexed_at: number | null
  }
  top_tags: Array<{ tag: string; count: number }>
  folders: Array<{ folder: string; count: number }>
}

interface GraphNode {
  id: string
  title: string
  folder: string
  tags: string[]
  degree: number
  word_count: number
  is_orphan: boolean
}

interface GraphEdge {
  source: string
  target: string
}

interface GraphResponse {
  connected: boolean
  total_notes: number
  shown_notes: number
  nodes: GraphNode[]
  edges: GraphEdge[]
  folders: string[]
}

interface NoteListItem {
  path: string
  title: string
  folder: string
  tags: string[]
  links_count: number
  backlinks_count: number
  word_count: number
  mtime: number
  excerpt: string
}

interface NoteDetail {
  path: string
  title: string
  folder: string
  tags: string[]
  frontmatter: Record<string, string>
  word_count: number
  content: string
  links: Array<{ label: string; path: string | null; exists: boolean }>
  backlinks: Array<{ path: string; title: string }>
}

interface SearchResponse {
  query: string
  hits: Array<{
    path: string
    title: string
    folder: string
    tags: string[]
    score: number
    matched_terms: string[]
    excerpt: string
    backlinks_count: number
  }>
  context_block: string
  estimated_tokens?: number
  raw_chars_saved?: number
}

const DEFAULT_AI_INSTRUCTIONS =
  "Use the retrieved Obsidian vault notes as authoritative context for the user's projects, decisions, preferences, and terminology. Cite referenced notes inline as [[Note Title]]. Stay concise and do not quote long excerpts verbatim; only use facts relevant to the request."

const INSTRUCTION_PRESETS: Array<{ label: string; text: string }> = [
  {
    label: 'Concise RAG',
    text: DEFAULT_AI_INSTRUCTIONS,
  },
  {
    label: 'Coding Architect',
    text: "Treat Obsidian notes as the source of truth for system architecture, API contracts, naming conventions, and design trade-offs. Cite [[Note Title]] when following a documented decision. Flag conflicts between the user's request and documented notes briefly before writing code.",
  },
  {
    label: 'Research Assistant',
    text: 'Synthesize connections across retrieved Obsidian notes, highlight related concepts using [[Note Title]], distinguish documented facts from inferences, and keep answers structured and token-efficient.',
  },
]

const FOLDER_PALETTE = [
  '#22d3ee', // cyan
  '#a78bfa', // violet
  '#34d399', // emerald
  '#fbbf24', // amber
  '#fb7185', // rose
  '#60a5fa', // blue
  '#f472b6', // pink
  '#4ade80', // green
]

function folderColor(folder: string): string {
  let hash = 0
  for (let i = 0; i < folder.length; i++) {
    hash = (hash * 31 + folder.charCodeAt(i)) | 0
  }
  return FOLDER_PALETTE[Math.abs(hash) % FOLDER_PALETTE.length]
}

interface SimNode extends GraphNode {
  x: number
  y: number
  vx: number
  vy: number
}

function InteractiveGraph({
  nodes,
  edges,
  selectedId,
  onSelect,
}: {
  nodes: GraphNode[]
  edges: GraphEdge[]
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [simNodes, setSimNodes] = useState<SimNode[]>([])
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const dragNodeRef = useRef<string | null>(null)
  const panRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

  const W = 860
  const H = 480

  // Deterministic initial layout + lightweight force settling
  useEffect(() => {
    if (nodes.length === 0) {
      setSimNodes([])
      return
    }
    const local: SimNode[] = nodes.map((n, i) => {
      const angle = (i / Math.max(1, nodes.length)) * Math.PI * 2
      const ring = 90 + (i % 4) * 44
      return {
        ...n,
        x: W / 2 + Math.cos(angle) * ring,
        y: H / 2 + Math.sin(angle) * ring,
        vx: 0,
        vy: 0,
      }
    })
    const byId = new Map(local.map((n) => [n.id, n]))
    // Run 85 settling ticks off-screen for an instant, smooth initial layout
    for (let tick = 0; tick < 85; tick++) {
      for (let i = 0; i < local.length; i++) {
        const a = local[i]
        for (let j = i + 1; j < local.length; j++) {
          const b = local[j]
          let dx = b.x - a.x
          let dy = b.y - a.y
          const distSq = dx * dx + dy * dy + 16
          const repulse = 2600 / distSq
          const dist = Math.sqrt(distSq)
          dx /= dist
          dy /= dist
          a.vx -= dx * repulse
          a.vy -= dy * repulse
          b.vx += dx * repulse
          b.vy += dy * repulse
        }
      }
      for (const e of edges) {
        const s = byId.get(e.source)
        const t = byId.get(e.target)
        if (!s || !t) continue
        const dx = t.x - s.x
        const dy = t.y - s.y
        const dist = Math.sqrt(dx * dx + dy * dy) || 1
        const target = 95
        const force = (dist - target) * 0.032
        const fx = (dx / dist) * force
        const fy = (dy / dist) * force
        s.vx += fx
        s.vy += fy
        t.vx -= fx
        t.vy -= fy
      }
      for (const n of local) {
        n.vx += (W / 2 - n.x) * 0.012
        n.vy += (H / 2 - n.y) * 0.012
        n.vx *= 0.82
        n.vy *= 0.82
        n.x = Math.max(36, Math.min(W - 36, n.x + n.vx))
        n.y = Math.max(36, Math.min(H - 36, n.y + n.vy))
      }
    }
    setSimNodes(local)
  }, [nodes, edges])

  const nodeMap = useMemo(() => new Map(simNodes.map((n) => [n.id, n])), [simNodes])
  const focusId = hoveredId || selectedId
  const neighbors = useMemo(() => {
    if (!focusId) return null
    const set = new Set<string>([focusId])
    for (const e of edges) {
      if (e.source === focusId) set.add(e.target)
      if (e.target === focusId) set.add(e.source)
    }
    return set
  }, [focusId, edges])

  const toSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current
    if (!svg) return { x: 0, y: 0 }
    const rect = svg.getBoundingClientRect()
    const sx = ((clientX - rect.left) / rect.width) * W
    const sy = ((clientY - rect.top) / rect.height) * H
    return {
      x: (sx - W / 2 - pan.x) / zoom + W / 2,
      y: (sy - H / 2 - pan.y) / zoom + H / 2,
    }
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-border/70 bg-black/25">
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1 rounded-lg border border-border/70 bg-background/80 p-1 backdrop-blur">
        <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => Math.min(2.6, z * 1.2))} aria-label="Zoom in">
          <ZoomIn className="size-3.5" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => Math.max(0.45, z / 1.2))} aria-label="Zoom out">
          <ZoomOut className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => {
            setZoom(1)
            setPan({ x: 0, y: 0 })
          }}
          aria-label="Reset view"
        >
          <RotateCcw className="size-3.5" />
        </Button>
      </div>

      {nodes.length === 0 ? (
        <div className="flex h-[460px] flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
          <Network className="size-8 opacity-40" />
          <span>No matching notes to visualize.</span>
        </div>
      ) : (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="h-[460px] w-full cursor-grab select-none active:cursor-grabbing"
          onWheel={(e) => {
            e.preventDefault()
            const factor = e.deltaY < 0 ? 1.12 : 0.89
            setZoom((z) => Math.max(0.45, Math.min(2.8, z * factor)))
          }}
          onPointerDown={(e) => {
            if (e.target === svgRef.current) {
              panRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y }
            }
          }}
          onPointerMove={(e) => {
            if (dragNodeRef.current) {
              const id = dragNodeRef.current
              const pt = toSvgCoords(e.clientX, e.clientY)
              setSimNodes((prev) => prev.map((n) => (n.id === id ? { ...n, x: pt.x, y: pt.y } : n)))
              return
            }
            if (panRef.current) {
              const dx = e.clientX - panRef.current.startX
              const dy = e.clientY - panRef.current.startY
              setPan({ x: panRef.current.origX + dx, y: panRef.current.origY + dy })
            }
          }}
          onPointerUp={() => {
            dragNodeRef.current = null
            panRef.current = null
          }}
          onPointerLeave={() => {
            dragNodeRef.current = null
            panRef.current = null
            setHoveredId(null)
          }}
        >
          <g transform={`translate(${W / 2 + pan.x}, ${H / 2 + pan.y}) scale(${zoom}) translate(${-W / 2}, ${-H / 2})`}>
            {edges.map((e, idx) => {
              const s = nodeMap.get(e.source)
              const t = nodeMap.get(e.target)
              if (!s || !t) return null
              const active = !neighbors || (focusId && (e.source === focusId || e.target === focusId))
              return (
                <line
                  key={`${e.source}-${e.target}-${idx}`}
                  x1={s.x}
                  y1={s.y}
                  x2={t.x}
                  y2={t.y}
                  stroke={active && focusId ? '#22d3ee' : 'rgba(255,255,255,0.16)'}
                  strokeWidth={active && focusId ? 1.6 : 1}
                  opacity={active ? 1 : 0.14}
                />
              )
            })}
            {simNodes.map((n) => {
              const r = Math.min(18, 5 + Math.sqrt(n.degree + 1) * 2.5)
              const col = folderColor(n.folder)
              const dimmed = neighbors && !neighbors.has(n.id)
              const isSelected = selectedId === n.id
              const isHovered = hoveredId === n.id
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x}, ${n.y})`}
                  opacity={dimmed ? 0.18 : 1}
                  className="cursor-pointer transition-opacity duration-150"
                  onPointerEnter={() => setHoveredId(n.id)}
                  onPointerLeave={() => setHoveredId(null)}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    dragNodeRef.current = n.id
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelect(n.id)
                  }}
                >
                  {(isSelected || isHovered) && (
                    <circle r={r + 5} fill="none" stroke={col} strokeWidth={1.6} opacity={0.75} />
                  )}
                  <circle r={r} fill={col} fillOpacity={n.is_orphan ? 0.45 : 0.85} stroke="#0a0a0a" strokeWidth={1.2} />
                  <text
                    y={r + 12}
                    textAnchor="middle"
                    fontSize={isHovered || isSelected ? 11 : 9.5}
                    fill={isHovered || isSelected ? '#fafafa' : 'rgba(250,250,250,0.72)'}
                    className="pointer-events-none"
                  >
                    {n.title.length > 22 ? `${n.title.slice(0, 20)}…` : n.title}
                  </text>
                </g>
              )
            })}
          </g>
        </svg>
      )}
    </div>
  )
}

export default function ObsidianPage() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<VaultTab>('graph')
  const [folderFilter, setFolderFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState('')
  const [noteQuery, setNoteQuery] = useState('')
  const [selectedNotePath, setSelectedNotePath] = useState<string | null>(null)
  const [newNoteOpen, setNewNoteOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newFolder, setNewFolder] = useState('')
  const [newTags, setNewTags] = useState('')
  const [newContent, setNewContent] = useState('')

  // AI Context preview state
  const [ragQuery, setRagQuery] = useState('')
  const [ragResult, setRagResult] = useState<SearchResponse | null>(null)
  const [copiedCtx, setCopiedCtx] = useState(false)

  // Sources / AI Research state (NotebookLM-style)
  const [researchQuery, setResearchQuery] = useState('')
  const [researchMode, setResearchMode] = useState<'fast' | 'deep'>('fast')
  const [sourceScope, setSourceScope] = useState<'web' | 'vault'>('web')
  const [modeMenuOpen, setModeMenuOpen] = useState(false)
  const [sourcePanel, setSourcePanel] = useState<'none' | 'url' | 'text'>('none')
  const modeMenuRef = useRef<HTMLDivElement | null>(null)
  const [sourceUrl, setSourceUrl] = useState('')
  const [sourceSummarize, setSourceSummarize] = useState(true)
  const [copiedTitle, setCopiedTitle] = useState('')
  const [copiedBody, setCopiedBody] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [lastSource, setLastSource] = useState<SourceResult | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Settings form state
  const [vaultPath, setVaultPath] = useState('')
  const [includeFolders, setIncludeFolders] = useState('')
  const [excludeFolders, setExcludeFolders] = useState('.obsidian, .trash, .git, node_modules')
  const [excludeTags, setExcludeTags] = useState('private, secret, no-ai')
  const [saveFolder, setSaveFolder] = useState('Uni-Claude Notes')
  const [maxNotes, setMaxNotes] = useState(3)
  const [maxChars, setMaxChars] = useState(4500)
  const [minScore, setMinScore] = useState(1.0)
  const [autoInject, setAutoInject] = useState(false)
  const [aiInstructions, setAiInstructions] = useState(DEFAULT_AI_INSTRUCTIONS)
  const [compactMode, setCompactMode] = useState(true)
  const [formSynced, setFormSynced] = useState(false)

  const { data: status } = useQuery<ObsidianStatus>({
    queryKey: ['obsidian-status'],
    queryFn: () => apiFetch('/admin/api/obsidian/status'),
  })

  useEffect(() => {
    if (!modeMenuOpen) return
    const onClickOutside = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', onClickOutside)
    return () => window.removeEventListener('mousedown', onClickOutside)
  }, [modeMenuOpen])

  useEffect(() => {
    if (!status?.config || formSynced) return
    const c = status.config
    setVaultPath(c.vault_path)
    setIncludeFolders(c.include_folders.join(', '))
    setExcludeFolders(c.exclude_folders.join(', '))
    setExcludeTags(c.exclude_tags.join(', '))
    setSaveFolder(c.save_memories_folder)
    setMaxNotes(c.max_injected_notes)
    setMaxChars(c.max_context_chars)
    setMinScore(c.min_relevance_score)
    setAutoInject(c.enabled)
    setAiInstructions(c.ai_instructions || DEFAULT_AI_INSTRUCTIONS)
    setCompactMode(c.compact_mode ?? true)
    setNewFolder(c.save_memories_folder)
    setFormSynced(true)
  }, [status?.config, formSynced])

  const connected = Boolean(status?.connected)

  const { data: graphData } = useQuery<GraphResponse>({
    queryKey: ['obsidian-graph', folderFilter, tagFilter],
    queryFn: () => {
      const p = new URLSearchParams()
      if (folderFilter !== 'all') p.set('folder', folderFilter)
      if (tagFilter.trim()) p.set('tag', tagFilter.trim())
      return apiFetch(`/admin/api/obsidian/graph?${p.toString()}`)
    },
    enabled: connected && tab === 'graph',
  })

  const { data: notesData } = useQuery<{ notes: NoteListItem[] }>({
    queryKey: ['obsidian-notes', noteQuery, folderFilter, tagFilter],
    queryFn: () => {
      const p = new URLSearchParams()
      if (noteQuery.trim()) p.set('q', noteQuery.trim())
      if (folderFilter !== 'all') p.set('folder', folderFilter)
      if (tagFilter.trim()) p.set('tag', tagFilter.trim())
      return apiFetch(`/admin/api/obsidian/notes?${p.toString()}`)
    },
    enabled: connected && tab === 'notes',
  })

  const { data: sourcesListData } = useQuery<{ notes: NoteListItem[] }>({
    queryKey: ['obsidian-sources-list'],
    queryFn: () => apiFetch('/admin/api/obsidian/notes?folder=Sources&limit=100'),
    enabled: connected && tab === 'sources',
  })

  const { data: noteDetail } = useQuery<NoteDetail>({
    queryKey: ['obsidian-note', selectedNotePath],
    queryFn: () => apiFetch(`/admin/api/obsidian/note?path=${encodeURIComponent(selectedNotePath || '')}`),
    enabled: connected && Boolean(selectedNotePath),
  })

  const splitCsv = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

  const saveConfig = useMutation({
    mutationFn: (override?: Partial<ObsidianConfig>) =>
      apiFetch<ObsidianStatus>('/admin/api/obsidian/config', {
        method: 'POST',
        body: JSON.stringify({
          enabled: override?.enabled ?? autoInject,
          vault_path: override?.vault_path ?? vaultPath.trim(),
          include_folders: override?.include_folders ?? splitCsv(includeFolders),
          exclude_folders: override?.exclude_folders ?? splitCsv(excludeFolders),
          exclude_tags: override?.exclude_tags ?? splitCsv(excludeTags),
          max_injected_notes: override?.max_injected_notes ?? maxNotes,
          max_context_chars: override?.max_context_chars ?? maxChars,
          min_relevance_score: override?.min_relevance_score ?? minScore,
          save_memories_folder: override?.save_memories_folder ?? (saveFolder.trim() || 'Uni-Claude Notes'),
          ai_instructions: override?.ai_instructions ?? aiInstructions.trim(),
          compact_mode: override?.compact_mode ?? compactMode,
        }),
      }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['obsidian-status'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-graph'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-notes'] })
      if (res.connected) toast.success('Obsidian vault synced', `${res.stats.notes} notes indexed`)
      else toast.error('Vault folder not found')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const rescan = useMutation({
    mutationFn: () => apiFetch<ObsidianStatus>('/admin/api/obsidian/scan', { method: 'POST' }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['obsidian-status'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-graph'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-notes'] })
      toast.success('Vault re-indexed', `${res.stats.notes} notes · ${res.stats.links} links`)
    },
  })

  const syncBrain = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; imported_count: number; skipped_duplicates: number; status: ObsidianStatus }>(
        '/admin/api/obsidian/import-brain',
        { method: 'POST' },
      ),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['obsidian-status'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-graph'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-notes'] })
      toast.success(
        'Brain synced to vault',
        `${res.imported_count} new note(s) · ${res.skipped_duplicates} dupes skipped · ${res.status.stats.notes} total`,
      )
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const seedStarter = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; created: string[]; skipped: string[]; status: ObsidianStatus }>(
        '/admin/api/obsidian/seed',
        { method: 'POST' },
      ),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['obsidian-status'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-graph'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-notes'] })
      toast.success(
        'Starter notes synced',
        `${res.created.length} created · ${res.skipped.length} already present`,
      )
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const disconnectVault = useMutation({
    mutationFn: () =>
      apiFetch<ObsidianStatus>('/admin/api/obsidian/config', {
        method: 'POST',
        body: JSON.stringify({ vault_path: '', enabled: false }),
      }),
    onSuccess: () => {
      setVaultPath('')
      setAutoInject(false)
      setSelectedNotePath(null)
      void qc.invalidateQueries({ queryKey: ['obsidian-status'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-graph'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-notes'] })
      toast.success('Vault disconnected')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const runSearch = useMutation({
    mutationFn: () =>
      apiFetch<SearchResponse>('/admin/api/obsidian/search', {
        method: 'POST',
        body: JSON.stringify({ query: ragQuery, top_k: maxNotes }),
      }),
    onSuccess: (res) => setRagResult(res),
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const createNote = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; path: string; title: string }>('/admin/api/obsidian/note', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          content: newContent,
          folder: newFolder.trim() || saveFolder.trim() || 'Uni-Claude Notes',
          tags: splitCsv(newTags),
        }),
      }),
    onSuccess: (res) => {
      setNewNoteOpen(false)
      setNewTitle('')
      setNewContent('')
      setNewTags('')
      setSelectedNotePath(res.path)
      setTab('notes')
      void qc.invalidateQueries({ queryKey: ['obsidian-status'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-notes'] })
      void qc.invalidateQueries({ queryKey: ['obsidian-graph'] })
      toast.success('Note saved to vault', res.path)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const refreshVaultQueries = () => {
    void qc.invalidateQueries({ queryKey: ['obsidian-status'] })
    void qc.invalidateQueries({ queryKey: ['obsidian-notes'] })
    void qc.invalidateQueries({ queryKey: ['obsidian-sources-list'] })
    void qc.invalidateQueries({ queryKey: ['obsidian-graph'] })
  }

  const runResearch = useMutation({
    mutationFn: () =>
      apiFetch<SourceResult>('/admin/api/obsidian/sources/research', {
        method: 'POST',
        body: JSON.stringify({
          query: researchQuery.trim(),
          mode: researchMode,
          source_scope: sourceScope,
        }),
      }),
    onSuccess: (res) => {
      setLastSource(res)
      setResearchQuery('')
      setModeMenuOpen(false)
      refreshVaultQueries()
      const backlinks = res.wired_backlinks?.length ?? 0
      toast.success(
        researchMode === 'deep' ? 'Deep Research added' : 'Fast research added',
        `${res.title} (${backlinks} wired)`,
      )
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const addUrlSource = useMutation({
    mutationFn: () =>
      apiFetch<SourceResult>('/admin/api/obsidian/sources/url', {
        method: 'POST',
        body: JSON.stringify({ url: sourceUrl.trim(), summarize: sourceSummarize }),
      }),
    onSuccess: (res) => {
      setLastSource(res)
      setSourceUrl('')
      setSourcePanel('none')
      refreshVaultQueries()
      toast.success('Website source added', res.title)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const addTextSource = useMutation({
    mutationFn: (payload: { title?: string; content: string; kind: 'copied_text' | 'upload'; summarize?: boolean }) =>
      apiFetch<SourceResult>('/admin/api/obsidian/sources/text', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setLastSource(res)
      setCopiedTitle('')
      setCopiedBody('')
      setSourcePanel('none')
      refreshVaultQueries()
      toast.success('Source saved & wired', `${res.title} (${res.related?.length ?? 0} linked)`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    for (const file of Array.from(files)) {
      if (file.size > 512_000) {
        toast.error(`${file.name} is too large (max 512KB text)`)
        continue
      }
      const text = await file.text()
      const baseTitle = file.name.replace(/\.[^.]+$/, '')
      await addTextSource.mutateAsync({
        title: baseTitle,
        content: text,
        kind: 'upload',
        summarize: sourceSummarize,
      })
    }
  }

  const folderOptions = useMemo(
    () => [
      { value: 'all', label: 'All folders' },
      ...(status?.folders ?? []).map((f) => ({ value: f.folder, label: `${f.folder} (${f.count})` })),
    ],
    [status?.folders],
  )

  return (
    <div className="uc-page-enter space-y-6">
      {/* Unified Header + KPI strip */}
      <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
        <PageHeader
          embedded
          title="Obsidian Vault"
          description="Connect your local Obsidian knowledge base, explore its link graph, and auto-inject relevant notes into AI requests."
          actions={
            <>
              <SegmentedControl
                value={tab}
                onValueChange={setTab}
                options={[
                  { value: 'graph', label: 'Graph' },
                  { value: 'sources', label: 'Sources' },
                  { value: 'notes', label: 'Notes' },
                  { value: 'context', label: 'AI Context' },
                  { value: 'settings', label: 'Settings' },
                ]}
                ariaLabel="Obsidian sections"
              />
              {connected && (
                <>
                  <Button
                    variant={autoInject ? 'outline' : 'default'}
                    size="sm"
                    onClick={() => {
                      const next = !autoInject
                      setAutoInject(next)
                      saveConfig.mutate({ enabled: next })
                    }}
                    disabled={saveConfig.isPending}
                    className={cn(
                      autoInject && 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10',
                    )}
                    title={autoInject ? 'Disable Obsidian vault AI injection' : 'Enable Obsidian vault AI injection'}
                  >
                    <Power className="size-3.5" />
                    {autoInject ? 'Disable Vault' : 'Enable Vault'}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => syncBrain.mutate()}
                    disabled={syncBrain.isPending}
                    title="Import & sort new project notes from .gemini brain folders"
                  >
                    <Sparkles className={cn('size-3.5', syncBrain.isPending && 'animate-spin')} />
                    {syncBrain.isPending ? 'Syncing…' : 'Sync Brain'}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setNewNoteOpen(true)}>
                    <Plus className="size-3.5" /> New Note
                  </Button>
                  <Button size="sm" onClick={() => rescan.mutate()} disabled={rescan.isPending}>
                    <RefreshCw className={cn('size-3.5', rescan.isPending && 'animate-spin')} />
                    Re-index
                  </Button>
                </>
              )}
            </>
          }
        />

        <div className="grid grid-cols-2 divide-x divide-y divide-border/70 sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
          <div className="px-5 py-3.5">
            <div className="text-[11px] text-muted-foreground">Status</div>
            <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
              <span className={cn('size-2 rounded-full', connected ? 'bg-emerald-500' : 'bg-amber-500')} />
              {connected ? 'Connected' : 'Not linked'}
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] text-muted-foreground">Notes</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{status?.stats.notes ?? 0}</div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] text-muted-foreground">Wikilinks</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{status?.stats.links ?? 0}</div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] text-muted-foreground">Tags</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{status?.stats.tags ?? 0}</div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] text-muted-foreground">Words</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{formatCompactNumber(status?.stats.words ?? 0)}</div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] text-muted-foreground">AI Auto-Inject</div>
            <div className="mt-1 flex items-center gap-2">
              <Switch
                checked={autoInject}
                onCheckedChange={(checked) => {
                  setAutoInject(checked)
                  saveConfig.mutate({ enabled: checked })
                }}
              />
              <span className="text-xs font-medium">{autoInject ? 'On' : 'Off'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Empty / Connect Vault onboarding when disconnected and not on settings */}
      {!connected && tab !== 'settings' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FolderSearch className="size-4 text-primary" /> Connect an Obsidian Vault
            </CardTitle>
            <CardDescription>
              Pick an auto-detected local vault or enter any folder containing Markdown (`.md`) notes.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(status?.detected_vaults ?? []).length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Detected Obsidian Vaults</div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {status?.detected_vaults.map((v) => (
                    <button
                      key={v.path}
                      type="button"
                      onClick={() => {
                        setVaultPath(v.path)
                        saveConfig.mutate({ vault_path: v.path, enabled: true })
                      }}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 p-3.5 text-left transition-colors hover:border-primary/50 hover:bg-muted/40"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium">
                          <Folder className="size-4 text-primary" />
                          <span className="truncate">{v.name}</span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{v.path}</div>
                      </div>
                      <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Input
                value={vaultPath}
                onChange={(e) => setVaultPath(e.target.value)}
                placeholder="C:\Users\you\Documents\MyVault"
                className="min-w-[260px] flex-1 font-mono text-xs"
              />
              <Button disabled={!vaultPath.trim() || saveConfig.isPending} onClick={() => saveConfig.mutate({ vault_path: vaultPath.trim(), enabled: true })}>
                Connect Vault
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* GRAPH TAB */}
      {connected && tab === 'graph' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Network className="size-4 text-primary" /> Knowledge Graph
                </CardTitle>
                <CardDescription>
                  {graphData?.shown_notes ?? 0} of {graphData?.total_notes ?? 0} notes shown · Drag nodes, hover to trace links, click to read
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <GlassSelect value={folderFilter} onChange={setFolderFilter} options={folderOptions} className="w-44" />
                {tagFilter && (
                  <Button variant="ghost" size="sm" onClick={() => setTagFilter('')}>
                    #{tagFilter} ×
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <InteractiveGraph
                nodes={graphData?.nodes ?? []}
                edges={graphData?.edges ?? []}
                selectedId={selectedNotePath}
                onSelect={(id) => setSelectedNotePath(id)}
              />
              {(status?.top_tags ?? []).length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] text-muted-foreground">Filter by tag:</span>
                  {status?.top_tags.slice(0, 12).map((t) => (
                    <button
                      key={t.tag}
                      type="button"
                      onClick={() => setTagFilter((prev) => (prev === t.tag ? '' : t.tag))}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors',
                        tagFilter === t.tag
                          ? 'border-primary/60 bg-primary/15 text-foreground'
                          : 'border-border/70 text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Hash className="size-2.5" />
                      {t.tag}
                      <span className="opacity-60">{t.count}</span>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <BookOpen className="size-4 text-primary" />
                {noteDetail ? noteDetail.title : 'Note Inspector'}
              </CardTitle>
              <CardDescription className="truncate font-mono text-[11px]">
                {noteDetail ? noteDetail.path : 'Click any graph node to inspect'}
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-[480px] space-y-4 overflow-y-auto text-xs">
              {!noteDetail ? (
                <div className="py-12 text-center text-muted-foreground">
                  Select a node in the knowledge graph to preview its content, tags, outgoing links, and backlinks.
                </div>
              ) : (
                <>
                  {noteDetail.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {noteDetail.tags.map((t) => (
                        <Badge key={t} variant="secondary" className="text-[10px]">#{t}</Badge>
                      ))}
                    </div>
                  )}
                  <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
                    <MarkdownBlock content={noteDetail.content.slice(0, 2600)} />
                  </div>
                  {(noteDetail.links.length > 0 || noteDetail.backlinks.length > 0) && (
                    <div className="space-y-3 border-t border-border/60 pt-3">
                      {noteDetail.links.length > 0 && (
                        <div>
                          <div className="mb-1.5 flex items-center gap-1 font-medium text-muted-foreground">
                            <Link2 className="size-3" /> Outgoing ({noteDetail.links.length})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {noteDetail.links.map((l) => (
                              <button
                                key={l.label}
                                type="button"
                                disabled={!l.path}
                                onClick={() => l.path && setSelectedNotePath(l.path)}
                                className={cn(
                                  'rounded-md border px-2 py-0.5 text-[11px]',
                                  l.exists ? 'border-primary/40 hover:bg-primary/10' : 'border-border/50 opacity-50',
                                )}
                              >
                                [[{l.label}]]
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {noteDetail.backlinks.length > 0 && (
                        <div>
                          <div className="mb-1.5 font-medium text-muted-foreground">
                            Backlinks ({noteDetail.backlinks.length})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {noteDetail.backlinks.map((b) => (
                              <button
                                key={b.path}
                                type="button"
                                onClick={() => setSelectedNotePath(b.path)}
                                className="rounded-md border border-border/70 px-2 py-0.5 text-[11px] hover:border-primary/50"
                              >
                                {b.title}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* SOURCES / AI RESEARCH TAB (NotebookLM-style) */}
      {connected && tab === 'sources' && (
        <div className="space-y-4">
          <div
            data-glass-surface
            className="space-y-5 rounded-2xl border border-border p-6"
          >
            {/* Research Input Bar */}
            <div className="space-y-3 rounded-2xl border border-border/80 bg-black/30 p-3.5">
              <input
                type="text"
                value={researchQuery}
                onChange={(e) => setResearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && researchQuery.trim() && !runResearch.isPending) {
                    runResearch.mutate()
                  }
                }}
                placeholder="Ask AI to research a topic and add a linked source note…"
                className="w-full bg-transparent px-1.5 py-1 text-sm text-foreground outline-none placeholder:text-muted-foreground/75"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <GlassSelect
                    value={sourceScope}
                    onChange={(v) => setSourceScope(v as 'web' | 'vault')}
                    options={[
                      { value: 'web', label: 'Web' },
                      { value: 'vault', label: 'Vault + AI' },
                    ]}
                    className="w-32"
                  />
                  <div ref={modeMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setModeMenuOpen((o) => !o)}
                      className="flex h-9 items-center gap-1.5 rounded-full border border-border/80 bg-muted/40 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/70"
                    >
                      {researchMode === 'deep' ? (
                        <Atom className="size-3.5 text-primary" />
                      ) : (
                        <Sparkles className="size-3.5 text-primary" />
                      )}
                      <span>{researchMode === 'deep' ? 'Deep Research' : 'Fast research'}</span>
                      <ChevronDown className={cn('size-3.5 text-muted-foreground transition-transform', modeMenuOpen && 'rotate-180')} />
                    </button>
                    {modeMenuOpen && (
                      <div
                        className="absolute left-0 top-[calc(100%+8px)] z-30 w-64 rounded-2xl border border-border bg-popover/95 p-1.5 shadow-2xl backdrop-blur-xl"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setResearchMode('fast')
                            setModeMenuOpen(false)
                          }}
                          className={cn(
                            'flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors',
                            researchMode === 'fast' ? 'bg-muted/80 text-foreground' : 'hover:bg-muted/50 text-foreground/90',
                          )}
                        >
                          <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">Fast research</div>
                            <div className="text-[11px] text-muted-foreground">Great for quick results</div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResearchMode('deep')
                            setModeMenuOpen(false)
                          }}
                          className={cn(
                            'flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors',
                            researchMode === 'deep' ? 'bg-muted/80 text-foreground' : 'hover:bg-muted/50 text-foreground/90',
                          )}
                        >
                          <Atom className="mt-0.5 size-4 shrink-0 text-primary" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">Deep Research</div>
                            <div className="text-[11px] text-muted-foreground">In-depth report and results</div>
                          </div>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <Button
                  size="icon-sm"
                  disabled={!researchQuery.trim() || runResearch.isPending}
                  onClick={() => runResearch.mutate()}
                  aria-label="Run AI research"
                  className="rounded-full"
                >
                  {runResearch.isPending ? (
                    <RefreshCw className="size-3.5 animate-spin" />
                  ) : (
                    <ArrowRight className="size-3.5" />
                  )}
                </Button>
              </div>
            </div>

            {/* Live progress / error feedback */}
            {runResearch.isPending && (
              <div className="flex items-center gap-2.5 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs text-foreground">
                <RefreshCw className="size-3.5 shrink-0 animate-spin text-primary" />
                <span>
                  {researchMode === 'deep'
                    ? 'Running Deep Research & wiring note into vault graph…'
                    : 'Researching & wiring note into vault graph…'}
                </span>
              </div>
            )}
            {(runResearch.isError || addUrlSource.isError || addTextSource.isError) && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
                {((runResearch.error || addUrlSource.error || addTextSource.error) instanceof Error
                  ? (runResearch.error || addUrlSource.error || addTextSource.error)?.message
                  : String(runResearch.error || addUrlSource.error || addTextSource.error))}
              </div>
            )}

            {/* Quick-Add Source Pills */}
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button
                variant="outline"
                size="sm"
                className="rounded-full px-4"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="size-3.5" /> Upload files
              </Button>
              <Button
                variant={sourcePanel === 'url' ? 'default' : 'outline'}
                size="sm"
                className="rounded-full px-4"
                onClick={() => setSourcePanel((p) => (p === 'url' ? 'none' : 'url'))}
              >
                <Globe className="size-3.5" /> Websites
              </Button>
              <Button
                variant={sourcePanel === 'text' ? 'default' : 'outline'}
                size="sm"
                className="rounded-full px-4"
                onClick={() => setSourcePanel((p) => (p === 'text' ? 'none' : 'text'))}
              >
                <Clipboard className="size-3.5" /> Copied text
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".md,.txt,.json,.py,.ts,.tsx,.js,.jsx,.csv,.html,.log,.yaml,.yml,.toml"
                className="hidden"
                onChange={(e) => {
                  void handleFiles(e.target.files)
                  e.target.value = ''
                }}
              />
            </div>

            {/* Website URL Panel */}
            {sourcePanel === 'url' && (
              <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-4">
                <div className="flex flex-wrap gap-2">
                  <Input
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://docs.example.com/guide"
                    className="min-w-[240px] flex-1 font-mono text-xs"
                  />
                  <Button
                    disabled={!sourceUrl.trim() || addUrlSource.isPending}
                    onClick={() => addUrlSource.mutate()}
                  >
                    <Globe className="size-3.5" />
                    {addUrlSource.isPending ? 'Fetching…' : 'Add Website'}
                  </Button>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <Switch checked={sourceSummarize} onCheckedChange={setSourceSummarize} />
                  <span>Distill with AI into a concise, token-efficient note</span>
                </label>
              </div>
            )}

            {/* Copied Text Panel */}
            {sourcePanel === 'text' && (
              <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-4">
                <Input
                  value={copiedTitle}
                  onChange={(e) => setCopiedTitle(e.target.value)}
                  placeholder="Optional title (auto-generated if empty)"
                  className="text-xs"
                />
                <Textarea
                  value={copiedBody}
                  onChange={(e) => setCopiedBody(e.target.value)}
                  rows={5}
                  placeholder="Paste documentation, notes, code snippets, or research text…"
                  className="text-xs"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                    <Switch checked={sourceSummarize} onCheckedChange={setSourceSummarize} />
                    <span>Clean & summarize with AI</span>
                  </label>
                  <Button
                    disabled={!copiedBody.trim() || addTextSource.isPending}
                    onClick={() =>
                      addTextSource.mutate({
                        title: copiedTitle.trim() || undefined,
                        content: copiedBody,
                        kind: 'copied_text',
                        summarize: sourceSummarize,
                      })
                    }
                  >
                    <Save className="size-3.5" />
                    {addTextSource.isPending ? 'Saving…' : 'Add Source'}
                  </Button>
                </div>
              </div>
            )}

            {/* Drag-and-Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setDragActive(true)
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragActive(false)
                void handleFiles(e.dataTransfer.files)
              }}
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-6 py-10 text-center transition-colors',
                dragActive
                  ? 'border-primary bg-primary/10'
                  : 'border-border/80 bg-muted/10 hover:border-primary/50 hover:bg-muted/20',
              )}
            >
              <Upload className="size-5 text-muted-foreground" />
              <div className="text-xs font-medium text-foreground">
                Drag and drop your files to upload
              </div>
              <div className="text-[11px] text-muted-foreground">
                Supported: Markdown, TXT, JSON, Python, TS/JS, CSV, HTML, YAML, logs (auto-linked into your graph)
              </div>
            </div>

            {/* Live Vault Source Capacity Bar */}
            <div className="flex items-center gap-3 pt-1">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-foreground transition-[width] duration-500 ease-out"
                  style={{ width: `${Math.min(100, ((status?.stats.notes ?? 0) / 500) * 100)}%` }}
                />
              </div>
              <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                {status?.stats.notes ?? 0}/500
              </span>
            </div>
          </div>

          {/* Last Added Source Summary */}
          {lastSource && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <Check className="size-4 text-emerald-500" />
                      Added: {lastSource.title}
                    </CardTitle>
                    <CardDescription className="font-mono text-[11px]">{lastSource.path}</CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setTab('graph')}
                    >
                      <Network className="size-3.5" /> View in Graph
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedNotePath(lastSource.path)
                        setTab('notes')
                      }}
                    >
                      <BookOpen className="size-3.5" /> Inspect in Notes
                    </Button>
                  </div>
                </CardHeader>
                {((lastSource.related ?? []).length > 0 || (lastSource.wired_backlinks ?? []).length > 0) && (
                  <CardContent className="flex flex-wrap items-center gap-1.5 pt-0 text-xs">
                    <span className="mr-1 text-muted-foreground">
                      Bidirectionally wired ({lastSource.wired_backlinks?.length ?? lastSource.related?.length ?? 0}):
                    </span>
                    {Array.from(new Set([...(lastSource.wired_backlinks ?? []), ...(lastSource.related ?? [])])).map((rel) => (
                      <Badge key={rel} variant="secondary" className="text-[11px]">
                        [[{rel}]]
                      </Badge>
                    ))}
                  </CardContent>
                )}
              </Card>
            </motion.div>
          )}

          {/* Live list of sources already saved in Sources/ */}
          {(sourcesListData?.notes ?? []).length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <FileText className="size-4 text-primary" />
                  Sources in Vault ({sourcesListData?.notes.length ?? 0})
                </CardTitle>
                <CardDescription className="text-xs">
                  Click any source to inspect its synthesized note and wikilinks.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2 sm:grid-cols-2">
                {sourcesListData?.notes.map((n) => (
                  <button
                    key={n.path}
                    type="button"
                    onClick={() => {
                      setSelectedNotePath(n.path)
                      setTab('notes')
                    }}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/20 px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-foreground">{n.title}</div>
                      <div className="truncate font-mono text-[10px] text-muted-foreground">{n.path}</div>
                    </div>
                    <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
                  </button>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* NOTES EXPLORER TAB */}
      {connected && tab === 'notes' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <FileText className="size-4 text-primary" /> Notes ({notesData?.notes.length ?? 0})
                </CardTitle>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
                <Input
                  value={noteQuery}
                  onChange={(e) => setNoteQuery(e.target.value)}
                  placeholder="Search notes, tags, text…"
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <GlassSelect value={folderFilter} onChange={setFolderFilter} options={folderOptions} className="w-full" />
            </CardHeader>
            <CardContent className="max-h-[520px] space-y-1.5 overflow-y-auto">
              {(notesData?.notes ?? []).map((n) => (
                <button
                  key={n.path}
                  type="button"
                  onClick={() => setSelectedNotePath(n.path)}
                  className={cn(
                    'w-full rounded-xl border p-2.5 text-left transition-colors',
                    selectedNotePath === n.path
                      ? 'border-primary/60 bg-primary/10'
                      : 'border-border/60 bg-muted/15 hover:bg-muted/35',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium">{n.title}</span>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{n.word_count}w</span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{n.excerpt || n.path}</div>
                </button>
              ))}
              {(notesData?.notes ?? []).length === 0 && (
                <div className="py-8 text-center text-xs text-muted-foreground">No notes match this filter.</div>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-sm">{noteDetail?.title || 'Select a note'}</CardTitle>
              <CardDescription className="font-mono text-[11px]">
                {noteDetail?.path || 'Choose any note on the left to read its content and links.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-[560px] overflow-y-auto text-sm">
              {noteDetail ? (
                <MarkdownBlock content={noteDetail.content} />
              ) : (
                <div className="py-16 text-center text-xs text-muted-foreground">No note selected.</div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* AI CONTEXT PREVIEW TAB */}
      {connected && tab === 'context' && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Sparkles className="size-4 text-primary" /> Live AI Context Retrieval Tester
              </CardTitle>
              <CardDescription>
                Type any question or coding task to preview which Obsidian notes Uni-Claude will retrieve and inject into the prompt.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  value={ragQuery}
                  onChange={(e) => setRagQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && ragQuery.trim() && runSearch.mutate()}
                  placeholder="e.g. authentication architecture, deployment steps, API rate limits…"
                  className="min-w-[260px] flex-1"
                />
                <Button disabled={!ragQuery.trim() || runSearch.isPending} onClick={() => runSearch.mutate()}>
                  <Search className="size-3.5" />
                  {runSearch.isPending ? 'Searching…' : 'Preview Retrieval'}
                </Button>
              </div>
            </CardContent>
          </Card>

          {ragResult && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Matched Notes ({ragResult.hits.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {ragResult.hits.length === 0 ? (
                    <div className="py-8 text-center text-xs text-muted-foreground">
                      No notes scored above minimum relevance ({minScore.toFixed(1)}).
                    </div>
                  ) : (
                    ragResult.hits.map((h, i) => (
                      <motion.div
                        key={h.path}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, delay: i * 0.04 }}
                        className="rounded-xl border border-border/70 bg-muted/20 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold">{h.title}</span>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            score {h.score}
                          </Badge>
                        </div>
                        <div className="mt-1 text-[11px] text-muted-foreground">{h.excerpt}</div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {h.matched_terms.map((term) => (
                            <Badge key={term} variant="secondary" className="text-[10px]">{term}</Badge>
                          ))}
                        </div>
                      </motion.div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-sm">Injected Prompt Block</CardTitle>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ragResult.estimated_tokens != null && (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        ~{ragResult.estimated_tokens} tokens
                      </Badge>
                    )}
                    {ragResult.raw_chars_saved != null && ragResult.raw_chars_saved > 0 && (
                      <Badge variant="secondary" className="font-mono text-[10px] text-emerald-400">
                        saved {ragResult.raw_chars_saved} chars
                      </Badge>
                    )}
                    {ragResult.context_block && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          void navigator.clipboard.writeText(ragResult.context_block)
                          setCopiedCtx(true)
                          setTimeout(() => setCopiedCtx(false), 1500)
                          toast.success('Copied context block')
                        }}
                      >
                        {copiedCtx ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                        Copy
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  <pre className="max-h-[420px] overflow-auto rounded-xl border border-border/70 bg-black/30 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-foreground/90">
                    {ragResult.context_block || 'No context block would be injected for this query.'}
                  </pre>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* SETTINGS TAB */}
      {tab === 'settings' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Settings2 className="size-4 text-primary" /> Vault Connection & AI Customization
            </CardTitle>
            <CardDescription>
              Control which folders/tags are indexed, how aggressively notes are retrieved, and where new AI insights are saved.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {(status?.detected_vaults ?? []).length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Auto-detected vaults</div>
                <div className="flex flex-wrap gap-2">
                  {status?.detected_vaults.map((v) => (
                    <Button
                      key={v.path}
                      variant="outline"
                      size="sm"
                      onClick={() => setVaultPath(v.path)}
                    >
                      <Folder className="size-3.5" /> {v.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-medium">Vault Folder Path</label>
                <Input
                  value={vaultPath}
                  onChange={(e) => setVaultPath(e.target.value)}
                  placeholder="C:\Users\you\Documents\MyVault"
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium">Include Folders (optional, comma-separated)</label>
                <Input
                  value={includeFolders}
                  onChange={(e) => setIncludeFolders(e.target.value)}
                  placeholder="Projects, Engineering, Docs"
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium">Exclude Folders</label>
                <Input
                  value={excludeFolders}
                  onChange={(e) => setExcludeFolders(e.target.value)}
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium">Exclude Tags (never sent to AI)</label>
                <Input
                  value={excludeTags}
                  onChange={(e) => setExcludeTags(e.target.value)}
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium">Save AI Notes Folder</label>
                <Input
                  value={saveFolder}
                  onChange={(e) => setSaveFolder(e.target.value)}
                  className="text-xs"
                />
              </div>
            </div>

            <div className="grid gap-4 border-t border-border/70 pt-4 sm:grid-cols-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">Max Injected Notes</span>
                  <span className="font-mono text-muted-foreground">{maxNotes}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={8}
                  value={maxNotes}
                  onChange={(e) => setMaxNotes(Number(e.target.value))}
                  className="uc-slider w-full"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">Context Budget</span>
                  <span className="font-mono text-muted-foreground">{maxChars} chars</span>
                </div>
                <input
                  type="range"
                  min={500}
                  max={16000}
                  step={250}
                  value={maxChars}
                  onChange={(e) => setMaxChars(Number(e.target.value))}
                  className="uc-slider w-full"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium">Min Relevance</span>
                  <span className="font-mono text-muted-foreground">{minScore.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={8}
                  step={0.5}
                  value={minScore}
                  onChange={(e) => setMinScore(Number(e.target.value))}
                  className="uc-slider w-full"
                />
              </div>
            </div>

            <div className="space-y-2 border-t border-border/70 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium">AI Vault Instructions (sent with retrieved context)</label>
                <div className="flex flex-wrap gap-1.5">
                  {INSTRUCTION_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setAiInstructions(preset.text)}
                      className={cn(
                        'rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
                        aiInstructions.trim() === preset.text.trim()
                          ? 'border-primary/60 bg-primary/15 text-foreground'
                          : 'border-border/70 text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <Textarea
                value={aiInstructions}
                onChange={(e) => setAiInstructions(e.target.value)}
                rows={3}
                className="text-xs leading-relaxed"
                placeholder="Tell the AI how to use your Obsidian vault notes…"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-4">
              <div className="flex flex-wrap items-center gap-5">
                <div className="flex items-center gap-2.5 text-xs">
                  <Switch checked={autoInject} onCheckedChange={setAutoInject} />
                  <span>Auto-inject relevant Obsidian notes into AI requests</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs">
                  <Switch checked={compactMode} onCheckedChange={setCompactMode} />
                  <span>Compact token-saving extraction</span>
                </div>
              </div>
              <Button disabled={saveConfig.isPending} onClick={() => saveConfig.mutate()}>
                <Save className="size-3.5" />
                {saveConfig.isPending ? 'Saving…' : 'Save & Re-index'}
              </Button>
            </div>

            {connected && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={seedStarter.isPending}
                    onClick={() => seedStarter.mutate()}
                  >
                    <BookOpen className="size-3.5" />
                    {seedStarter.isPending ? 'Seeding…' : 'Seed Starter Notes'}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={syncBrain.isPending}
                    onClick={() => syncBrain.mutate()}
                  >
                    <Sparkles className={cn('size-3.5', syncBrain.isPending && 'animate-spin')} />
                    Sync Brain
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={rescan.isPending}
                    onClick={() => rescan.mutate()}
                  >
                    <RefreshCw className={cn('size-3.5', rescan.isPending && 'animate-spin')} />
                    Re-index
                  </Button>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={disconnectVault.isPending}
                  onClick={() => disconnectVault.mutate()}
                  className="border-destructive/40 text-destructive hover:bg-destructive/10"
                >
                  <Unlink className="size-3.5" />
                  Disconnect Vault
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* New Note Dialog */}
      <Dialog open={newNoteOpen} onOpenChange={setNewNoteOpen}>
        <DialogPopup className="max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl">
          <DialogTitle className="text-base font-semibold">Save Note to Obsidian Vault</DialogTitle>
          <div className="mt-4 space-y-3">
            <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Note title" />
            <div className="grid gap-2 sm:grid-cols-2">
              <Input value={newFolder} onChange={(e) => setNewFolder(e.target.value)} placeholder="Folder (e.g. Uni-Claude Notes)" className="text-xs" />
              <Input value={newTags} onChange={(e) => setNewTags(e.target.value)} placeholder="Tags (comma-separated)" className="text-xs" />
            </div>
            <Textarea
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              rows={8}
              placeholder="Write Markdown knowledge, architecture notes, or decisions…"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setNewNoteOpen(false)}>Cancel</Button>
              <Button size="sm" disabled={!newTitle.trim() || !newContent.trim() || createNote.isPending} onClick={() => createNote.mutate()}>
                <Save className="size-3.5" /> Save Note
              </Button>
            </div>
          </div>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
