export type ToastVariant = 'default' | 'success' | 'error' | 'warning'

export interface ToastItem {
  id: number
  message: string
  description?: string
  variant: ToastVariant
  duration: number
}

type Listener = (items: ToastItem[]) => void

let nextId = 1
let items: ToastItem[] = []
const listeners = new Set<Listener>()

function notify() {
  const snapshot = [...items]
  listeners.forEach((fn) => fn(snapshot))
}

function push(message: string, variant: ToastVariant, duration = 3800, description?: string) {
  const id = nextId++
  items = [...items.slice(-3), { id, message, variant, duration, description }]
  notify()
}

export function dismissToast(id: number) {
  items = items.filter((item) => item.id !== id)
  notify()
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener)
  listener([...items])
  return () => {
    listeners.delete(listener)
  }
}

export const toast = {
  info: (msg: string, description?: string) => push(msg, 'default', 3600, description),
  success: (msg: string, description?: string) => push(msg, 'success', 3800, description),
  warning: (msg: string, description?: string) => push(msg, 'warning', 4600, description),
  error: (msg: string, description?: string) => push(msg, 'error', 5600, description),
}
