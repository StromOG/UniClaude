/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './*.js',
  ],
  theme: {
    extend: {
      colors: {
        // Theme-aware colors using CSS variables
        theme: {
          bg: 'var(--theme-bg)',
          'bg-elevated': 'var(--theme-bg-elevated)',
          'bg-hover': 'var(--theme-bg-hover)',
          surface: 'var(--theme-surface)',
          'surface-hover': 'var(--theme-surface-hover)',
          border: 'var(--theme-border)',
          'border-strong': 'var(--theme-border-strong)',
          primary: 'var(--theme-primary)',
          'primary-hover': 'var(--theme-primary-hover)',
          secondary: 'var(--theme-secondary)',
          'secondary-hover': 'var(--theme-secondary-hover)',
          muted: 'var(--theme-muted)',
          'muted-foreground': 'var(--theme-muted-foreground)',
          foreground: 'var(--theme-foreground)',
          'foreground-muted': 'var(--theme-foreground-muted)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          light: 'var(--accent-light)',
          foreground: 'var(--accent-foreground)',
        },
        status: {
          success: 'var(--status-success)',
          warning: 'var(--status-warning)',
          error: 'var(--status-error)',
          info: 'var(--status-info)',
        },
      },
      spacing: {
        'unit': 'var(--space-unit)',
        '0': '0',
        '1': 'calc(var(--space-unit) * 0.25)',
        '2': 'calc(var(--space-unit) * 0.5)',
        '3': 'calc(var(--space-unit) * 0.75)',
        '4': 'var(--space-unit)',
        '5': 'calc(var(--space-unit) * 1.25)',
        '6': 'calc(var(--space-unit) * 1.5)',
        '8': 'calc(var(--space-unit) * 2)',
        '10': 'calc(var(--space-unit) * 2.5)',
        '12': 'calc(var(--space-unit) * 3)',
        '16': 'calc(var(--space-unit) * 4)',
        '20': 'calc(var(--space-unit) * 5)',
        '24': 'calc(var(--space-unit) * 6)',
        '32': 'calc(var(--space-unit) * 8)',
      },
      borderRadius: {
        'none': '0',
        'sm': 'var(--radius-sm)',
        'md': 'var(--radius-md)',
        'lg': 'var(--radius-lg)',
        'xl': 'var(--radius-xl)',
        'full': '9999px',
      },
      boxShadow: {
        'xs': 'var(--shadow-xs)',
        'sm': 'var(--shadow-sm)',
        'md': 'var(--shadow-md)',
        'lg': 'var(--shadow-lg)',
        'xl': 'var(--shadow-xl)',
        'inner': 'var(--shadow-inner)',
      },
      transitionDuration: {
        'fast': 'var(--duration-fast)',
        'normal': 'var(--duration-normal)',
        'slow': 'var(--duration-slow)',
      },
      transitionTimingFunction: {
        'ease-out': 'var(--ease-out)',
        'ease-spring': 'var(--ease-spring)',
        'ease-in': 'var(--ease-in)',
      },
      fontSize: {
        'xs': ['var(--font-size-xs)', { lineHeight: 'var(--line-height-tight)' }],
        'sm': ['var(--font-size-sm)', { lineHeight: 'var(--line-height-normal)' }],
        'base': ['var(--font-size-base)', { lineHeight: 'var(--line-height-normal)' }],
        'lg': ['var(--font-size-lg)', { lineHeight: 'var(--line-height-relaxed)' }],
        'xl': ['var(--font-size-xl)', { lineHeight: 'var(--line-height-relaxed)' }],
        '2xl': ['var(--font-size-2xl)', { lineHeight: 'var(--line-height-tight)' }],
        '3xl': ['var(--font-size-3xl)', { lineHeight: 'var(--line-height-tight)' }],
      },
      fontFamily: {
        'sans': 'var(--font-sans)',
        'mono': 'var(--font-mono)',
      },
      zIndex: {
        'dropdown': 'var(--z-dropdown)',
        'modal': 'var(--z-modal)',
        'popover': 'var(--z-popover)',
        'tooltip': 'var(--z-tooltip)',
        'toast': 'var(--z-toast)',
      },
      animation: {
        'fade-in': 'fadeIn var(--duration-fast) var(--ease-out)',
        'slide-up': 'slideUp var(--duration-normal) var(--ease-spring)',
        'slide-down': 'slideDown var(--duration-normal) var(--ease-spring)',
        'scale-in': 'scaleIn var(--duration-fast) var(--ease-spring)',
        'shimmer': 'shimmer 1.5s infinite',
        'spin': 'spin 1s linear infinite',
        'pulse': 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        slideDown: {
          '0%': { opacity: '0', transform: 'translateY(-8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        scaleIn: {
          '0%': { opacity: '0', transform: 'scale(0.95)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        spin: {
          'to': { transform: 'rotate(360deg)' },
        },
        pulse: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.5' },
        },
      },
    },
  },
  safelist: [
    // Status badges
    'bg-status-success', 'bg-status-warning', 'bg-status-error', 'bg-status-info',
    'text-status-success', 'text-status-warning', 'text-status-error', 'text-status-info',
    // Dynamic grid columns
    { pattern: /grid-cols-\d+/ },
    // Animation delays for stagger
    { pattern: /animation-delay-\d+/ },
  ],
  plugins: [],
}