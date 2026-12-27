import React, { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

export type SwipeToastCloseReason = 'timeout' | 'swipe' | 'action' | 'close' | 'escape' | 'programmatic'
export type SwipeToastFuse = 'bottom' | 'top' | 'none'

export interface SwipeToastProps {
  title?: ReactNode
  description?: ReactNode
  icon?: ReactNode
  actionLabel?: ReactNode
  onAction?: () => void
  open?: boolean
  onClose?: (reason: SwipeToastCloseReason) => void
  background?: string
  color?: string
  fuseColor?: string
  width?: number
  radius?: number
  swipeDistance?: number
  duration?: number
  fuse?: SwipeToastFuse
  pauseOnHover?: boolean
  closeButton?: boolean
  inline?: boolean
  dismissible?: boolean
  className?: string
}

const FLICK_PX_PER_MS = 0.28
const DEAD_ZONE = 3
const RESIST_PX = 22
const EXIT_MS = 220

const rubberband = (over: number, dim: number, c = 0.55) =>
  (over * dim * c) / (dim + c * Math.abs(over))

export const SwipeToast: React.FC<SwipeToastProps> = ({
  title,
  description = '',
  icon,
  actionLabel = '',
  onAction,
  open = true,
  onClose,
  background = 'color-mix(in oklab, var(--popover) 84%, transparent)',
  color = 'var(--popover-foreground)',
  fuseColor = 'var(--primary)',
  width = 364,
  radius = 14,
  swipeDistance = 40,
  duration = 4000,
  fuse = 'bottom',
  pauseOnHover = true,
  closeButton = true,
  inline = false,
  dismissible = true,
  className = '',
}) => {
  const [closing, setClosing] = useState(false)
  const [dragY, setDragY] = useState(0)
  const [swiping, setSwiping] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const fuseRef = useRef<HTMLElement>(null)
  const animRef = useRef<Animation | null>(null)
  const flagsRef = useRef({ hover: false, interacting: false, focus: false, hidden: false })
  const dragRef = useRef<{
    id: number
    startY: number
    grab: number | null
    hist: Array<[number, number]>
  } | null>(null)
  const closedRef = useRef(false)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const syncFuse = () => {
    const a = animRef.current
    if (!a) return
    const f = flagsRef.current
    if (f.hover || f.interacting || f.focus || f.hidden) a.pause()
    else if (a.playState === 'paused') a.play()
  }

  const triggerClose = (reason: SwipeToastCloseReason) => {
    if (closedRef.current) return
    closedRef.current = true
    animRef.current?.pause()
    setClosing(true)
    window.setTimeout(() => onCloseRef.current?.(reason), EXIT_MS)
  }

  useEffect(() => {
    if (!open) triggerClose('programmatic')
  }, [open])

  useEffect(() => {
    if (duration <= 0 || !fuseRef.current || closing) return undefined
    animRef.current?.cancel()
    const a = fuseRef.current.animate(
      [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
      { duration, easing: 'linear', fill: 'forwards' },
    )
    a.onfinish = () => triggerClose('timeout')
    animRef.current = a
    syncFuse()
    return () => {
      a.onfinish = null
      a.cancel()
    }
  }, [duration, closing])

  useEffect(() => {
    const onVisibility = () => {
      flagsRef.current.hidden = document.hidden
      syncFuse()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dismissible || e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    try {
      cardRef.current?.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    dragRef.current = { id: e.pointerId, startY: e.clientY, grab: null, hist: [[performance.now(), dragY]] }
    flagsRef.current.interacting = true
    syncFuse()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    if (d.grab === null) {
      if (Math.abs(e.clientY - d.startY) < DEAD_ZONE) return
      d.grab = e.clientY - dragY
      setSwiping(true)
    }
    const raw = e.clientY - d.grab
    const next = raw >= 0 ? raw : rubberband(raw, RESIST_PX)
    setDragY(next)
    d.hist.push([performance.now(), next])
    if (d.hist.length > 4) d.hist.shift()
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.id !== e.pointerId) return
    dragRef.current = null
    setSwiping(false)
    flagsRef.current.interacting = false
    try {
      cardRef.current?.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    let v = 0
    if (d.hist.length >= 2) {
      const [t0, y0] = d.hist[0]
      const [t1, y1] = d.hist[d.hist.length - 1]
      if (performance.now() - t1 <= 120) v = (y1 - y0) / Math.max(1, t1 - t0)
    }
    if (e.type === 'pointerup' && dragY > 0 && (v > FLICK_PX_PER_MS || dragY >= swipeDistance)) {
      setDragY(dragY + (cardRef.current?.offsetHeight ?? 64))
      triggerClose('swipe')
      return
    }
    setDragY(0)
    syncFuse()
  }

  return (
    <div
      className={cn(
        'pointer-events-auto w-[min(var(--st-w),calc(100vw-32px))] text-[13px] leading-normal transition-all duration-200 ease-out',
        !inline && 'fixed right-6 bottom-6 z-[9999]',
        closing ? 'translate-y-4 scale-95 opacity-0' : 'translate-y-0 opacity-100 animate-in fade-in slide-in-from-bottom-3',
        className,
      )}
      style={
        {
          '--st-bg': background,
          '--st-ink': color,
          '--st-fuse': fuseColor,
          '--st-w': `${width}px`,
          '--st-radius': `${radius}px`,
        } as CSSProperties
      }
    >
      <div
        ref={cardRef}
        data-glass-surface
        role="status"
        aria-live="polite"
        aria-atomic="true"
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerEnter={(e) => {
          if (pauseOnHover && e.pointerType === 'mouse') {
            flagsRef.current.hover = true
            syncFuse()
          }
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') {
            flagsRef.current.hover = false
            syncFuse()
          }
        }}
        onFocus={() => {
          flagsRef.current.focus = true
          syncFuse()
        }}
        onBlur={() => {
          flagsRef.current.focus = false
          syncFuse()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && dismissible) {
            e.stopPropagation()
            triggerClose('escape')
          }
        }}
        style={{
          background: 'var(--st-bg)',
          color: 'var(--st-ink)',
          borderRadius: 'var(--st-radius)',
          transform: `translateY(${dragY}px)`,
          transition: swiping ? 'none' : 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1)',
        }}
        className={cn(
          'relative flex items-center gap-3 overflow-hidden border border-border px-3.5 py-3 shadow-2xl select-none outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
          dismissible ? (swiping ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default',
        )}
      >
        {icon && (
          <span
            aria-hidden="true"
            className="inline-grid size-8 shrink-0 place-items-center rounded-lg"
            style={{
              background: 'color-mix(in srgb, var(--st-fuse) 14%, transparent)',
              color: 'var(--st-fuse)',
            }}
          >
            {icon}
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 break-words">
          <span className="font-semibold leading-snug tracking-[-0.01em]">{title}</span>
          {description && (
            <span className="text-xs leading-snug text-muted-foreground">{description}</span>
          )}
        </span>
        {actionLabel && (
          <button
            type="button"
            onClick={() => {
              onAction?.()
              triggerClose('action')
            }}
            className="h-7 shrink-0 rounded-lg bg-foreground px-2.5 text-xs font-medium text-background transition-opacity hover:opacity-90 active:scale-95"
          >
            {actionLabel}
          </button>
        )}
        {closeButton && (
          <button
            type="button"
            aria-label="Close notification"
            onClick={() => triggerClose('close')}
            className="grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
        {duration > 0 && fuse !== 'none' && (
          <i
            ref={fuseRef}
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute right-0 left-0 h-[2.5px] origin-left',
              fuse === 'top' ? 'top-0' : 'bottom-0',
            )}
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--st-fuse) 55%, transparent) 12%, var(--st-fuse) 40%, var(--st-fuse) 65%, color-mix(in srgb, var(--st-fuse) 55%, transparent) 88%, transparent 100%)',
            }}
          />
        )}
      </div>
    </div>
  )
}

export default SwipeToast
