/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './public/**/*.html',
    './src/**/*.{ts,js}',
    './frontend/**/*.{html,ts,js}',
  ],
  theme: {
    extend: {
      colors: {
        primary: '#135bec',
        'background-light': '#f6f6f8',
        'background-dark': '#101622',
        'surface-light': '#ffffff',
        'surface-dark': '#161d2b',
        'text-light-primary': '#101622',
        'text-dark-primary': '#f6f6f8',
        'text-light-secondary': '#6a7385',
        'text-dark-secondary': '#9da6b9',
        'border-light': '#e4e6eb',
        'border-dark': '#282e39',
        success: '#28A745',
        error: '#DC3545',
      },
      fontFamily: {
        display: ['Space Grotesk', 'sans-serif'],
      },
      borderRadius: {
        DEFAULT: '0.25rem',
        lg: '0.5rem',
        xl: '0.75rem',
        full: '9999px',
      },
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
    require('@tailwindcss/container-queries'),
  ],
};
