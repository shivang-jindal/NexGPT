/** @type {import('tailwindcss').Config} */

// ---------------------------------------------------------------------------
// WORKOS design tokens — "Ember"
//
// A dark, warm-neutral system. Reference intent: the calm density of a good
// product surface — near-black base, an ambient aurora behind everything,
// translucent "glass" panels, restrained hairline borders, and exactly one
// accent (brass) reserved for action and focus.
//
// The ramps below are INVERTED relative to a typical light palette: low
// numbers are dark, high numbers are light. That is deliberate. It means
// `text-ink-900` (used ~100 times) resolves to near-white on any surface
// without touching a single call site, and `border-ink-200` resolves to a
// subtle dark hairline rather than a glaring light one.
//
// Consequences to remember when editing:
//   * `ink-50` is the darkest step, so it doubles as the text colour for
//     anything sitting on a LIGHT fill (e.g. an active chip `bg-ink-800`).
//   * `surface.*` use `rgb(... / alpha)` so panels are genuinely translucent
//     and pick up the aurora behind them.
// ---------------------------------------------------------------------------
export default {
  content: ['./index.html', './src/**/*.{ts,tsx,js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Warm-neutral ramp, inverted. 0 = darkest, 950 = lightest.
        // Steps 500-800 are the muted-text range. They are lifted enough that
        // they still clear 4.5:1 on a RAISED card (#3c3c3c), not just on the page
        // background - tokens tuned only against the page fail the moment the
        // same colour is used on a card, a badge or a chip.
        ink: {
          50: '#0a0b0d',
          100: '#101216',
          200: '#1a1d22',
          300: '#262a31',
          400: '#363b43',
          500: '#a8aeb6',
          600: '#b4bac2',
          700: '#c2c7ce',
          800: '#d0d4da',
          900: '#e7e9ed',
          950: '#f6f7f9',
        },

        // Action/accent. Deliberately achromatic: a primary button is a light
        // grey with near-black text, the way ChatGPT and OpenCode do it. The
        // inverted ordering still holds, so `bg-brand-600` is the light fill
        // and `text-brand-700` is readable on any dark surface.
        brand: {
          50: '#0a0a0a',
          100: '#141414',
          200: '#1f1f1f',
          300: '#2e2e2e',
          400: '#4a4a4a',
          500: '#6b6b6b',
          // 600 doubles as muted text on raised cards (nav items, list rows),
          // so it sits level with `ink.500` rather than below it.
          600: '#9ea4ac',
          700: '#b8bec6',
          800: '#d4d8de',
          900: '#e8eaee',
          950: '#f5f6f7',
        },

        // Opaque surfaces. `surface.*` are translucent and therefore wrong for
        // anything that floats above the page: an overlay built on them lets the
        // content behind it show through. Everything in front of the page uses
        // this scale instead.
        panel: {
          DEFAULT: '#131313',
          raised: '#1a1a1a',
          sunken: '#0a0a0a',
          overlay: '#101010',
          border: '#262626',
          borderStrong: '#333333',
        },

        // Semantic support colours, same inverted ordering.
        sage: {
          50: '#0a0a0a',
          100: '#141414',
          200: '#1f1f1f',
          300: '#2e2e2e',
          400: '#4a4a4a',
          500: '#6b6b6b',
          600: '#8f8f8f',
          700: '#b4b4b4',
          800: '#d4d4d4',
          900: '#e8e8e8',
          950: '#f5f5f5',
        },
        ochre: {
          50: '#0a0a0a',
          100: '#141414',
          200: '#1f1f1f',
          300: '#2e2e2e',
          400: '#4a4a4a',
          500: '#6b6b6b',
          600: '#8f8f8f',
          700: '#b4b4b4',
          800: '#d4d4d4',
          900: '#e8e8e8',
          950: '#f5f5f5',
        },

        // Categorical accents. These previously did not exist at all, while
        // ~109 call sites referenced them — so every one of those was a dead
        // class (invisible icon boxes, unstyled hovers). Now defined.
        // Categorical accents, neutralised. Only `rose` stays chromatic
        // because delete/destructive genuinely needs to read as destructive;
        // everything else is a grey step, so severity is communicated by weight
        // and dot rather than by hue.
        accent: {
          amber: '#b4b4b4',
          violet: '#8f8f8f',
          mint: '#8f8f8f',
          sky: '#8f8f8f',
          rose: '#e06c75',
        },

        clay: '#d9a94f',

        // Translucent panels. `DEFAULT` is the standard card surface.
        surface: {
          DEFAULT: 'rgb(255 255 255 / 0.045)',
          soft: 'rgb(255 255 255 / 0.022)',
          muted: 'rgb(255 255 255 / 0.032)',
          raised: 'rgb(255 255 255 / 0.075)',
          sunken: 'rgb(0 0 0 / 0.32)',
          solid: '#101216',
          dark: '#0a0b0d',
        },

        // Opaque base for the few places that must not be see-through.
        night: {
          50: '#f6f7f9',
          100: '#e7e9ed',
          200: '#ced2d8',
          300: '#a9afb7',
          400: '#8b9199',
          500: '#8d949d',
          600: '#4c525a',
          700: '#363b43',
          800: '#1f2329',
          900: '#14171b',
          950: '#0a0b0d',
        },
      },

      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
        // Wide geometric sans for display only. Tight tracking at large
        // sizes is what makes the headline read as deliberate typography
        // rather than a default stack.
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },

      letterSpacing: {
        tightest: '-0.04em',
      },

      boxShadow: {
        none: 'none',
        // On a dark base, shadows must be near-black and generously spread
        // to read at all; a faint shadow is invisible here.
        soft: '0 1px 2px rgba(0,0,0,.45)',
        card: '0 1px 2px rgba(0,0,0,.5), 0 10px 30px -14px rgba(0,0,0,.75)',
        lift: '0 2px 6px rgba(0,0,0,.5), 0 20px 44px -18px rgba(0,0,0,.85)',
        pop: '0 28px 70px -24px rgba(0,0,0,.9), 0 6px 16px -6px rgba(0,0,0,.6)',
        // Fake light source along the top edge — the thing that makes a
        // translucent panel look like glass rather than flat paint.
        glass: 'inset 0 1px 0 rgba(255,255,255,.07)',
      },

      // Every radius resolves to 0. NexWork uses sharp rectangular geometry
      // throughout: no rounded corners, no pills, no circles. Overriding the
      // scale here squares the entire app at once - 274 call sites stay
      // untouched and no `!important` is needed anywhere in the cascade.
      borderRadius: {
        none: '0',
        sm: '0',
        DEFAULT: '0',
        md: '0',
        lg: '0',
        xl: '0',
        '2xl': '0',
        '3xl': '0',
        xl2: '0',
        xl3: '0',
        xl4: '0',
        full: '0',
      },

      backdropBlur: {
        xs: '2px',
      },

      backgroundImage: {
        // Ambient aurora. Warm brass low-left, cool teal upper-right, kept
        // faint so it reads as depth rather than as a gradient.
        aurora:
          'radial-gradient(60rem 40rem at 8% -8%, rgba(217,169,79,0.10), transparent 60%),' +
          'radial-gradient(52rem 36rem at 96% 4%, rgba(124,192,232,0.07), transparent 62%),' +
          'radial-gradient(70rem 50rem at 50% 108%, rgba(167,139,250,0.05), transparent 60%)',
        'grid-soft':
          'radial-gradient(circle at 1px 1px, rgba(255,255,255,.05) 1px, transparent 0)',
      },

      animation: {
        'fade-in': 'fadeIn 180ms ease-out',
        'slide-up': 'slideUp 220ms cubic-bezier(.2,.8,.2,1)',
        'pulse-soft': 'pulseSoft 2.4s ease-in-out infinite',
        shimmer: 'shimmer 2.2s linear infinite',
      },
      keyframes: {
        fadeIn: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        slideUp: {
          '0%': { opacity: 0, transform: 'translateY(6px)' },
          '100%': { opacity: 1, transform: 'translateY(0)' },
        },
        pulseSoft: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.55 } },
        shimmer: {
          '0%': { backgroundPosition: '-400px 0' },
          '100%': { backgroundPosition: '400px 0' },
        },
      },
    },
  },
  plugins: [],
};
