/* Korpo Calm — thème Tailwind (à charger APRÈS le script cdn.tailwindcss.com)
   Une seule modification ici change toute l'app, sans toucher aux 18 000 lignes de app.js :
   - rayons : les gros arrondis (xl / 2xl / 3xl) deviennent 6–8 px
   - ombres : plus d'ombres décoratives (seules les fenêtres flottantes gardent une ombre)
   - graisses : extrabold (800) devient 600, le texte respire
   - police  : IBM Plex Sans (chiffres tabulaires propres pour les montants)
   - accent  : l'« indigo » violacé de Tailwind devient un bleu encre unique */
tailwind.config = {
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif']
      },
      borderRadius: {
        lg: '6px',
        xl: '6px',
        '2xl': '8px',
        '3xl': '8px'
      },
      boxShadow: {
        sm: 'none',
        DEFAULT: 'none',
        md: 'none',
        lg: '0 12px 32px -8px rgba(20, 24, 31, 0.18)',
        xl: '0 12px 32px -8px rgba(20, 24, 31, 0.18)',
        '2xl': '0 12px 32px -8px rgba(20, 24, 31, 0.18)'
      },
      fontWeight: {
        semibold: '500',
        bold: '600',
        extrabold: '600'
      },
      colors: {
        indigo: {
          50: '#F1F4FB',
          100: '#E1E7F5',
          200: '#C5D0EA',
          300: '#98ABD6',
          400: '#6682BE',
          500: '#3F5FA3',
          600: '#274489',
          700: '#1F376F',
          800: '#1A2D58',
          900: '#152344',
          950: '#0E1730'
        }
      }
    }
  }
};
