// =========================================================================
// UN SEUL STYLE D'ICÔNES : les emojis des écrans deviennent les icônes au
// trait de la barre du bas. Seul l'affichage change : les textes enregistrés,
// les messages du chat et les courriels gardent leurs caractères.
// =========================================================================
(function () {
  const T = {
    maison: '<path d="M3 11.5 12 4l9 7.5M6 10v10h12V10"/>',
    dollar: '<path d="M12 3v18M16.5 7.5c-.8-1.3-2.4-2-4.5-2-2.6 0-4.3 1.2-4.3 3.1 0 4.4 9 2.2 9 6.6 0 2-1.9 3.3-4.7 3.3-2.3 0-4.1-.9-4.9-2.4"/>',
    barres: '<path d="M5 20v-7M12 20V5M19 20v-10"/>',
    courbe: '<path d="m3 17 6-6 4 4 8-8M15 7h6v6"/>',
    grille: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
    bulle: '<path d="M21 11.5c0 4.1-4 7.5-9 7.5-1.2 0-2.4-.2-3.4-.6L4 20l1.3-3.6C3.9 15 3 13.3 3 11.5 3 7.4 7 4 12 4s9 3.400 9 7.500Z"/>',
    flamme: '<path d="M12 3c1 4 6 5.5 6 11a6 6 0 0 1-12 0c0-2.500 1.200-4 2.500-5 0 2 1 3 2 3.500C10 9 10.500 6 12 3Z"/>',
    sablier: '<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
    coupe: '<path d="M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4c0 3 1.500 4 3.500 4M17 6h3c0 3-1.500 4-3.500 4M12 14v3M8 20h8M10 17h4"/>',
    coche: '<circle cx="12" cy="12" r="9"/><path d="m8 12.500 3 3 5-6"/>',
    poubelle: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    fusee: '<path d="M12 15 9 12c1-5 5-9 11-9 0 6-4 10-9 11ZM9 12H5l3-4h3M12 15v4l4-3v-3M6 16c-1.500.5-2 2.500-2 4 1.500 0 3.500-.5 4-2"/>',
    telephone: '<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    boussole: '<circle cx="12" cy="12" r="9"/><path d="m15.500 8.500-2 5-5 2 2-5Z"/>',
    cloche: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0"/>',
    cadenas: '<path d="M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3"/>',
    photo: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>',
    alerte: '<path d="M12 4 2.500 20h19ZM12 10v4M12 17h.01"/>',
    medaille: '<circle cx="12" cy="15" r="6"/><path d="M9 10 6 3h4l2 5 2-5h4l-3 7M12 13v4"/>',
    liste: '<path d="M8 5h8v3H8zM8 6.500H5V21h14V6.500h-3M9 12h6M9 16h6"/>',
    courriel: '<path d="M3 6h18v12H3zM3 7l9 7 9-7"/>',
    micro: '<path d="M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/>',
    etincelle: '<path d="M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/>',
    cible: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    fichier: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6"/>',
    calendrier: '<path d="M4 6h16v15H4zM4 10h16M8 3v5M16 3v5"/>',
    couronne: '<path d="m3 7 4.500 4L12 5l4.500 6L21 7l-2 12H5Z"/>',
    crayon: '<path d="M4 20l1-4L16 5l3 3L8 19ZM14 7l3 3"/>',
    eclair: '<path d="M13 3 5 14h6l-1 7 8-11h-6Z"/>',
    bouclier: '<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6Z"/>',
    livre: '<path d="M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1ZM12 6v14"/>',
    reglages: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100"/>',
    personne: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.500-4 4.500-6 8-6s6.500 2 8 6"/>',
    personnes: '<circle cx="9" cy="8" r="3.500"/><path d="M3 20c1-3.500 3.500-5 6-5s5 1.500 6 5M16 5a3.500 3.500 0 0 1 0 7M17 15c2 .5 3.500 2 4 5"/>',
    lune: '<path d="M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500Z"/>',
    soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500 19 19M5 19l1.500-1.500M17.500 6.500 19 5"/>',
    envoi: '<path d="M12 15V4M8 8l4-4 4 4M4 15v5h16v-5"/>',
    reception: '<path d="M12 4v11M8 11l4 4 4-4M4 15v5h16v-5"/>',
    tourner: '<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>',
    son: '<path d="M4 9h4l5-4v14l-5-4H4ZM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11"/>',
    muet: '<path d="M4 9h4l5-4v14l-5-4H4ZM16 9l5 6M21 9l-5 6"/>',
    pouce: '<path d="M7 11v10H4V11ZM7 11l4-8c2 0 3 1 2.500 3L13 9h6c1.500 0 2 1 1.800 2l-1.600 8c-.2 1-.9 2-2.200 2H7"/>',
    etoile: '<path d="m12 3 2.700 5.700 6.300.8-4.600 4.300 1.200 6.200-5.600-3.100-5.600 3.100 1.200-6.200L3 9.500l6.300-.8Z"/>',
    immeuble: '<path d="M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3"/>',
    balai: '<path d="M14 3 11 11M6 11h11l2 10H4ZM9 21v-4M13 21v-4"/>',
    mobile: '<path d="M7 3h10v18H7zM11 18h2"/>',
    ampoule: '<path d="M9 17c0-3-3-4-3-8a6 6 0 0 1 12 0c0 4-3 5-3 8ZM10 21h4"/>',
    loupe: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.500-3.500"/>',
    drapeau: '<path d="M5 21V4M5 4h13l-3 4 3 4H5"/>',
    horloge: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    interdit: '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
    clavier: '<path d="M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10"/>',
    point: '<circle cx="12" cy="12" r="6" fill="currentColor"/>',
    carte: '<path d="M3 6h18v12H3zM3 10h18M7 15h4"/>',
    lien: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
    trombone: '<path d="m20 11-8 8a5 5 0 0 1-7-7l9-9a3.500 3.500 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8"/>',
    sortie: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
    visage: '<circle cx="12" cy="12" r="9"/><path d="M8 14c1 2 2.500 3 4 3s3-1 4-3M9 9h.01M15 9h.01"/>',
    coeur: '<path d="M12 20S3 14.500 3 8.500A4.500 4.500 0 0 1 12 6a4.500 4.500 0 0 1 9 2.500C21 14.500 12 20 12 20Z"/>',
    cle: '<circle cx="8" cy="14" r="4"/><path d="m11 11 9-8M16 6.500l3 3"/>',
    boite: '<path d="M3 8l9-4 9 4v9l-9 4-9-4ZM3 8l9 4 9-4M12 12v9"/>'
  };
  const PAR_NOM = {
    maison: '🏠', dollar: '💵💰💸', barres: '📊', courbe: '📈', grille: '🧰', bulle: '💬', flamme: '🔥', sablier: '⏳⌛', coupe: '🏆',
    coche: '✅', poubelle: '🗑', fusee: '🚀', telephone: '☎📞', boussole: '🧭', cloche: '🔔', cadenas: '🔒', photo: '📷📸🖼', alerte: '⚠🚨',
    medaille: '🥇🥈🥉🏅', liste: '📋📝🧾', courriel: '✉', micro: '🎙🎤', etincelle: '🎉🥳🤩💎💥✨💯🔮🌊❄', cible: '🎯', fichier: '📄', calendrier: '📅🗓',
    couronne: '👑', crayon: '✎✏✍', eclair: '⚡', bouclier: '🛡', livre: '📖', reglages: '⚙', personne: '👤🧑', personnes: '👥🤝',
    lune: '🌙', soleil: '☀', envoi: '📤⬆', reception: '📥⬇', tourner: '🔄♻', son: '🔊', muet: '🔇🔕', pouce: '👍👏🙌🙏👋💪👀',
    etoile: '⭐★', immeuble: '🏢🏦💼', balai: '🧹', mobile: '📱', ampoule: '💡', loupe: '🔍', drapeau: '🏁🏷', horloge: '⏰⏸',
    interdit: '🚫⚖', clavier: '⌨', point: '🔴', carte: '💳', lien: '🔗', trombone: '📎', sortie: '🚪', visage: '😀😂😊😎', coeur: '❤', cle: '🔑🔢', boite: '📦'
  };
  const TEINTE = { '🥇': '#c99700', '🥈': '#8a8f98', '🥉': '#b06a35', '👑': '#e0a800', '🔴': '#e11d48', '🚨': '#e11d48' };
  const carte = new Map();
  Object.entries(PAR_NOM).forEach(([nom, liste]) => [...liste].forEach((c) => carte.set(c, nom)));
  const motif = new RegExp(`(${[...carte.keys()].join('|')})[\\uFE0F\\u200D]*`, 'gu');
  const teste = new RegExp(motif.source, 'u');
  // Ce qui appartient à la personne (messages, saisie, sélecteur d'emojis) reste tel quel
  const HORS = 'script, style, textarea, svg, title, [contenteditable="true"], [data-emoji], #chat-emoji-grid';

  function icone(c) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'kx-ico' })
      .forEach(([k, v]) => s.setAttribute(k, v));
    if (TEINTE[c]) s.style.color = TEINTE[c];
    s.innerHTML = T[carte.get(c)];
    return s;
  }
  function texte(noeud) {
    const parent = noeud.parentElement, t = noeud.nodeValue;
    if (!parent || !teste.test(t) || parent.closest(HORS)) return;
    if (parent.tagName === 'OPTION') {
      // Une liste n'accepte pas d'image. Sans « value », le texte est la donnée : on n'y touche pas
      if (parent.hasAttribute('value')) noeud.nodeValue = t.replace(motif, '').trim();
      return;
    }
    const morceaux = t.split(motif); // texte, emoji, texte, emoji…
    noeud.replaceWith(...morceaux.map((m, i) => (i % 2 ? icone(m) : m)).filter(Boolean));
  }
  function parcourir(racine) {
    if (racine.nodeType === 3) return texte(racine);
    if (racine.nodeType !== 1 || racine.closest(HORS)) return;
    const marche = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
    const noeuds = [];
    while (marche.nextNode()) noeuds.push(marche.currentNode);
    noeuds.forEach(texte);
  }
  new MutationObserver((changements) => changements.forEach((c) => {
    if (c.type === 'characterData') texte(c.target);
    else c.addedNodes.forEach(parcourir);
  })).observe(document.body, { childList: true, characterData: true, subtree: true });
  parcourir(document.body);
})();
