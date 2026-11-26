/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        accent: '#1ed760',
        surface: '#09090b',
        elevated: '#18181b',
        sub: '#a1a1aa'
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', '"Segoe UI Variable Text"', '"Segoe UI"', 'system-ui', 'sans-serif']
      }
    }
  },
  plugins: []
}
