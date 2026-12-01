// Пресет Tailwind 3 для обучалки (learn.ximi4ka.ru). Значения не дублируются:
// утилиты ссылаются на переменные из tokens.css, который нужно импортировать
// в глобальные стили вместе с effects.css.
//
//   // tailwind.config.ts
//   presets: [require('@ximi4ka-shop/design-tokens/tailwind3-preset')]
module.exports = {
  theme: {
    extend: {
      colors: {
        x: {
          ink: 'var(--x-ink)',
          'ink-2': 'var(--x-ink-2)',
          'ink-3': 'var(--x-ink-3)',
          paper: 'var(--x-paper)',
          'paper-2': 'var(--x-paper-2)',
          line: 'var(--x-line)',
          night: 'var(--x-night)',
          'night-2': 'var(--x-night-2)',
          'on-night': 'var(--x-on-night)',
          violet: 'var(--x-violet)',
          magenta: 'var(--x-magenta)',
          coral: 'var(--x-coral)',
          amber: 'var(--x-amber)',
          lime: 'var(--x-lime)',
          cyan: 'var(--x-cyan)',
          blue: 'var(--x-blue)',
          success: 'var(--x-success)',
          warning: 'var(--x-warning)',
          danger: 'var(--x-danger)',
        },
        theme: {
          bg: 'var(--theme-bg)',
          accent: 'var(--theme-accent)',
          counter: 'var(--theme-counter)',
          'on-accent': 'var(--theme-on-accent)',
          'on-counter': 'var(--theme-on-counter)',
          soft: 'var(--theme-soft)',
        },
      },
      fontFamily: {
        display: 'var(--x-font-display)',
        text: 'var(--x-font-text)',
        mono: 'var(--x-font-mono)',
      },
      fontSize: {
        mega: ['var(--x-text-mega)', { lineHeight: 'var(--x-leading-tight)' }],
        h1: ['var(--x-text-h1)', { lineHeight: 'var(--x-leading-heading)' }],
        h2: ['var(--x-text-h2)', { lineHeight: 'var(--x-leading-heading)' }],
        h3: ['var(--x-text-h3)', { lineHeight: 'var(--x-leading-heading)' }],
        lead: ['var(--x-text-lead)', { lineHeight: 'var(--x-leading-body)' }],
      },
      borderRadius: {
        'x-xs': 'var(--x-radius-xs)',
        'x-sm': 'var(--x-radius-sm)',
        'x-md': 'var(--x-radius-md)',
        'x-lg': 'var(--x-radius-lg)',
        'x-xl': 'var(--x-radius-xl)',
        'x-tag': 'var(--x-radius-tag)',
        'x-field': 'var(--x-radius-field)',
        'x-card': 'var(--x-radius-card)',
        'x-panel': 'var(--x-radius-panel)',
        'x-section': 'var(--x-radius-section)',
        'x-pill': 'var(--x-radius-pill)',
      },
      backgroundImage: {
        'theme-gradient': 'var(--theme-gradient)',
      },
      transitionTimingFunction: {
        'x-out': 'var(--x-ease-out)',
        'x-spring': 'var(--x-ease-spring)',
      },
    },
  },
}
