import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface GlassSelectOption {
  value: string
  label: string
  hint?: string
}

interface MenuCoords {
  top: number
  left: number
  width: number
  maxHeight: number
}

export function GlassSelect({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  searchable = false,
  className,
  align = 'left',
}: {
  value: string
  onChange: (value: string) => void
  options: GlassSelectOption[]
  placeholder?: string
  searchable?: boolean
  className?: string
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [coords, setCoords] = useState<MenuCoords | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)

  const selected = useMemo(
    () => options.find((o) => o.value === value),
    [options, value],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.hint || '').toLowerCase().includes(q),
    )
  }, [options, query])

  const updateCoords = () => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const desiredWidth = searchable ? Math.max(rect.width, 288) : rect.width
    const clampedWidth = Math.min(desiredWidth, window.innerWidth - 24)
    const spaceBelow = window.innerHeight - rect.bottom - 12
    const spaceAbove = rect.top - 12
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow
    const maxHeight = Math.max(160, Math.min(280, openUp ? spaceAbove - 44 : spaceBelow - 44))
    const rawLeft = align === 'right' ? rect.right - clampedWidth : rect.left
    const left = Math.max(12, Math.min(rawLeft, window.innerWidth - clampedWidth - 12))
    const top = openUp ? Math.max(12, rect.top - 6) : rect.bottom + 6
    setCoords({ top, left, width: clampedWidth, maxHeight })
  }

  useLayoutEffect(() => {
    if (!open) return
    updateCoords()
  }, [open, align, searchable])

  useEffect(() => {
    if (!open) {
      setQuery('')
      setCoords(null)
      return
    }
    if (searchable) {
      window.setTimeout(() => searchRef.current?.focus(), 20)
    }
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (triggerRef.current?.contains(target)) return
      if (menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    const onScrollOrResize = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return
      updateCoords()
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [open, searchable])

  const openUp = coords != null && triggerRef.current != null && coords.top < triggerRef.current.getBoundingClientRect().top

  return (
    <div className={cn('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-xl border border-border bg-card/80 px-3 text-left text-xs font-medium text-foreground transition-colors hover:border-foreground/25 hover:bg-card focus-visible:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30',
          open && 'border-primary/60',
        )}
      >
        <span className={cn('truncate', !selected && 'text-muted-foreground')}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150',
            open && 'rotate-180',
          )}
        />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: openUp ? 'translateY(-100%)' : undefined,
              zIndex: 99999,
            }}
            className="overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-[0_18px_48px_rgba(0,0,0,0.55)] ring-1 ring-white/10"
          >
            {searchable && (
              <div className="flex items-center gap-2 border-b border-border/80 bg-popover px-3 py-2.5">
                <Search className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search…"
                  className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
                />
              </div>
            )}
            <div className="overflow-y-auto p-1.5" style={{ maxHeight: coords.maxHeight }}>
              {filtered.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-muted-foreground">No matches</div>
              ) : (
                filtered.map((opt) => {
                  const isSelected = opt.value === value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onChange(opt.value)
                        setOpen(false)
                      }}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                        isSelected
                          ? 'bg-primary/15 font-semibold text-foreground'
                          : 'text-foreground/90 hover:bg-muted/80',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono">{opt.label}</div>
                        {opt.hint && (
                          <div className="truncate text-[10px] text-muted-foreground">{opt.hint}</div>
                        )}
                      </div>
                      {isSelected && <Check className="size-3.5 shrink-0 text-primary" />}
                    </button>
                  )
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
