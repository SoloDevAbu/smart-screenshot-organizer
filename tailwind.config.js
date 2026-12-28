/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: '#4F46E5', dark: '#A5B4FC' },
        surface: { DEFAULT: '#FFFFFF', dark: '#111318' },
        card: { DEFAULT: '#F3F4F6', dark: '#1D2027' },
        ink: { DEFAULT: '#111827', dark: '#F3F4F6' },
        muted: { DEFAULT: '#4B5563', dark: '#A8B0BD' },
      },
    },
  },
};
