import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import bash from 'highlight.js/lib/languages/bash'
import json from 'highlight.js/lib/languages/json'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import sql from 'highlight.js/lib/languages/sql'
import yaml from 'highlight.js/lib/languages/yaml'
import csharp from 'highlight.js/lib/languages/csharp'
import cpp from 'highlight.js/lib/languages/cpp'
import { AlertCircle, AlertTriangle, Check, CheckCircle2, Copy, Info } from 'lucide-react'
import { SwipeToast } from '@/components/ui/swipe-toast'
import { cn } from '@/lib/utils'
import { copyText } from '@/lib/api'
import { dismissToast, subscribeToasts, toast, type ToastItem } from '@/lib/toast'

hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('js', javascript)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('ts', typescript)
hljs.registerLanguage('tsx', typescript)
hljs.registerLanguage('jsx', javascript)
hljs.registerLanguage('python', python)
hljs.registerLanguage('py', python)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('sh', bash)
hljs.registerLanguage('shell', bash)
hljs.registerLanguage('powershell', bash)
hljs.registerLanguage('json', json)
hljs.registerLanguage('css', css)
hljs.registerLanguage('html', xml)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('yaml', yaml)
hljs.registerLanguage('yml', yaml)
hljs.registerLanguage('csharp', csharp)
hljs.registerLanguage('cs', csharp)
hljs.registerLanguage('cpp', cpp)

export function PageHeader({
  title,
  description,
  actions,
  embedded = false,
}: {
  title: string
  description?: string
  actions?: ReactNode
  divider?: boolean
  embedded?: boolean
}) {
  return (
    <div
      {...(embedded ? {} : { 'data-glass-surface': '' })}
      className={cn(
        'flex flex-wrap items-end justify-between gap-4 px-6 py-5 md:flex-nowrap',
        !embedded && 'mb-6 rounded-2xl border border-border bg-card/60',
      )}
    >
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ComponentType<{ className?: string }>
  title: string
  description?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div data-glass-surface className={cn('rounded-2xl border border-dashed bg-card/50 p-8 text-center', className)}>
      {Icon && <Icon className="mx-auto mb-3 size-6 text-muted-foreground/60" />}
      <p className="text-sm font-medium">{title}</p>
      {description && <div className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{description}</div>}
      {action && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  )
}

export function CopyButton({
  text,
  className,
  label = 'Copy',
}: {
  text: string
  className?: string
  label?: string
}) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      onClick={() => {
        void copyText(text).then((ok) => {
          if (!ok) {
            toast.error('Clipboard copy failed')
            return
          }
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1400)
        })
      }}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md border bg-background/80 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
        className,
      )}
    >
      {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
    </button>
  )
}

export function FloatingBar({ show, children }: { show: boolean; children: ReactNode }) {
  if (!show) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-6">
      <div className="pointer-events-auto flex items-center gap-3 rounded-full border bg-card/95 px-4 py-2 shadow-xl backdrop-blur">
        {children}
      </div>
    </div>
  )
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([])
  useEffect(() => subscribeToasts(setItems), [])
  if (items.length === 0) return null
  return (
    <div className="pointer-events-none fixed right-5 bottom-5 z-50 flex flex-col items-end gap-2.5">
      {items.map((item) => {
        const fuseColor =
          item.variant === 'success'
            ? '#10b981'
            : item.variant === 'error'
              ? '#f43f5e'
              : item.variant === 'warning'
                ? '#f59e0b'
                : 'var(--primary)'
        const Icon =
          item.variant === 'success'
            ? CheckCircle2
            : item.variant === 'error'
              ? AlertCircle
              : item.variant === 'warning'
                ? AlertTriangle
                : Info
        return (
          <SwipeToast
            key={item.id}
            inline
            title={item.message}
            description={item.description}
            icon={<Icon className="size-4" />}
            fuseColor={fuseColor}
            duration={item.duration}
            fuse="bottom"
            pauseOnHover
            closeButton
            dismissible
            onClose={() => dismissToast(item.id)}
          />
        )
      })}
    </div>
  )
}

const PROVIDER_COLORS: Record<string, string> = {
  anthropic: '#d97757',
  openai: '#10a37f',
  gemini: '#4285f4',
  google: '#4285f4',
  groq: '#f55036',
  nvidia_nim: '#76b900',
  openrouter: '#6366f1',
  deepseek: '#4d6bfe',
  mistral: '#fa520f',
  xai: '#9ca3af',
  perplexity: '#20808d',
  cerebras: '#f97316',
  together: '#2563eb',
  fireworks: '#8b5cf6',
  ollama: '#64748b',
  lmstudio: '#14b8a6',
  vllm: '#3b82f6',
  github_models: '#6e7681',
  cloudflare: '#f38020',
  cohere: '#39594d',
  sambanova: '#e11d48',
  huggingface: '#ffbe0b',
}

export function providerColor(providerId: string): string {
  const key = (providerId || '').toLowerCase()
  if (PROVIDER_COLORS[key]) return PROVIDER_COLORS[key]
  let hash = 0
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0
  const hue = Math.abs(hash) % 360
  return `hsl(${hue}, 62%, 55%)`
}

const PROVIDER_LOGO_FILES: Record<string, string> = {
  nvidia_nim: 'nvidia-color.svg',
  open_router: 'openrouter.svg',
  cline_pass: 'cline.svg',
  openai_api: 'openai.svg',
  github_copilot: 'githubcopilot.svg',
  github_models: 'githubcopilot.svg',
  alibaba_cloud: 'alibabacloud-color.svg',
  qwencloud: 'qwen-color.svg',
  qwencloud_coding: 'qwen-color.svg',
  together: 'together-color.svg',
  deepinfra: 'deepinfra-color.svg',
  siliconflow: 'siliconcloud-color.svg',
  chutes: 'chutes.png',
  featherless: 'featherless-color.svg',
  agnes: 'agnesai.svg',
  wandb: 'wandb.png',
  azure_openai: 'azure-color.svg',
  gemini: 'gemini-color.svg',
  vertex: 'vertexai-color.svg',
  deepseek: 'deepseek-color.svg',
  mistral: 'mistral-color.svg',
  mistral_codestral: 'mistral-color.svg',
  opencode_zen: 'opencode.svg',
  opencode_go: 'opencode.svg',
  bedrock: 'bedrock-color.svg',
  huggingface: 'huggingface-color.svg',
  cohere: 'cohere-color.svg',
  wafer: 'wafer.png',
  kimi: 'kimi-color.svg',
  kimi_code: 'kimi-color.svg',
  kilo: 'kilocode.svg',
  minimax: 'minimax-color.svg',
  cerebras: 'cerebras-color.svg',
  sambanova: 'sambanova-color.svg',
  fireworks: 'fireworks-color.svg',
  novita: 'novita-color.svg',
  cloudflare: 'cloudflare-color.svg',
  zai_api: 'zai.svg',
  tokenrouter: 'tokenrouter.png',
  nararoute: 'nararoute.png',
  poolside: 'poolside-color.svg',
  llm7: 'llm7.png',
  lightning: 'lightning.png',
  orcarouter: 'orcarouter.png',
  xkiro: 'xkiro.png',
  ollama_cloud: 'ollama.svg',
  perplexity: 'perplexity-color.svg',
  upstage: 'upstage-color.svg',
  stepfun: 'stepfun-color.svg',
  vllm: 'vllm-color.svg',
}

export function ProviderLogo({
  providerId,
  name,
  logoFilename,
  className,
}: {
  providerId: string
  name?: string
  logoFilename?: string
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const slug = (providerId || '').toLowerCase()
  const isCustom = slug.startsWith('custom_') || !slug
  const file = logoFilename || PROVIDER_LOGO_FILES[slug] || `${slug}.svg`
  if (failed || isCustom) {
    const label = (name || providerId || 'AI').slice(0, 2).toUpperCase()
    return (
      <span
        className={cn(
          'inline-flex size-7 shrink-0 items-center justify-center rounded-lg border text-[10px] font-semibold text-white',
          className,
        )}
        style={{ backgroundColor: providerColor(slug) }}
      >
        {label}
      </span>
    )
  }
  return (
    <span
      className={cn(
        'inline-flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-background p-1',
        className,
      )}
    >
      <img
        src={`/admin/providers/${file}`}
        alt={name || slug}
        className="size-full object-contain"
        onError={() => setFailed(true)}
      />
    </span>
  )
}

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  accent,
}: {
  label: string
  value: string | number
  sub?: string
  icon?: ComponentType<{ className?: string }>
  accent?: string
}) {
  return (
    <div
      data-glass-surface
      className="rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/25"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {Icon && <Icon className={cn('size-4 text-muted-foreground', accent)} />}
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      {sub && <p className="mt-1 truncate text-xs text-muted-foreground">{sub}</p>}
    </div>
  )
}

export function MarkdownBlock({ content, className }: { content: string; className?: string }) {
  return (
    <div className={cn('prose-sm max-w-none leading-relaxed break-words', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            return <div className="not-prose my-3">{children}</div>
          },
          code({ className: codeClass, children, ...rest }) {
            const match = /language-([\w-]+)/.exec(codeClass || '')
            const raw = String(children).replace(/\n$/, '')
            const isBlock = Boolean(match) || raw.includes('\n')
            if (!isBlock) {
              return (
                <code
                  className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[12px]"
                  {...rest}
                >
                  {children}
                </code>
              )
            }
            const lang = match?.[1] || ''
            let html = ''
            try {
              if (lang && hljs.getLanguage(lang)) {
                html = hljs.highlight(raw, { language: lang }).value
              } else {
                html = hljs.highlightAuto(raw).value
              }
            } catch {
              html = raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            }
            return (
              <div className="overflow-hidden rounded-2xl border bg-muted/40">
                <div className="flex items-center justify-between border-b bg-muted/60 px-3 py-1.5 text-[11px] text-muted-foreground">
                  <span className="font-mono">{lang || 'code'}</span>
                  <CopyButton text={raw} className="size-6 border-0 bg-transparent" label="Copy code" />
                </div>
                <pre className="code-highlight overflow-x-auto p-3.5 font-mono text-xs leading-relaxed">
                  <code dangerouslySetInnerHTML={{ __html: html }} />
                </pre>
              </div>
            )
          },
          table({ children }) {
            return (
              <div className="my-3 overflow-x-auto rounded-xl border">
                <table className="w-full text-xs">{children}</table>
              </div>
            )
          },
          th({ children }) {
            return <th className="border-b bg-muted/50 px-3 py-2 text-left font-medium">{children}</th>
          },
          td({ children }) {
            return <td className="border-b px-3 py-2 last:border-b-0">{children}</td>
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-muted-foreground/60 underline-offset-2 hover:text-primary"
              >
                {children}
              </a>
            )
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
