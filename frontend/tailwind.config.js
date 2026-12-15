/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Cairo', 'system-ui', 'sans-serif'],
      },
      colors: {
        navy: {
          950: '#050505',
          900: '#0d0d0d',
          800: '#171717',
          700: '#262626',
        },
        brand: {
          indigo: '#18181b',
          violet: '#27272a',
          electric: '#3f3f46',
          cyan: '#52525b',
        },
      },
      boxShadow: {
        glass: '0 8px 32px rgba(0, 0, 0, 0.45)',
        glow: '0 0 24px rgba(255, 255, 255, 0.14)',
      },
    },
  },
  plugins: [],
};
