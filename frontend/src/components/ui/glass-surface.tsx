'use client'

import { useId, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type GlassSurfaceChannel = 'R' | 'G' | 'B'

export interface GlassSurfaceProps {
  children?: ReactNode
  borderRadius?: number
  borderWidth?: number
  brightness?: number
  opacity?: number
  blur?: number
  displace?: number
  backgroundOpacity?: number
  saturation?: number
  distortionScale?: number
  redOffset?: number
  greenOffset?: number
  blueOffset?: number
  xChannel?: GlassSurfaceChannel
  yChannel?: GlassSurfaceChannel
  mixBlendMode?: CSSProperties['mixBlendMode']
  refraction?: boolean
  className?: string
  style?: CSSProperties
}

export function GlassRefractionDefs({
  id = 'uc-glass-refract',
  borderRadius = 20,
  borderWidth = 0.07,
  brightness = 50,
  opacity = 0.93,
  blur = 11,
  displace = 0.7,
  distortionScale = -140,
  redOffset = 0,
  greenOffset = 8,
  blueOffset = 16,
  xChannel = 'R',
  yChannel = 'G',
  mixBlendMode = 'difference',
}: Omit<GlassSurfaceProps, 'children' | 'className' | 'style' | 'refraction'> & { id?: string }) {
  const uid = useId().replace(/:/g, '-')
  const redGradId = `uc-rg-${uid}`
  const blueGradId = `uc-bg-${uid}`
  const softId = `uc-sf-${uid}`
  const w = 400
  const h = 200
  const edge = Math.min(w, h) * (borderWidth * 0.5)
  const mapSvg = `
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="${redGradId}" x1="100%" y1="0%" x2="0%" y2="0%">
          <stop offset="0%" stop-color="#0000"/>
          <stop offset="100%" stop-color="red"/>
        </linearGradient>
        <linearGradient id="${blueGradId}" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#0000"/>
          <stop offset="100%" stop-color="blue"/>
        </linearGradient>
        <filter id="${softId}" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB">
          <feGaussianBlur stdDeviation="${blur}" />
        </filter>
      </defs>
      <rect x="0" y="0" width="${w}" height="${h}" fill="black" />
      <rect x="0" y="0" width="${w}" height="${h}" rx="${borderRadius}" fill="url(#${redGradId})" />
      <rect x="0" y="0" width="${w}" height="${h}" rx="${borderRadius}" fill="url(#${blueGradId})" style="mix-blend-mode:${mixBlendMode}" />
      <rect x="${edge}" y="${edge}" width="${w - edge * 2}" height="${h - edge * 2}" rx="${borderRadius}" fill="hsl(0 0% ${brightness}% / ${opacity})" filter="url(#${softId})" />
    </svg>
  `.trim()
  const href = `data:image/svg+xml,${encodeURIComponent(mapSvg)}`

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 h-0 w-0 opacity-0"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <filter id={id} colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
          <feImage href={href} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={distortionScale + redOffset}
            xChannelSelector={xChannel}
            yChannelSelector={yChannel}
            result="dispRed"
          />
          <feColorMatrix
            in="dispRed"
            type="matrix"
            values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="red"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={distortionScale + greenOffset}
            xChannelSelector={xChannel}
            yChannelSelector={yChannel}
            result="dispGreen"
          />
          <feColorMatrix
            in="dispGreen"
            type="matrix"
            values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="green"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale={distortionScale + blueOffset}
            xChannelSelector={xChannel}
            yChannelSelector={yChannel}
            result="dispBlue"
          />
          <feColorMatrix
            in="dispBlue"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
            result="blue"
          />
          <feBlend in="red" in2="green" mode="screen" result="rg" />
          <feBlend in="rg" in2="blue" mode="screen" result="output" />
          <feGaussianBlur in="output" stdDeviation={displace} />
        </filter>
      </defs>
    </svg>
  )
}

export function GlassSurface({
  children,
  borderRadius = 20,
  refraction = true,
  saturation = 1.4,
  className = '',
  style = {},
}: GlassSurfaceProps) {
  return (
    <div
      data-glass-surface
      className={cn(
        'relative overflow-hidden transition-all duration-200',
        className,
      )}
      style={{
        borderRadius: `${borderRadius}px`,
        ...(refraction
          ? { backdropFilter: `url(#uc-glass-refract) saturate(${saturation})` }
          : undefined),
        ...style,
      }}
    >
      {children}
    </div>
  )
}

export default GlassSurface
