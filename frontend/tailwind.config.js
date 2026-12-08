/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        hsg: {
          navy: '#0B2545',
          saffron: '#F97316',
          green: '#15803D',
          surface: '#F8FAFC',
        },
      },
    },
  },
  plugins: [],
};
