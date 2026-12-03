/** Identidade visual (Parte 0.2) */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primaria: { DEFAULT: '#1E40AF', hover: '#1E3A8A', suave: '#DBEAFE' },
        secundaria: { DEFAULT: '#0F766E', suave: '#CCFBF1' },
        fundo: '#F8FAFC',
        borda: '#E2E8F0',
        texto: { DEFAULT: '#0F172A', sec: '#64748B' },
      },
      fontFamily: { sans: ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'] },
      borderRadius: { DEFAULT: '8px', lg: '8px' },
      fontSize: { titulo: ['24px', '32px'], cartao: ['16px', '24px'] },
    },
  },
  plugins: [],
};
