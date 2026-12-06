/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Fraunces"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
      },
      colors: {
        paper: '#faf7f2',
        ink: '#2b2622',
        male: '#dbe7f3',
        female: '#f6dde4',
        other: '#e6e2f0',
      },
    },
  },
  plugins: [],
};
