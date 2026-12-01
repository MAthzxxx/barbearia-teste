/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: {
          main: '#0D0D0D',
          secondary: '#151515',
          card: '#1C1C1C',
          cardHover: '#222222',
        },
        gold: {
          DEFAULT: '#C9A45C',
          light: '#E5C98B',
          dark: '#A6833E',
          muted: 'rgba(201, 164, 92, 0.15)',
        },
        text: {
          primary: '#F5F5F5',
          secondary: '#A3A3A3',
          muted: '#737373',
        },
        border: {
          discrete: '#303030',
          subtle: '#242424',
          goldSubtle: 'rgba(201, 164, 92, 0.3)',
        }
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Cinzel', 'Playfair Display', 'serif'],
      },
      boxShadow: {
        'gold-sm': '0 2px 10px rgba(201, 164, 92, 0.12)',
        'gold-md': '0 4px 20px rgba(201, 164, 92, 0.2)',
        'gold-glow': '0 0 25px rgba(201, 164, 92, 0.25)',
        'card': '0 4px 20px -2px rgba(0, 0, 0, 0.5)',
      }
    },
  },
  plugins: [],
}
