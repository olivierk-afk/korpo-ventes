// Palette Korpo : les classes Tailwind déjà utilisées dans l'application prennent ces couleurs.
tailwind.config = {
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: { sans: ['Outfit', 'system-ui', 'sans-serif'] },
      borderRadius: { lg: '0.75rem', xl: '1rem', '2xl': '1.5rem', '3xl': '1.75rem' },
      colors: (function () {
        const s = (v) => Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((k, i) => [k, v.split(' ')[i]]));
        return {
          slate:   s('#f8f7f3 #f1efe9 #e6e3da #d3cfc4 #9c998f #716e66 #52504a #3a3936 #2e2e30 #242426 #161617'),
          indigo:  s('#fff8e0 #fff0bd #ffe591 #ffde75 #ffd65a #e9bd30 #2e2e30 #5c4a08 #453806 #2f2704 #1d1803'),
          emerald: s('#ecfaf3 #d3f3e2 #a9e6c8 #74d5a7 #3ec283 #27a86c #178556 #136b46 #125539 #104630 #08271b'),
          amber:   s('#fff5ec #ffe8d3 #ffcfa5 #ffb06d #ff8a34 #f57416 #d25b0a #aa460b #883710 #6f2f11 #3c1506'),
          purple:  s('#f8f7f3 #f1efe9 #e6e3da #d3cfc4 #9c998f #716e66 #52504a #3a3936 #2e2e30 #242426 #161617'),
          violet:  s('#f8f7f3 #f1efe9 #e6e3da #d3cfc4 #9c998f #716e66 #52504a #3a3936 #2e2e30 #242426 #161617'),
          sky:     s('#fff9e6 #fff1c2 #ffe391 #ffd65a #e9bd30 #c99c16 #8a6a0a #6f5508 #544006 #3d2f05 #241c03'),
          blue:    s('#fff9e6 #fff1c2 #ffe391 #ffd65a #e9bd30 #c99c16 #8a6a0a #6f5508 #544006 #3d2f05 #241c03'),
          cyan:    s('#fff9e6 #fff1c2 #ffe391 #ffd65a #e9bd30 #c99c16 #8a6a0a #6f5508 #544006 #3d2f05 #241c03')
        };
      })()
    }
  }
};
