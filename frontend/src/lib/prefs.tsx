import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type ColorMode = 'dark' | 'light' | 'system'
export type NamedTheme = 'carbon' | 'studio' | 'obsidian' | 'midnight' | 'arctic' | 'sepia'
export type AccentColor = 'mono' | 'emerald' | 'violet' | 'cyan' | 'amber' | 'rose'
export type DensityMode = 'compact' | 'comfortable' | 'spacious'
export type RadiusPreset = 'sharp' | 'rounded' | 'pill'
export type MotionPreset = 'smooth' | 'snappy' | 'off'
export type FluxFlow = 'up' | 'down' | 'left' | 'right'
export type GlassMode = 'off' | 'frosted' | 'liquid'

export interface UiPreferences {
  schemaVersion: number
  mode: ColorMode
  theme: NamedTheme
  accent: AccentColor
  density: DensityMode
  radius: RadiusPreset
  motion: MotionPreset
  fontScale: number
  highContrast: boolean
  glass: boolean
  glassMode: GlassMode
  glassBlur: number
  autoRefreshSec: number
  showQuotaPillInNav: boolean
  compactTables: boolean
  landingPage: string
  fluxEnabled: boolean
  fluxOpacity: number
  fluxSpeed: number
  fluxScale: number
  fluxTurbulence: number
  fluxGlow: number
  fluxFlow: FluxFlow
  fluxMouseInteraction: boolean
  fluxClickSwirl: boolean
}

export const DEFAULT_UI_PREFS: UiPreferences = {
  schemaVersion: 4,
  mode: 'dark',
  theme: 'carbon',
  accent: 'rose',
  density: 'comfortable',
  radius: 'rounded',
  motion: 'smooth',
  fontScale: 100,
  highContrast: false,
  glass: false,
  glassMode: 'off',
  glassBlur: 22,
  autoRefreshSec: 15,
  showQuotaPillInNav: true,
  compactTables: false,
  landingPage: '/models/chat',
  fluxEnabled: true,
  fluxOpacity: 0.6,
  fluxSpeed: 0.15,
  fluxScale: 1.6,
  fluxTurbulence: 0.8,
  fluxGlow: 2.0,
  fluxFlow: 'down',
  fluxMouseInteraction: false,
  fluxClickSwirl: false,
}

const STORAGE_KEY = 'uni-claude.ui-prefs'

function persistPrefs(prefs: UiPreferences) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore quota errors */
  }
}

function readPrefs(): UiPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_UI_PREFS
    const parsed = JSON.parse(raw) as Partial<UiPreferences>
    if (parsed.schemaVersion !== 4) {
      const migrated: UiPreferences = {
        ...DEFAULT_UI_PREFS,
        autoRefreshSec: parsed.autoRefreshSec ?? DEFAULT_UI_PREFS.autoRefreshSec,
        compactTables: parsed.compactTables ?? DEFAULT_UI_PREFS.compactTables,
        motion: parsed.motion ?? DEFAULT_UI_PREFS.motion,
        density: 'comfortable',
        radius: 'rounded',
        fontScale: parsed.fontScale ?? DEFAULT_UI_PREFS.fontScale,
        highContrast: false,
        glass: false,
        glassMode: 'off',
        showQuotaPillInNav: parsed.showQuotaPillInNav ?? DEFAULT_UI_PREFS.showQuotaPillInNav,
        landingPage: parsed.landingPage ?? DEFAULT_UI_PREFS.landingPage,
        schemaVersion: 4,
        theme: 'carbon',
        accent: 'rose',
        mode: 'dark',
        fluxEnabled: true,
        fluxOpacity: 0.6,
        fluxSpeed: 0.15,
        fluxScale: 1.6,
        fluxTurbulence: 0.8,
        fluxGlow: 2.0,
        fluxFlow: 'down',
        fluxMouseInteraction: false,
        fluxClickSwirl: false,
      }
      persistPrefs(migrated)
      return migrated
    }
    return { ...DEFAULT_UI_PREFS, ...parsed }
  } catch {
    return DEFAULT_UI_PREFS
  }
}

function applyPrefs(prefs: UiPreferences) {
  const root = document.documentElement
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  const isDark = prefs.mode === 'dark' || (prefs.mode === 'system' && prefersDark)
  root.classList.toggle('dark', isDark)
  root.dataset.theme = prefs.theme
  root.dataset.accent = prefs.accent
  root.dataset.density = prefs.density
  root.dataset.radius = prefs.radius
  root.dataset.motion = prefs.motion
  root.dataset.contrast = prefs.highContrast ? 'high' : 'normal'
  const gm: GlassMode = prefs.glassMode ?? (prefs.glass ? 'frosted' : 'off')
  root.dataset.glass = gm === 'off' ? 'off' : 'on'
  root.dataset.glassMode = gm
  root.style.setProperty('--uc-glass-blur', `${prefs.glassBlur ?? 22}px`)
  // Keep fontScale independent of density; density controls padding/spacing via CSS vars
  const scale = Math.min(120, Math.max(85, Number(prefs.fontScale) || 100))
  root.style.fontSize = `${((15 * scale) / 100).toFixed(2)}px`
}

interface PrefsContextValue {
  prefs: UiPreferences
  isDark: boolean
  updatePrefs: (patch: Partial<UiPreferences>) => void
  resetPrefs: () => void
}

const PrefsContext = createContext<PrefsContextValue | null>(null)

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<UiPreferences>(readPrefs)

  useEffect(() => {
    applyPrefs(prefs)
    persistPrefs(prefs)
  }, [prefs])

  useEffect(() => {
    if (prefs.mode !== 'system' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyPrefs(prefs)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [prefs])

  const value = useMemo<PrefsContextValue>(() => {
    const prefersDark =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    const isDark = prefs.mode === 'dark' || (prefs.mode === 'system' && prefersDark)
    return {
      prefs,
      isDark,
      updatePrefs: (patch) =>
        setPrefs((prev) => {
          const next: UiPreferences = { ...prev, ...patch, schemaVersion: 4 }
          applyPrefs(next)
          persistPrefs(next)
          return next
        }),
      resetPrefs: () => {
        applyPrefs(DEFAULT_UI_PREFS)
        persistPrefs(DEFAULT_UI_PREFS)
        setPrefs(DEFAULT_UI_PREFS)
      },
    }
  }, [prefs])

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>
}

export function usePrefs() {
  const ctx = useContext(PrefsContext)
  if (!ctx) throw new Error('usePrefs must be used inside PrefsProvider')
  return ctx
}
