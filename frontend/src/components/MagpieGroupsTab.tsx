import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Layers,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { GlassSelect } from '@/components/ui/glass-select'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type GroupStrategy = 'smart' | 'order' | 'rotate' | 'usage' | 'pace'
type TierTarget = 'default' | 'fable' | 'opus' | 'sonnet' | 'haiku' | 'all'

interface MagpieProfile {
  slug: string
  name: string
  description: string
  models: Record<string, string>
  disabled_providers: string[]
  fallback_models: string
}

interface MagpieGroup {
  slug: string
  ref: string
  name: string
  strategy: GroupStrategy
  strategy_description: string
  models: string[]
  description: string
}

const STRATEGIES: { value: GroupStrategy; label: string; desc: string }[] = [
  { value: 'smart', label: 'Smart', desc: 'Healthiest & lowest latency first' },
  { value: 'order', label: 'Order', desc: 'Strict fallback in listed order' },
  { value: 'rotate', label: 'Rotate', desc: 'Round-robin per turn' },
  { value: 'usage', label: 'Least used', desc: 'Balance quota across members' },
  { value: 'pace', label: 'Pace', desc: 'Preserve quota until reset' },
]

const TIER_TARGETS: { value: TierTarget; label: string }[] = [
  { value: 'default', label: 'Default' },
  { value: 'fable', label: 'Fable' },
  { value: 'opus', label: 'Opus' },
  { value: 'sonnet', label: 'Sonnet' },
  { value: 'haiku', label: 'Haiku' },
  { value: 'all', label: 'All Tiers' },
]

export function MagpieGroupsTab({ availableModels }: { availableModels: string[] }) {
  const qc = useQueryClient()

  // Profiles state
  const [profileName, setProfileName] = useState('')
  const [profileDesc, setProfileDesc] = useState('')

  // Group builder state
  const [groupName, setGroupName] = useState('')
  const [groupStrategy, setGroupStrategy] = useState<GroupStrategy>('smart')
  const [groupDesc, setGroupDesc] = useState('')
  const [groupMembers, setGroupMembers] = useState<string[]>([])
  const [modelSearch, setModelSearch] = useState('')
  const [targetBySlug, setTargetBySlug] = useState<Record<string, TierTarget>>({})

  const { data: profilesData } = useQuery<{ profiles: MagpieProfile[] }>({
    queryKey: ['magpie-profiles'],
    queryFn: () => apiFetch('/admin/api/magpie/profiles'),
  })

  const { data: groupsData } = useQuery<{ groups: MagpieGroup[] }>({
    queryKey: ['magpie-groups'],
    queryFn: () => apiFetch('/admin/api/magpie/groups'),
  })

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['magpie-profiles'] })
    void qc.invalidateQueries({ queryKey: ['magpie-groups'] })
    void qc.invalidateQueries({ queryKey: ['admin-config'] })
    void qc.invalidateQueries({ queryKey: ['admin-status'] })
    void qc.invalidateQueries({ queryKey: ['admin-models'] })
  }

  const saveProfile = useMutation({
    mutationFn: () =>
      apiFetch('/admin/api/magpie/profiles/save', {
        method: 'POST',
        body: JSON.stringify({ name: profileName.trim(), description: profileDesc.trim() }),
      }),
    onSuccess: () => {
      toast.success('Profile saved', profileName.trim())
      setProfileName('')
      setProfileDesc('')
      invalidateAll()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const useProfile = useMutation({
    mutationFn: (slug: string) =>
      apiFetch<{ name: string }>('/admin/api/magpie/profiles/use', {
        method: 'POST',
        body: JSON.stringify({ slug }),
      }),
    onSuccess: (res) => {
      toast.success('Profile activated', res.name)
      invalidateAll()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const deleteProfile = useMutation({
    mutationFn: (slug: string) =>
      apiFetch(`/admin/api/magpie/profiles/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Profile deleted')
      invalidateAll()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const saveGroup = useMutation({
    mutationFn: () =>
      apiFetch<{ ref: string }>('/admin/api/magpie/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: groupName.trim(),
          strategy: groupStrategy,
          models: groupMembers,
          description: groupDesc.trim(),
        }),
      }),
    onSuccess: (res) => {
      toast.success('Routing group saved', res.ref)
      setGroupName('')
      setGroupDesc('')
      setGroupMembers([])
      invalidateAll()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const deleteGroup = useMutation({
    mutationFn: (slug: string) =>
      apiFetch(`/admin/api/magpie/groups/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Routing group deleted')
      invalidateAll()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const activateGroup = useMutation({
    mutationFn: ({ slug, target }: { slug: string; target: TierTarget }) =>
      apiFetch<{ primary_model: string; target: string }>(
        `/admin/api/magpie/groups/${encodeURIComponent(slug)}/activate`,
        {
          method: 'POST',
          body: JSON.stringify({ target }),
        },
      ),
    onSuccess: (res) => {
      toast.success('Group applied', `${res.target} -> ${res.primary_model}`)
      invalidateAll()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase()
    const picked = new Set(groupMembers)
    return availableModels
      .filter((m) => !picked.has(m))
      .filter((m) => (!q ? true : m.toLowerCase().includes(q)))
      .slice(0, 24)
  }, [availableModels, groupMembers, modelSearch])

  const moveMember = (index: number, delta: -1 | 1) => {
    const next = index + delta
    if (next < 0 || next >= groupMembers.length) return
    setGroupMembers((prev) => {
      const copy = [...prev]
      const [item] = copy.splice(index, 1)
      copy.splice(next, 0, item)
      return copy
    })
  }

  return (
    <div className="space-y-6">
      {/* Profiles: save & switch entire setup in one click */}
      <Card>
        <CardHeader className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Bookmark className="size-4 text-primary" /> Profiles
          </CardTitle>
          <CardDescription className="text-xs">
            Snapshot your active model tiers, fallbacks, and paused providers to switch setups in one click.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="Profile name (e.g. Work, Free Max, Deep Coding)"
              className="min-w-52 flex-1"
            />
            <Input
              value={profileDesc}
              onChange={(e) => setProfileDesc(e.target.value)}
              placeholder="Optional note"
              className="min-w-44 flex-1"
            />
            <Button
              size="sm"
              disabled={!profileName.trim() || saveProfile.isPending}
              onClick={() => saveProfile.mutate()}
            >
              <Plus className="size-3.5" /> Save Snapshot
            </Button>
          </div>

          {(profilesData?.profiles ?? []).length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {profilesData?.profiles.map((pf) => (
                <div
                  key={pf.slug}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-border/75 bg-muted/20 p-3.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{pf.name}</div>
                    {pf.description && (
                      <div className="truncate text-[11px] text-muted-foreground">{pf.description}</div>
                    )}
                    <div className="mt-1.5 font-mono text-[10px] text-muted-foreground truncate">
                      {pf.models?.MODEL || 'default'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="xs"
                      className="flex-1"
                      disabled={useProfile.isPending}
                      onClick={() => useProfile.mutate(pf.slug)}
                    >
                      <Play className="size-3" /> Switch
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label={`Delete ${pf.name}`}
                      onClick={() => deleteProfile.mutate(pf.slug)}
                    >
                      <Trash2 className="size-3 text-muted-foreground" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Routing Groups builder */}
      <Card>
        <CardHeader className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Layers className="size-4 text-primary" /> Routing Groups
          </CardTitle>
          <CardDescription className="text-xs">
            Pool multiple models behind one named group with Magpie failover strategies, then apply to any tier.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <Input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Group name (e.g. Opus Anywhere)"
            />
            <Input
              value={groupDesc}
              onChange={(e) => setGroupDesc(e.target.value)}
              placeholder="Optional description"
            />
            <GlassSelect
              value={groupStrategy}
              onChange={(v) => setGroupStrategy(v as GroupStrategy)}
              options={STRATEGIES.map((s) => ({ value: s.value, label: `${s.label} — ${s.desc}` }))}
              className="w-full"
            />
          </div>

          {/* Selected ordered members */}
          {groupMembers.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-border/70 bg-black/20 p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Ordered members ({groupMembers.length}) — first is primary, rest are failover chain
              </div>
              <div className="flex flex-col gap-1.5">
                {groupMembers.map((m, idx) => (
                  <div
                    key={m}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {idx === 0 ? 'Primary' : `#${idx + 1}`}
                      </Badge>
                      <span className="truncate font-mono">{m}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button size="icon-xs" variant="ghost" disabled={idx === 0} onClick={() => moveMember(idx, -1)}>
                        <ArrowUp className="size-3" />
                      </Button>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        disabled={idx === groupMembers.length - 1}
                        onClick={() => moveMember(idx, 1)}
                      >
                        <ArrowDown className="size-3" />
                      </Button>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => setGroupMembers((prev) => prev.filter((x) => x !== m))}
                      >
                        <X className="size-3" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live model picker */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                placeholder="Search live provider/model to add to this group…"
                className="pl-8 text-xs"
              />
            </div>
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-border/60 bg-muted/10 p-2.5">
              {filteredModels.length === 0 ? (
                <span className="text-xs text-muted-foreground">No matching available models.</span>
              ) : (
                filteredModels.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setGroupMembers((prev) => [...prev, m])}
                    className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 px-2.5 py-1 font-mono text-[11px] text-foreground/90 transition-colors hover:border-primary/50 hover:bg-primary/15"
                  >
                    <Plus className="size-3 text-primary" />
                    {m}
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              disabled={!groupName.trim() || groupMembers.length === 0 || saveGroup.isPending}
              onClick={() => saveGroup.mutate()}
            >
              <Layers className="size-3.5" /> Save Routing Group
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Saved groups list */}
      {(groupsData?.groups ?? []).length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {groupsData?.groups.map((g) => {
            const target = targetBySlug[g.slug] ?? 'default'
            return (
              <Card key={g.slug} size="sm">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <span className="truncate">{g.name}</span>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {g.strategy}
                        </Badge>
                      </CardTitle>
                      <CardDescription className="font-mono text-[11px]">{g.ref}</CardDescription>
                    </div>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Delete ${g.name}`}
                      onClick={() => deleteGroup.mutate(g.slug)}
                    >
                      <Trash2 className="size-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 pt-0">
                  <div className="flex flex-wrap gap-1">
                    {g.models.map((m, idx) => (
                      <Badge
                        key={m}
                        variant={idx === 0 ? 'default' : 'secondary'}
                        className={cn('font-mono text-[10px]', idx === 0 && 'bg-primary text-primary-foreground')}
                      >
                        {m}
                      </Badge>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <GlassSelect
                      value={target}
                      onChange={(v) =>
                        setTargetBySlug((prev) => ({ ...prev, [g.slug]: v as TierTarget }))
                      }
                      options={TIER_TARGETS.map((t) => ({ value: t.value, label: t.label }))}
                      className="w-32"
                    />
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={activateGroup.isPending}
                      onClick={() => activateGroup.mutate({ slug: g.slug, target })}
                    >
                      <Play className="size-3.5" /> Apply to {TIER_TARGETS.find((t) => t.value === target)?.label}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
