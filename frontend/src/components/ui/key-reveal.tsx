'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Cancel01Icon,
  ClipboardIcon,
  Copy01Icon,
  Key01Icon,
  Tick02Icon,
  ViewIcon,
  ViewOffIcon,
} from '@hugeicons/core-free-icons';
import { cn } from '@/lib/utils';

export interface KeyRevealProps {
  value?: string;
  label?: string;
  mode?: 'hold' | 'toggle';
  hideAfter?: number;
  prefix?: number;
  suffix?: number;
  copyable?: boolean;
  showIcon?: boolean;
  onCopy?: () => void;
  onCopyError?: (error: unknown) => void;
  disabled?: boolean;
  width?: number | string;
  radius?: number;
  background?: string;
  color?: string;
  accent?: string;
  stagger?: number;
  className?: string;
}

export default function KeyReveal({
  value = '',
  label = 'API key',
  mode = 'hold',
  hideAfter = 5000,
  prefix = 3,
  suffix = 4,
  copyable = true,
  showIcon = true,
  onCopy,
  onCopyError,
  disabled = false,
  width = '100%',
  radius = 16,
  background = 'var(--kr-bg, #19191b)',
  color = 'var(--foreground, #fafafa)',
  accent = 'var(--primary, #22d3ee)',
  stagger = 16,
  className = '',
}: KeyRevealProps) {
  const reduce = useReducedMotion();
  const [exposed, setExposed] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const key = useRef<string | null>(null);
  const pointer = useRef<number | null>(null);
  const copies = useRef({ serial: 0 });
  const locked = disabled || !value;
  const visible = exposed === value && !locked;

  const hide = () => {
    key.current = null;
    pointer.current = null;
    setExposed(null);
  };

  useEffect(() => {
    hide();
    setMessage('');
    const requests = copies.current;
    window.addEventListener('blur', hide);
    document.addEventListener('visibilitychange', hide);
    return () => {
      requests.serial++;
      window.removeEventListener('blur', hide);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [value, mode, locked]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(hide, Math.max(300, hideAfter));
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    window.addEventListener('keydown', escape);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', escape);
    };
  }, [visible, hideAfter]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 1400);
    return () => clearTimeout(timer);
  }, [message]);

  const copy = async () => {
    if (locked) return;
    const request = ++copies.current.serial;
    setMessage('');
    try {
      await navigator.clipboard.writeText(value);
    } catch (error) {
      if (copies.current.serial === request) {
        setMessage('Copy failed');
        onCopyError?.(error);
      }
      return;
    }
    if (copies.current.serial === request) {
      setMessage('Copied');
      onCopy?.();
    }
  };

  const chars = Array.from(value);
  const start = Math.min(Math.max(0, Math.floor(prefix)), Math.max(0, chars.length - 1));
  const end = Math.max(start + 1, chars.length - Math.max(0, Math.floor(suffix)));
  const title = visible ? `Hide ${label}` : `${mode === 'hold' ? 'Hold to reveal ' : 'Reveal '}${label}`;
  const isCopyError = message === 'Copy failed';
  const copied = message === 'Copied';

  return (
    <div
      className={cn(
        'relative flex max-w-full items-center gap-[5px] border border-border/70 p-[7px_7px_7px_14px] text-[13px] leading-none shadow-[0_2px_6px_#00000018] data-[disabled=true]:opacity-50',
        className,
      )}
      data-disabled={locked}
      style={
        {
          width,
          borderRadius: radius,
          background,
          color,
          '--kr-accent': accent,
          '--kr-button': `${Math.max(8, radius - 7)}px`,
        } as CSSProperties
      }
    >
      {showIcon && (
        <motion.span
          aria-hidden="true"
          className="pointer-events-none flex shrink-0 items-center justify-center"
          animate={{
            rotate: visible && !reduce ? -12 : 0,
            color: visible ? accent : color,
            opacity: visible ? 1 : 0.6,
          }}
          transition={{ duration: reduce ? 0 : 0.18 }}
        >
          <HugeiconsIcon icon={Key01Icon} size={18} strokeWidth={1.8} />
        </motion.span>
      )}
      <span
        className="flex min-w-0 flex-1 flex-wrap items-center p-[6px] font-mono text-[13px] leading-[20px] select-none"
        aria-hidden="true"
      >
        {chars.map((char, i) => {
          const secret = i >= start && i < end;
          const delay = reduce ? 0 : Math.min(0.3, ((i - start) * stagger) / 1000);
          return (
            <span className="flex h-[20px] w-[1.04ch] items-center justify-center" key={i}>
              {!secret ? (
                char
              ) : visible ? (
                <motion.span
                  key="digit"
                  className="block"
                  initial={reduce ? false : { opacity: 0, y: 7, filter: 'blur(3px)', color: accent }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)', color }}
                  transition={{ duration: reduce ? 0 : 0.21, delay, ease: [0.18, 0.85, 0.25, 1] }}
                >
                  {char}
                </motion.span>
              ) : (
                <motion.span
                  className="block h-[4px] w-[4px] rounded-full bg-current opacity-65"
                  key="dot"
                  initial={reduce ? false : { scale: 0.55 }}
                  animate={{ scale: 1 }}
                  transition={{ duration: 0.15, delay: delay * 0.45 }}
                />
              )}
            </span>
          );
        })}
      </span>
      <span className="absolute h-[1px] w-[1px] overflow-hidden whitespace-nowrap [clip-path:inset(50%)]">
        {visible ? `${label}: ${value}` : `${label} hidden`}
      </span>
      <button
        className="relative grid h-[34px] w-[34px] shrink-0 cursor-pointer touch-none place-items-center rounded-[var(--kr-button)] border-0 bg-[color-mix(in_srgb,currentColor_6%,transparent)] p-0 text-inherit transition-[background] duration-150 select-none hover:bg-[color-mix(in_srgb,currentColor_12%,transparent)] active:bg-[color-mix(in_srgb,currentColor_17%,transparent)] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[color-mix(in_srgb,currentColor_45%,transparent)] focus-visible:outline-offset-2 disabled:cursor-not-allowed"
        type="button"
        aria-label={title}
        aria-pressed={visible}
        disabled={locked}
        onPointerDown={(e) => {
          if (mode !== 'hold' || e.button !== 0 || !e.isPrimary || key.current) return;
          pointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          setExposed(value);
        }}
        onPointerUp={(e) => {
          if (pointer.current === e.pointerId) hide();
        }}
        onPointerCancel={hide}
        onLostPointerCapture={(e) => {
          if (pointer.current === e.pointerId) hide();
        }}
        onContextMenu={(e) => e.preventDefault()}
        onBlur={hide}
        onKeyDown={(e) => {
          if (mode !== 'hold' || (e.key !== ' ' && e.key !== 'Enter')) return;
          e.preventDefault();
          if (!e.repeat && pointer.current === null) {
            key.current = e.key;
            setExposed(value);
          }
        }}
        onKeyUp={(e) => {
          if (mode === 'hold' && (e.key === ' ' || e.key === 'Enter')) {
            e.preventDefault();
            if (key.current === e.key) hide();
          }
        }}
        onClick={(e) => {
          if (mode === 'toggle' || e.detail === 0) setExposed((v) => (v === value ? null : value));
        }}
      >
        <AnimatePresence initial={false}>
          {visible && !reduce && (
            <motion.svg
              className="pointer-events-none absolute inset-0 h-full w-full opacity-70"
              aria-hidden="true"
              viewBox="0 0 36 36"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <motion.rect
                x="1"
                y="1"
                width="34"
                height="34"
                rx={Math.max(5, Math.min(17, radius - 8))}
                fill="none"
                stroke={accent}
                strokeWidth="1.5"
                initial={{ pathLength: 1 }}
                animate={{ pathLength: 0 }}
                transition={{ duration: Math.max(0.3, hideAfter / 1000), ease: 'linear' }}
              />
            </motion.svg>
          )}
        </AnimatePresence>
        <motion.span
          className="pointer-events-none flex shrink-0 items-center justify-center"
          key={String(visible)}
          initial={reduce ? false : { scale: 0.8 }}
          animate={{ scale: 1 }}
          transition={{ duration: reduce ? 0 : 0.16 }}
        >
          <HugeiconsIcon icon={visible ? ViewOffIcon : ViewIcon} size={17} strokeWidth={1.85} />
        </motion.span>
      </button>
      {copyable && (
        <button
          type="button"
          className="relative grid h-[34px] w-[34px] shrink-0 cursor-pointer place-items-center rounded-[var(--kr-button)] border-0 bg-[color-mix(in_srgb,currentColor_6%,transparent)] p-0 text-inherit transition-[background] duration-150 select-none hover:bg-[color-mix(in_srgb,currentColor_12%,transparent)] active:bg-[color-mix(in_srgb,currentColor_17%,transparent)] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[color-mix(in_srgb,currentColor_45%,transparent)] focus-visible:outline-offset-2 disabled:cursor-not-allowed"
          aria-label={message || `Copy ${label}`}
          disabled={locked}
          onClick={() => void copy()}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={copied ? 'ok' : isCopyError ? 'err' : 'copy'}
              className="pointer-events-none flex items-center justify-center"
              style={{ color: copied ? accent : isCopyError ? 'var(--destructive, #f87171)' : undefined }}
              initial={reduce ? false : { scale: 0.72, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={reduce ? undefined : { scale: 0.72, opacity: 0 }}
              transition={{ duration: reduce ? 0 : 0.14 }}
            >
              <HugeiconsIcon
                icon={copied ? Tick02Icon : isCopyError ? Cancel01Icon : Copy01Icon}
                size={16}
                strokeWidth={1.9}
              />
            </motion.span>
          </AnimatePresence>
        </button>
      )}
    </div>
  );
}

export interface KeyInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  className?: string;
  autoFocus?: boolean;
}

export function KeyInput({
  value,
  onChange,
  placeholder = 'Paste API key…',
  label = 'API key',
  disabled = false,
  className = '',
  autoFocus = false,
}: KeyInputProps) {
  const reduce = useReducedMotion();
  const [revealed, setRevealed] = useState(false);

  const handlePaste = async () => {
    if (disabled) return;
    try {
      const text = await navigator.clipboard.readText();
      if (text) onChange(text.trim());
    } catch {
      /* clipboard permission denied */
    }
  };

  return (
    <div
      className={cn(
        'flex items-center gap-1.5 rounded-2xl border border-border/80 bg-[#141416]/90 px-3 py-1.5 text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors focus-within:border-primary/60',
        disabled && 'opacity-50',
        className,
      )}
    >
      <motion.span
        aria-hidden="true"
        className="pointer-events-none flex shrink-0 items-center justify-center pl-0.5"
        animate={{
          rotate: revealed && !reduce ? -10 : 0,
          opacity: value ? 0.95 : 0.55,
          color: revealed ? 'var(--primary)' : 'var(--foreground)',
        }}
        transition={{ duration: reduce ? 0 : 0.16 }}
      >
        <HugeiconsIcon icon={Key01Icon} size={18} strokeWidth={1.8} />
      </motion.span>

      <input
        type={revealed ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        className="min-w-0 flex-1 bg-transparent px-1.5 py-2 font-mono text-[13px] text-foreground outline-none placeholder:font-sans placeholder:text-muted-foreground/70"
      />

      {!value && (
        <button
          type="button"
          onClick={() => void handlePaste()}
          disabled={disabled}
          title="Paste from clipboard"
          aria-label={`Paste ${label}`}
          className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-white/[0.06] px-2.5 text-[11px] font-medium text-foreground/90 transition-colors hover:bg-white/[0.12] disabled:cursor-not-allowed"
        >
          <HugeiconsIcon icon={ClipboardIcon} size={14} strokeWidth={1.85} />
          Paste
        </button>
      )}

      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          disabled={disabled}
          title="Clear"
          aria-label={`Clear ${label}`}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-muted-foreground transition-colors hover:bg-white/[0.12] hover:text-foreground disabled:cursor-not-allowed"
        >
          <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.9} />
        </button>
      )}

      <button
        type="button"
        onClick={() => setRevealed((v) => !v)}
        disabled={disabled || !value}
        aria-label={revealed ? `Hide ${label}` : `Reveal ${label}`}
        aria-pressed={revealed}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-foreground/85 transition-colors hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <HugeiconsIcon icon={revealed ? ViewOffIcon : ViewIcon} size={16} strokeWidth={1.85} />
      </button>
    </div>
  );
}
