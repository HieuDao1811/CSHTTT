/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"Fira Code"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        brand: {
          50: '#EFF6FF',
          100: '#DBEAFE',
          200: '#BFDBFE',
          500: '#3B82F6',
          600: '#2563EB',
          700: '#1D4ED8',
          900: '#0F172A',
          950: '#0B1220',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 12px -4px rgba(15, 23, 42, 0.04)',
        'card-hover': '0 4px 16px -4px rgba(15, 23, 42, 0.09), 0 2px 6px -2px rgba(37, 99, 235, 0.06)',
        glow: '0 0 0 1px rgba(37, 99, 235, 0.16), 0 8px 24px -8px rgba(37, 99, 235, 0.25)',
      },
    },
  },
  plugins: [],
}
