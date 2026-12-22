    // =========================================================================
    // NORMALISATION PHONÉTIQUE FRANÇAIS QUÉBÉCOIS & PARSEUR DE NOMBRES ENRICHI
    // =========================================================================
    function normalizePhoneticFr(str) {
      return String(str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/['’]/g, ' ')
        .replace(/[^a-z0-9\s-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function phoneticSkeletonFr(str) {
      return normalizePhoneticFr(str)
        .replace(/\s+/g, '')
        .replace(/ph/g, 'f')
        .replace(/qu/g, 'k')
        .replace(/c([eiy])/g, 's$1')
        .replace(/c/g, 'k')
        .replace(/g([ei])/g, 'j$1')
        .replace(/eau|au/g, 'o')
        .replace(/ai|ei|et|er|ez/g, 'e')
        .replace(/ou/g, 'u')
        .replace(/an|en|am|em/g, 'a')
        .replace(/in|ain|ein|yn/g, 'i')
        .replace(/on|om/g, 'o')
        .replace(/h/g, '')
        .replace(/(.)+/g, '$1');
    }

    function levenshteinDistance(a, b) {
      const s = normalizePhoneticFr(a);
      const t = normalizePhoneticFr(b);
      if (!s) return t.length;
      if (!t) return s.length;
      const dp = Array.from({ length: s.length + 1 }, (_, i) => [i]);
      for (let j = 1; j <= t.length; j++) dp[0][j] = j;
      for (let i = 1; i <= s.length; i++) {
        for (let j = 1; j <= t.length; j++) {
          const cost = s[i - 1] === t[j - 1] ? 0 : 1;
          dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        }
      }
      return dp[s.length][t.length];
    }

    function parseFrenchSpokenNumbers(text) {
      let s = String(text || '').toLowerCase()
        .replace(/ | /g, ' ')
        // Homophones québécois fréquents sur les chiffres dictés
        .replace(/(?:huile|huite)/g, 'huit')
        .replace(/(?:sang|sans|sent|sens)(?=\s*(?:dollars?|piastres?|mille|\d))/g, 'cent')
        .replace(/(?:dis|dit|dix)/g, 'dix')
        .replace(/(?:vin|vins|vain|vint)(?=\s*(?:mille|dollars?|piastres?|et|un|deux|trois|quatre|cinq|six|sept|huit|neuf|\d))/g, 'vingt')
        .replace(/(?:francs?|euros?|dollars?|piastres?|pellets?|cad|\$)/gi, ' ')
        // Décimales dictées explicitement (« virgule 50 », « point 75 », « et 50 sous », « et demi »)
        .replace(/(?:et\s+)?(\d{1,2})\s*(?:sous|cents?)/gi, '.$1')
        .replace(/\s*(?:virgule|point)\s*(\d{1,2})/gi, '.$1');

      // Regrouper les milliers avec espaces/virgules/points entre chiffres :
      // ex. "14 500" -> "14500", "12,500" -> "12500", "14.500" -> "14500"
      s = s.replace(/(\d{1,3})(?:[\s,.](\d{3}))+/g, (m) => m.replace(/[\s,.]+/g, ''));

      // Formes mixtes chiffres + mots en français québécois :
      // ex. "14 mille 500" -> "14500", "14 mille 5" -> "14500", "14 mille et demi" -> "14500", "14k" -> "14000"
      s = s
        .replace(/(\d+(?:\.\d+)?)\s*mille\s*et\s*demi/gi, (_, m) => String(Math.round(parseFloat(m) * 1000 + 500)))
        .replace(/(\d+)\s*mille\s*(\d{1,3})/gi, (_, m, rest) => {
          const rNum = parseInt(rest, 10);
          const add = rest.length === 1 ? rNum * 100 : rNum;
          return String(parseInt(m, 10) * 1000 + add);
        })
        .replace(/(\d+(?:\.\d+)?)\s*mille/gi, (_, m) => String(Math.round(parseFloat(m) * 1000)))
        .replace(/(\d+(?:\.\d+)?)\s*k/gi, (_, k) => String(Math.round(parseFloat(k) * 1000)))
        .replace(/(\d+)\s*cents?/gi, (_, c) => String(parseInt(c, 10) * 100));

      // Conversion complète des nombres écrits en toutes lettres (supporte septante/octante/nonante + formes composées)
      const units = {
        'zero': 0, 'zéro': 0, 'un': 1, 'une': 1, 'deux': 2, 'trois': 3, 'quatre': 4,
        'cinq': 5, 'six': 6, 'sept': 7, 'huit': 8, 'neuf': 9, 'dix': 10,
        'onze': 11, 'douze': 12, 'treize': 13, 'quatorze': 14, 'quinze': 15,
        'seize': 16, 'dix-sept': 17, 'dix sept': 17, 'dix-huit': 18, 'dix huit': 18,
        'dix-neuf': 19, 'dix neuf': 19, 'vingt': 20, 'vingts': 20, 'trente': 30, 'quarante': 40,
        'cinquante': 50, 'soixante': 60, 'septante': 70, 'soixante-dix': 70, 'soixante dix': 70,
        'octante': 80, 'huitante': 80, 'quatre-vingt': 80, 'quatre-vingts': 80, 'quatre vingt': 80,
        'nonante': 90, 'quatre-vingt-dix': 90, 'quatre vingt dix': 90
      };

      const wordGroupRegex = /((?:(?:zero|zéro|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|septante|octante|huitante|nonante|quatre-vingts?|quatre\s+vingts?|cents?|mille|et|demi|\d+)[\s-]*)+)/gi;
      s = s.replace(wordGroupRegex, (match) => {
        const clean = match.trim();
        if (!/(mille|cent|vingt|trente|quarante|cinquante|soixante|septante|octante|nonante|quatorze|quinze|douze|treize|seize|onze|dix|deux|trois|quatre|cinq|six|sept|huit|neuf)/i.test(clean)) {
          return match;
        }
        const tokens = clean.split(/[\s-]+/).filter(Boolean);
        let total = 0;
        let current = 0;
        let matchedAny = false;
        for (const tok of tokens) {
          if (tok === 'et') continue;
          if (tok === 'demi') {
            total += 500;
            matchedAny = true;
          } else if (/^\d+$/.test(tok)) {
            current += parseInt(tok, 10);
            matchedAny = true;
          } else if (tok === 'cent' || tok === 'cents') {
            current = (current === 0 ? 1 : current) * 100;
            matchedAny = true;
          } else if (tok === 'mille') {
            total += (current === 0 ? 1 : current) * 1000;
            current = 0;
            matchedAny = true;
          } else if (units[tok] !== undefined) {
            current += units[tok];
            matchedAny = true;
          }
        }
        return matchedAny ? ` ${total + current} ` : match;
      });

      // Raccourci québécois après conversion : "14 5" -> 14500, "14 500" -> 14500
      s = s
        .replace(/(\d{1,3})\s+(\d{3})/g, '$1$2')
        .replace(/(\d{1,2})\s+([1-9])/g, (_, thousands, hundredsDigit) => String(parseInt(thousands, 10) * 1000 + parseInt(hundredsDigit, 10) * 100));

      return s;
    }

    function flashVoiceFilledField(el) {
      if (!el) return;
      el.classList.add('ring-2', 'ring-emerald-500', 'bg-emerald-50/40');
      setTimeout(() => el.classList.remove('ring-2', 'ring-emerald-500', 'bg-emerald-50/40'), 1400);
    }

    function formatTitleCaseName(raw) {
      return String(raw || '')
        .trim()
        .split(/\s+/)
        .map(part => part.split('-').map(sub => sub ? (sub[0].toUpperCase() + sub.slice(1).toLowerCase()) : '').join('-'))
        .join(' ');
    }

    function matchExistingClientFuzzy(spokenClient, entId) {
      const clean = String(spokenClient || '').trim();
      if (!clean) return '';
      const normClean = normalizePhoneticFr(clean);
      const skelClean = phoneticSkeletonFr(clean);
      const pool = (state.clients || []).filter(c => !entId || String(c.entreprise_id) === String(entId));
      const allPool = pool.length ? pool : (state.clients || []);

      // 1. Correspondance exacte normalisée
      const exact = allPool.find(c => normalizePhoneticFr(c.nom) === normClean);
      if (exact) return exact.nom;

      // 2. Correspondance phonétique (ex. "Tremblé" -> "Tremblay", "Côté" -> "Coté", "Gauthier" -> "Gautier")
      if (skelClean.length >= 4) {
        const phoneticMatch = allPool.find(c => phoneticSkeletonFr(c.nom) === skelClean);
        if (phoneticMatch) return phoneticMatch.nom;
      }

      // 3. Correspondance floue par distance de Levenshtein (tolère 1 à 3 lettres selon la longueur)
      let bestMatch = null;
      let bestDist = Infinity;
      for (const c of allPool) {
        const cn = normalizePhoneticFr(c.nom);
        if (cn.length < 4) continue;
        if (cn.includes(normClean) || normClean.includes(cn)) return c.nom;
        const maxAllowed = cn.length >= 10 ? 3 : 2;
        const d = levenshteinDistance(cn, normClean);
        if (d <= maxAllowed && d < bestDist) {
          bestDist = d;
          bestMatch = c.nom;
        }
      }
      if (bestMatch) return bestMatch;

      return formatTitleCaseName(clean);
    }

    function matchEntrepriseFromAlternatives(alternativesList) {
      const entSel = document.getElementById('vente-entreprise');
      if (!entSel) return null;

      // Dictionnaire complet des variantes phonétiques québécoises pour chaque partenaire Korpo
      const entAliases = [
        {
          keys: [
            'toitex', 'toit ex', 'toit x', 'toit tex', 'toit tech', 'toitech', 'toiture', 'toi tex',
            'toit text', 'toit texte', 'toit', 'tex', 'twa tex', 'toithec', 'toitecs', 'toiteque', 'toitec'
          ],
          match: 'toitex'
        },
        {
          keys: [
            'maclim', 'ma clim', 'ma clime', 'mac lim', 'maclime', 'clim', 'clime', 'climatisation',
            'macleen', 'mcclim', 'ma clean', 'ma crime', 'ma clem', 'maclin', 'ma clin', 'maxime'
          ],
          match: 'maclim'
        },
        {
          keys: [
            'monspray', 'mon spray', 'mon spre', 'mons pre', 'spray', 'mon pre', 'mon pret',
            'mon sprey', 'mon esprit', 'mon sprait', 'mon sprais', 'mon sprey', 'mont spray', 'mon sprit'
          ],
          match: 'monspray'
        },
        {
          keys: [
            'verrevdm', 'verre vdm', 'vers vdm', 'vdm', 'v d m', 'cloture', 'verre', 'vers',
            'bden', 'bdm', 'vtm', 'vbm', 'verre v d m', 'vert vdm', 'ver vdm', 'vdm verre', 'pdm', 'fdm'
          ],
          match: 'verrevdm'
        },
        {
          keys: [
            'diamant pro', 'groupe diamant', 'diamant', 'diamants', 'pro', 'groupe diamant pro',
            'diamant pros', 'diamand', 'diament'
          ],
          match: 'diamant'
        },
        {
          keys: ['ornithorynque', 'ornitho', 'ornito'],
          match: 'ornithorynque'
        }
      ];

      for (const alt of alternativesList) {
        const normNoAcc = normalizePhoneticFr(alt);
        if (!normNoAcc) continue;
        for (const item of entAliases) {
          if (item.keys.some(k => normNoAcc.includes(k))) {
            for (const opt of entSel.options) {
              const optNorm = normalizePhoneticFr(opt.textContent);
              if (optNorm.includes(item.match)) return opt;
            }
          }
        }
      }

      // Recherche phonétique / Levenshtein sur toutes les options actives de la liste déroulante
      for (const alt of alternativesList) {
        const altNorm = normalizePhoneticFr(alt);
        const altSkel = phoneticSkeletonFr(alt);
        const words = altNorm.split(' ').filter(w => w.length >= 3);
        for (const opt of entSel.options) {
          const optNorm = normalizePhoneticFr(opt.textContent);
          const optSkel = phoneticSkeletonFr(opt.textContent);
          if (!optNorm) continue;
          if (optNorm.includes(altNorm) || altNorm.includes(optNorm)) return opt;
          if (optSkel && altSkel && (optSkel.includes(altSkel) || altSkel.includes(optSkel))) return opt;
          for (const w of words) {
            if (levenshteinDistance(w, optNorm) <= 2) return opt;
          }
        }
      }

      return null;
    }

    // Parseur intelligent d'une phrase complète (ex. "Toitex Jean Tremblay 14500 OTS dépôt reçu janvier contrat Est 3505")
    // Permet de dicter TOUTE la vente d'un seul trait, peu importe l'étape active !
    function parseFullSentenceSaleIntoForm(rawPhrase) {
      const original = String(rawPhrase || '').trim();
      if (!original) return { count: 0, summary: [] };
      const norm = normalizePhoneticFr(original);
      const filledSummary = [];

      // 1. Entreprise
      const matchedEnt = matchEntrepriseFromAlternatives([original]);
      const entSel = document.getElementById('vente-entreprise');
      if (matchedEnt && entSel) {
        entSel.value = matchedEnt.value;
        applyCompanyDepositRule();
        flashVoiceFilledField(entSel);
        filledSummary.push(matchedEnt.textContent.trim());
      }

      // 2. Montant (exclure les années 2025..2030 et numéros de contrat précédés de "est"/"contrat")
      const withoutContractAndYears = original
        .replace(/(?:est|contrat)\s*[-#:]?\s*[a-z0-9-]{2,15}/gi, ' ')
        .replace(/20(?:2[4-9]|3\d)/g, ' ');
      const numText = parseFrenchSpokenNumbers(withoutContractAndYears);
      const nums = Array.from(numText.matchAll(/(\d+(?:[.,]\d{1,2})?)/g))
        .map(m => parseAmount(m[1]))
        .filter(n => !isNaN(n) && n >= 50);
      if (nums.length) {
        const amount = Math.max(...nums);
        const valEl = document.getElementById('vente-valeur');
        if (valEl) {
          valEl.value = amount.toFixed(2).replace(/\.00$/, '');
          flashVoiceFilledField(valEl);
          filledSummary.push(fmtMoney(amount));
        }
      }

      // 3. Type OTS / Suivi
      const kpiSel = document.getElementById('vente-type-kpi');
      if (kpiSel) {
        if (/(?:suivi|suivis|relance)/i.test(norm)) {
          kpiSel.value = 'SUIVI';
          flashVoiceFilledField(kpiSel);
          filledSummary.push('Suivi');
        } else if (/(?:ots|o t s|au ts|hotesse|sur place|one time)/i.test(norm)) {
          kpiSel.value = 'OTS';
          flashVoiceFilledField(kpiSel);
          filledSummary.push('OTS');
        }
      }

      // 4. Statut dépôt
      const depotSel = document.getElementById('vente-statut-depot');
      if (depotSel && !depotSel.disabled) {
        if (/(?:depot recu|recu|recue|paye|virement|interac|cheque|acompte)/i.test(norm) && !/(?:pas recu|a confirmer|non recu)/i.test(norm)) {
          depotSel.value = 'depot_recu';
          flashVoiceFilledField(depotSel);
          filledSummary.push('Dépôt reçu');
        } else if (/(?:a confirmer|confirmer|attente|pas recu)/i.test(norm)) {
          depotSel.value = 'a_confirmer';
          flashVoiceFilledField(depotSel);
          filledSummary.push('À confirmer');
        }
      }

      // 5. Mois de paiement de la commission (si un mois est mentionné dans la phrase)
      const monthTokens = [
        { num: 1, keys: ['janvier', 'janv'] },
        { num: 2, keys: ['fevrier', 'fevr'] },
        { num: 3, keys: ['mars'] },
        { num: 4, keys: ['avril', 'avr'] },
        { num: 5, keys: ['mai'] },
        { num: 6, keys: ['juin'] },
        { num: 7, keys: ['juillet', 'juill'] },
        { num: 8, keys: ['aout'] },
        { num: 9, keys: ['septembre', 'sept'] },
        { num: 10, keys: ['octobre', 'oct'] },
        { num: 11, keys: ['novembre', 'nov'] },
        { num: 12, keys: ['decembre', 'dec'] }
      ];
      const foundMonth = monthTokens.find(mt => mt.keys.some(k => new RegExp(`\b${k}\b`, 'i').test(norm)));
      if (foundMonth) {
        const moisEl = document.getElementById('vente-mois-comm');
        const [curY, curM] = currentMonthStr.split('-').map(Number);
        const yearMatch = norm.match(/(20\d{2})/);
        let targetYear = yearMatch ? parseInt(yearMatch[1], 10) : curY;
        if (!yearMatch && foundMonth.num < curM) targetYear = curY + 1;
        const resolvedYm = `${targetYear}-${String(foundMonth.num).padStart(2, '0')}`;
        if (moisEl) {
          moisEl.value = resolvedYm;
          flashVoiceFilledField(moisEl);
          filledSummary.push(formatYearMonthLabelFr(resolvedYm));
        }
      }

      // 6. Numéro de contrat (ex. Est3505 / Est 3505 / contrat 1234)
      const contractMatch = original.match(/(?:est|contrat)\s*[-#:]?\s*([a-z0-9-]{2,15})/i);
      if (contractMatch) {
        const noteEl = document.getElementById('vente-note');
        const cCode = contractMatch[0].replace(/^est\s+/i, 'Est').replace(/^contrat\s*[:#-]?\s*/i, '');
        if (noteEl && cCode) {
          noteEl.value = cCode;
          flashVoiceFilledField(noteEl);
          filledSummary.push(`Contrat ${cCode}`);
        }
      }

      // 7. Client : isoler les mots restants qui ne sont ni la compagnie, ni un nombre, ni un mot-clé
      let clientCandidate = original
        .replace(/(?:toitex|toit\s*ex|maclim|ma\s*clim|monspray|mon\s*spray|verrevdm|verre\s*vdm|vdm|groupe\s*diamant\s*pro|diamant\s*pro|ornithorynque)/gi, ' ')
        .replace(/(?:vente|vendu|pour|client|cliente|chez|montant|avant\s*taxes|dollars?|piastres?|cad|ots|o\.t\.s|suivi|depot|dépôt|recu|reçu|a\s*confirmer|à\s*confirmer|contrat|est\s*\d+|janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre|mille|cents?|vingt|trente|quarante|cinquante|soixante|quatre-vingt|quatorze|quinze|douze|treize|seize|onze|dix)/gi, ' ')
        .replace(/[\d$.,]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (clientCandidate.length >= 3) {
        const entId = entSel?.value || '';
        const formattedCli = matchExistingClientFuzzy(clientCandidate, entId);
        const cliEl = document.getElementById('vente-client-nom');
        if (cliEl && formattedCli) {
          cliEl.value = formattedCli;
          flashVoiceFilledField(cliEl);
          filledSummary.push(formattedCli);
        }
      }

      if (typeof updateDrawerCommissionPreview === 'function') updateDrawerCommissionPreview();
      return { count: filledSummary.length, summary: filledSummary };
    }

    window.applyManualVoiceText = () => {
      const inEl = document.getElementById('voice-sale-manual-input');
      const val = (inEl?.value || '').trim();
      if (!val) return toast('Dictez ou écrivez une vente dans le champ.', 'error');

      const wordsCount = val.split(/\s+/).length;
      if (wordsCount >= 3) {
        const multi = parseFullSentenceSaleIntoForm(val);
        if (multi.count >= 2) {
          inEl.value = '';
          const sEl = document.getElementById('voice-sale-summary');
          const stEl = document.getElementById('voice-sale-status');
          if (sEl) sEl.textContent = `✓ Rempli : ${multi.summary.join(' • ')}`;
          if (stEl) stEl.textContent = '✅ Vente remplie automatiquement !';
          toast(`✓ ${multi.count} champs remplis automatiquement`);
          return;
        }
      }

      const res = applySingleStepVoiceAnswer(currentVoiceStepIdx, [val]);
      if (res.ok) {
        inEl.value = '';
        if (currentVoiceStepIdx < VOICE_SALE_STEPS.length - 1) {
          currentVoiceStepIdx++;
          updateVoiceStepUI();
          speakVoiceAssistantPrompt(`${res.spokenAck ? res.spokenAck + '. ' : ''}${VOICE_SALE_STEPS[currentVoiceStepIdx].spokenPrompt}`);
        } else {
          const stEl = document.getElementById('voice-sale-status');
          if (stEl) stEl.textContent = '✓ Formulaire complété ! Vérifiez et enregistrez.';
          speakVoiceAssistantPrompt(`${res.spokenAck ? res.spokenAck + '. ' : ''}Formulaire prêt.`);
        }
      } else {
        toast('Réponse non reconnue pour cette étape.', 'error');
      }
    };

    function applySingleStepVoiceAnswer(stepIdx, rawAlternatives) {
      const alts = Array.isArray(rawAlternatives)
        ? rawAlternatives.map(x => String(x || '').trim()).filter(Boolean)
        : [String(rawAlternatives || '').trim()].filter(Boolean);
      const step = VOICE_SALE_STEPS[stepIdx];
      if (!step || !alts.length) return { ok: false, spokenAck: '' };

      const primaryOriginal = alts[0];
      const summaryEl = document.getElementById('voice-sale-summary');

      if (alts.some(a => /^(?:passer|passe|suivant|prochain|skip)$/i.test(normalizePhoneticFr(a)))) {
        if (summaryEl) summaryEl.textContent = 'Étape passée';
        return { ok: true, spokenAck: 'Passé' };
      }

      if (step.key === 'entreprise') {
        const entSel = document.getElementById('vente-entreprise');
        const matchedOpt = matchEntrepriseFromAlternatives(alts);
        if (entSel && matchedOpt) {
          entSel.value = matchedOpt.value;
          applyCompanyDepositRule();
          flashVoiceFilledField(entSel);
          if (typeof updateDrawerCommissionPreview === 'function') updateDrawerCommissionPreview();
          const label = matchedOpt.textContent.trim();
          if (summaryEl) summaryEl.textContent = `✓ Entreprise : ${label}`;
          return { ok: true, spokenAck: label };
        }
        return { ok: false, spokenAck: '' };
      }

      if (step.key === 'client') {
        const cleanedClient = primaryOriginal
          .replace(/^(?:le\s+client\s+est|client|cliente|nom\s+du\s+client|c'est|c\s+est|pour|chez|monsieur|madame|m\.|mme)\s+/i, '')
          .replace(/[.,!?]+$/g, '')
          .trim();
        if (cleanedClient.length < 2) return { ok: false, spokenAck: '' };
        const entId = document.getElementById('vente-entreprise')?.value || '';
        const formattedClient = matchExistingClientFuzzy(cleanedClient, entId);
        const cliEl = document.getElementById('vente-client-nom');
        if (cliEl) {
          cliEl.value = formattedClient;
          flashVoiceFilledField(cliEl);
        }
        if (typeof updateDrawerCommissionPreview === 'function') updateDrawerCommissionPreview();
        if (summaryEl) summaryEl.textContent = `✓ Client : ${formattedClient}`;
        return { ok: true, spokenAck: formattedClient };
      }

      if (step.key === 'montant') {
        for (const alt of alts) {
          const normalized = parseFrenchSpokenNumbers(alt);
          const rawMatches = Array.from(normalized.matchAll(/(\d+(?:\.\d{1,2})?)/g))
            .map(m => parseFloat(m[1]))
            .filter(n => !isNaN(n) && n > 0);

          if (rawMatches.length) {
            let amount = 0;
            if (rawMatches.length === 2 && rawMatches[0] >= 1 && rawMatches[0] <= 999 && rawMatches[1] >= 100 && rawMatches[1] <= 999) {
              amount = rawMatches[0] * 1000 + rawMatches[1];
            } else {
              amount = Math.max(...rawMatches);
            }
            amount = Math.round(amount * 100) / 100;

            const valEl = document.getElementById('vente-valeur');
            if (valEl) {
              valEl.value = amount.toFixed(2).replace(/\.00$/, '');
              flashVoiceFilledField(valEl);
            }
            if (typeof updateDrawerCommissionPreview === 'function') updateDrawerCommissionPreview();
            if (summaryEl) summaryEl.textContent = `✓ Montant : ${fmtMoney(amount)}`;
            const spokenAmt = `${Math.round(amount) === amount ? amount : amount.toFixed(2).replace('.', ' virgule ')} dollars`;
            return { ok: true, spokenAck: spokenAmt };
          }
        }
        return { ok: false, spokenAck: '' };
      }

      if (step.key === 'type_kpi') {
        const kpiSel = document.getElementById('vente-type-kpi');
        if (!kpiSel) return { ok: false, spokenAck: '' };
        for (const alt of alts) {
          const n = normalizePhoneticFr(alt);
          const compact = n.replace(/\s+/g, '');
          if (n.includes('suivi') || n.includes('relance') || n.includes('suivre') || compact.includes('suivi') || compact.includes('suivie')) {
            kpiSel.value = 'SUIVI';
            flashVoiceFilledField(kpiSel);
            if (summaryEl) summaryEl.textContent = '✓ Type : Suivi';
            return { ok: true, spokenAck: 'Suivi' };
          }
          if (
            compact.includes('ots') ||
            compact.includes('auts') ||
            compact.includes('hautes') ||
            compact.includes('hotesse') ||
            compact.includes('hotes') ||
            compact.includes('otes') ||
            compact.includes('autes') ||
            n.includes('o t s') ||
            n.includes('au ts') ||
            n.includes('aux ts') ||
            n.includes('sur place') ||
            n.includes('one time') ||
            /(?:ots|ts|auto|eau|haut|os)/i.test(n)
          ) {
            kpiSel.value = 'OTS';
            flashVoiceFilledField(kpiSel);
            if (summaryEl) summaryEl.textContent = '✓ Type : OTS';
            return { ok: true, spokenAck: 'O T S' };
          }
        }
        return { ok: false, spokenAck: '' };
      }

      if (step.key === 'depot') {
        const depotSel = document.getElementById('vente-statut-depot');
        if (!depotSel) return { ok: false, spokenAck: '' };
        if (companyNoDeposit()) {
          applyCompanyDepositRule();
          flashVoiceFilledField(depotSel);
          if (summaryEl) summaryEl.textContent = '✓ Dépôt : aucun requis (entreprise)';
          return { ok: true, spokenAck: 'Aucun dépôt requis' };
        }
        for (const alt of alts) {
          const n = normalizePhoneticFr(alt);
          if (/(?:aucun depot|sans depot|pas de depot|depot non requis|non requis|pas requis|aucun requis)/i.test(n)) {
            depotSel.value = 'a_confirmer';
            applyCompanyDepositRule();
            flashVoiceFilledField(depotSel);
            if (summaryEl) summaryEl.textContent = '✓ Dépôt : À confirmer (cette entreprise exige un dépôt)';
            return { ok: true, spokenAck: 'Cette entreprise exige un dépôt, noté à confirmer' };
          }
          if (/(?:confirmer|non|pas|aucun|attente|venir|pas recu|non recu)/i.test(n)) {
            depotSel.value = 'a_confirmer';
            flashVoiceFilledField(depotSel);
            if (summaryEl) summaryEl.textContent = '✓ Dépôt : À confirmer';
            return { ok: true, spokenAck: 'À confirmer' };
          }
          if (/(?:recu|recue|ressu|fait|paye|oui|virement|interac|cheque|acompte|depot recu|ok)/i.test(n)) {
            depotSel.value = 'depot_recu';
            flashVoiceFilledField(depotSel);
            if (summaryEl) summaryEl.textContent = '✓ Dépôt : Dépôt reçu';
            return { ok: true, spokenAck: 'Dépôt reçu' };
          }
        }
        return { ok: false, spokenAck: '' };
      }

      if (step.key === 'mois_comm') {
        const moisEl = document.getElementById('vente-mois-comm');
        if (!moisEl) return { ok: false, spokenAck: '' };
        const baseYm = moisEl.value || currentMonthStr;
        const [curY, curM] = currentMonthStr.split('-').map(Number);

        const monthTokens = [
          { num: 1, keys: ['janvier', 'janv'] },
          { num: 2, keys: ['fevrier', 'fevr'] },
          { num: 3, keys: ['mars'] },
          { num: 4, keys: ['avril', 'avr'] },
          { num: 5, keys: ['mai'] },
          { num: 6, keys: ['juin'] },
          { num: 7, keys: ['juillet', 'juill'] },
          { num: 8, keys: ['aout'] },
          { num: 9, keys: ['septembre', 'sept'] },
          { num: 10, keys: ['octobre', 'oct'] },
          { num: 11, keys: ['novembre', 'nov'] },
          { num: 12, keys: ['decembre', 'dec'] }
        ];

        for (const alt of alts) {
          const rawTrim = String(alt || '').trim();
          const n = normalizePhoneticFr(rawTrim);
          let resolvedYm = '';

          if (/^\d{4}-(?:0[1-9]|1[0-2])$/.test(rawTrim)) {
            resolvedYm = rawTrim;
          } else if (/(?:ce mois|mois ci|courant|actuel|maintenant|meme mois|oui|ok)/i.test(n)) {
            resolvedYm = baseYm;
          } else if (/(?:mois prochain|prochain mois|suivant)/i.test(n)) {
            const dNext = new Date(curY, curM, 1);
            resolvedYm = `${dNext.getFullYear()}-${String(dNext.getMonth() + 1).padStart(2, '0')}`;
          } else {
            const foundMonth = monthTokens.find(mt => mt.keys.some(k => new RegExp(`\b${k}\b`, 'i').test(n)));
            if (foundMonth) {
              const yearMatch = n.match(/(20\d{2})/);
              let targetYear = yearMatch ? parseInt(yearMatch[1], 10) : curY;
              if (!yearMatch && foundMonth.num < curM) {
                targetYear = curY + 1;
              }
              resolvedYm = `${targetYear}-${String(foundMonth.num).padStart(2, '0')}`;
            }
          }

          if (resolvedYm) {
            moisEl.value = resolvedYm;
            flashVoiceFilledField(moisEl);
            if (typeof updateDrawerCommissionPreview === 'function') updateDrawerCommissionPreview();
            const spokenMonth = formatYearMonthLabelFr(resolvedYm);
            if (summaryEl) summaryEl.textContent = `✓ Paiement : ${spokenMonth}`;
            return { ok: true, spokenAck: spokenMonth };
          }
        }
        return { ok: false, spokenAck: '' };
      }

      if (step.key === 'note') {
        const noteEl = document.getElementById('vente-note');
        if (alts.some(a => /^(?:aucun|aucune|rien|non|pas de note|pas de contrat|zero|effacer|vider)$/i.test(normalizePhoneticFr(a)))) {
          if (noteEl) {
            noteEl.value = '';
            flashVoiceFilledField(noteEl);
          }
          if (summaryEl) summaryEl.textContent = '✓ Aucun contrat / note (champ vidé)';
          return { ok: true, spokenAck: 'Aucun' };
        }
        let cleanNote = primaryOriginal
          .replace(/^(?:numero\s+de\s+contrat|numéro\s+de\s+contrat|contrat|note)\s*[:\-]?\s*/i, '')
          .replace(/[.,!?]+$/g, '')
          .trim();
        if (/^est\s+\d+$/i.test(cleanNote)) {
          cleanNote = cleanNote.replace(/^est\s+/i, 'Est');
        }
        if (cleanNote && noteEl) {
          noteEl.value = cleanNote;
          flashVoiceFilledField(noteEl);
          if (summaryEl) summaryEl.textContent = `✓ Note : ${cleanNote}`;
          return { ok: true, spokenAck: cleanNote };
        }
        return { ok: false, spokenAck: '' };
      }

      return { ok: false, spokenAck: '' };
    }

    function handleStepRecognizedAlternatives(alternativesList) {
      if (!alternativesList || !alternativesList.length) return;
      clearTimeout(voiceInterimIdleTimer);
      const statusEl = document.getElementById('voice-sale-status');

      // Détecter automatiquement si l'utilisateur a dicté toute sa vente d'une traite (ex. "Toitex Jean Tremblay 14500 OTS")
      if (alternativesList[0].split(/\s+/).length >= 4) {
        const multi = parseFullSentenceSaleIntoForm(alternativesList[0]);
        if (multi.count >= 3) {
          stopVoiceSaleDictation(true);
          if (statusEl) statusEl.textContent = `✅ Vente complète remplie (${multi.summary.join(' • ')})`;
          speakVoiceAssistantPrompt('Vente remplie dans le formulaire. Appuyez sur enregistrer.');
          return;
        }
      }

      const res = applySingleStepVoiceAnswer(currentVoiceStepIdx, alternativesList);

      if (res.ok) {
        if (activeVoiceRecognition) {
          try { activeVoiceRecognition.onend = null; activeVoiceRecognition.stop(); } catch (e) {}
          activeVoiceRecognition = null;
        }
        clearTimeout(voiceStepAdvanceTimer);
        voiceStepAdvanceTimer = setTimeout(() => {
          if (!isVoiceListening) return;
          if (currentVoiceStepIdx < VOICE_SALE_STEPS.length - 1) {
            currentVoiceStepIdx++;
            // Sauter automatiquement l'étape Dépôt si l'entreprise n'en exige aucun !
            if (VOICE_SALE_STEPS[currentVoiceStepIdx]?.key === 'depot' && companyNoDeposit()) {
              applyCompanyDepositRule();
              if (currentVoiceStepIdx < VOICE_SALE_STEPS.length - 1) currentVoiceStepIdx++;
            }
            startListeningForCurrentStep(true, res.spokenAck);
          } else {
            stopVoiceSaleDictation(true);
            if (statusEl) statusEl.textContent = '✅ Dictée terminée ! Vérifiez et cliquez sur Enregistrer.';
            const entNom = document.getElementById('vente-entreprise')?.selectedOptions?.[0]?.textContent?.trim() || '';
            const cliNom = document.getElementById('vente-client-nom')?.value?.trim() || '';
            const valNum = parseFloat(document.getElementById('vente-valeur')?.value || '0') || 0;
            const recaps = [];
            if (res.spokenAck) recaps.push(res.spokenAck + '.');
            recaps.push(`Vente prête : ${entNom}, client ${cliNom}, ${Math.round(valNum)} dollars.`);
            speakVoiceAssistantPrompt(recaps.join(' '));
          }
        }, 220);
      } else {
        if (activeVoiceRecognition) {
          try { activeVoiceRecognition.onend = null; activeVoiceRecognition.stop(); } catch (e) {}
          activeVoiceRecognition = null;
        }
        if (statusEl) statusEl.textContent = `⚠️ Non compris (« ${alternativesList[0]} ») — répétez ou touchez un choix ci-dessus`;
        speakVoiceAssistantPrompt(`Répétez. ${VOICE_SALE_STEPS[currentVoiceStepIdx].spokenPrompt}`, () => {
          if (isVoiceListening) beginMicrophoneRecognitionForCurrentStep();
        });
      }
    }

    function openKeyboardDictationFallback(reasonMsg = '') {
      stopVoiceSaleDictation();
      const liveBox = document.getElementById('voice-sale-live-box');
      const mBox = document.getElementById('voice-sale-manual-box');
      const statusEl = document.getElementById('voice-sale-status');
      const mInput = document.getElementById('voice-sale-manual-input');
      if (liveBox) liveBox.classList.remove('hidden');
      if (mBox) mBox.classList.remove('hidden');
      updateVoiceStepUI();
      if (statusEl && reasonMsg) statusEl.textContent = reasonMsg;
      if (mInput) {
        mInput.placeholder = 'Appuyez sur le micro 🎤 de votre clavier iPhone/Android et dictez toute la vente...';
        mInput.focus();
      }
    }

    function beginMicrophoneRecognitionForCurrentStep() {
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRec || !isVoiceListening) return;

      if (activeVoiceRecognition) {
        try { activeVoiceRecognition.onend = null; activeVoiceRecognition.stop(); } catch (e) {}
        activeVoiceRecognition = null;
      }

      const recognition = new SpeechRec();
      recognition.lang = voicePreferredLang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 8;

      activeVoiceRecognition = recognition;
      voiceLastHeardText = '';

      const statusEl = document.getElementById('voice-sale-status');
      const transcriptEl = document.getElementById('voice-sale-transcript');
      if (statusEl) statusEl.textContent = `🔴 Micro actif (${voicePreferredLang}) : ${VOICE_SALE_STEPS[currentVoiceStepIdx].hint}`;
      if (transcriptEl) transcriptEl.textContent = '';

      let hasProcessedFinal = false;

      recognition.onresult = (event) => {
        if (isVoiceSpeaking || hasProcessedFinal) return;
        let interim = '';
        let finalAlternatives = [];

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const resItem = event.results[i];
          if (resItem.isFinal) {
            for (let a = 0; a < resItem.length; a++) {
              const t = String(resItem[a].transcript || '').trim();
              if (t && !finalAlternatives.includes(t)) finalAlternatives.push(t);
            }
          } else {
            interim += resItem[0].transcript;
          }
        }

        const displayHeard = (finalAlternatives[0] || interim).trim();
        if (displayHeard) {
          voiceLastHeardText = displayHeard;
          if (transcriptEl) transcriptEl.textContent = `« ${displayHeard} »`;
        }

        if (finalAlternatives.length > 0) {
          hasProcessedFinal = true;
          handleStepRecognizedAlternatives(finalAlternatives);
        } else if (interim.trim()) {
          // Si la réponse intermédiaire correspond déjà sans ambiguïté sur les étapes fermées (entreprise, OTS/Suivi, dépôt, mois), valider plus vite (650ms) au lieu d'attendre 1,3s
          const stepKey = VOICE_SALE_STEPS[currentVoiceStepIdx]?.key || '';
          const isClosedChoiceStep = ['entreprise', 'type_kpi', 'depot', 'mois_comm'].includes(stepKey);
          const idleDelayMs = isClosedChoiceStep ? 680 : 1150;
          clearTimeout(voiceInterimIdleTimer);
          const capturedInterim = interim.trim();
          voiceInterimIdleTimer = setTimeout(() => {
            if (!hasProcessedFinal && isVoiceListening && !isVoiceSpeaking && capturedInterim) {
              hasProcessedFinal = true;
              handleStepRecognizedAlternatives([capturedInterim]);
            }
          }, idleDelayMs);
        }
      };

      recognition.onerror = (event) => {
        clearTimeout(voiceInterimIdleTimer);
        if (event.error === 'language-not-supported' && voicePreferredLang === 'fr-CA') {
          voicePreferredLang = 'fr-FR';
          if (isVoiceListening) beginMicrophoneRecognitionForCurrentStep();
          return;
        }
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          openKeyboardDictationFallback('🎙️ Micro navigateur bloqué sur cet appareil — utilisez le micro du clavier ci-dessous');
          return;
        }
        if (event.error === 'no-speech' && isVoiceListening) {
          if (statusEl) statusEl.textContent = `⏳ Aucune voix captée — parlez ou utilisez le micro clavier ⌨️`;
        }
      };

      recognition.onend = () => {
        clearTimeout(voiceInterimIdleTimer);
        if (!hasProcessedFinal && voiceLastHeardText.trim() && isVoiceListening && !isVoiceSpeaking) {
          hasProcessedFinal = true;
          handleStepRecognizedAlternatives([voiceLastHeardText.trim()]);
          return;
        }
        if (isVoiceListening && !isVoiceSpeaking && !hasProcessedFinal) {
          try { recognition.start(); } catch (e) { openKeyboardDictationFallback('🎙️ Utilisez le micro de votre clavier ci-dessous'); }
        }
      };

      try {
        recognition.start();
      } catch (e) {
        openKeyboardDictationFallback('🎙️ Utilisez le micro de votre clavier ci-dessous');
      }
    }

    function startListeningForCurrentStep(speakQuestion = true, prefixAck = '') {
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRec) {
        openKeyboardDictationFallback('🎙️ Utilisez le micro 🎤 de votre clavier iPhone/Android ci-dessous');
        return;
      }

      if (activeVoiceRecognition) {
        try { activeVoiceRecognition.onend = null; activeVoiceRecognition.stop(); } catch (e) {}
        activeVoiceRecognition = null;
      }

      isVoiceListening = true;

      const btn = document.getElementById('btn-voice-sale-toggle');
      const iconEl = document.getElementById('voice-sale-btn-icon');
      const lblEl = document.getElementById('voice-sale-btn-label');
      const liveBox = document.getElementById('voice-sale-live-box');
      const mBox = document.getElementById('voice-sale-manual-box');
      const transcriptEl = document.getElementById('voice-sale-transcript');

      if (btn) {
        btn.classList.remove('bg-indigo-600', 'hover:bg-indigo-700');
        btn.classList.add('bg-rose-600', 'hover:bg-rose-700', 'animate-pulse');
      }
      if (iconEl) iconEl.textContent = '⏹️';
      if (lblEl) lblEl.textContent = 'Arrêter';
      if (liveBox) liveBox.classList.remove('hidden');
      if (mBox) mBox.classList.remove('hidden');
      updateVoiceStepUI();
      if (transcriptEl) transcriptEl.textContent = '';

      if (speakQuestion && !voiceMuted && 'speechSynthesis' in window) {
        const stepObj = VOICE_SALE_STEPS[currentVoiceStepIdx];
        const phrase = prefixAck ? `${prefixAck}. ${stepObj.spokenPrompt}` : stepObj.spokenPrompt;
        speakVoiceAssistantPrompt(phrase, () => {
          if (isVoiceListening) beginMicrophoneRecognitionForCurrentStep();
        });
      } else {
        playSoftVoiceBeep(740);
        beginMicrophoneRecognitionForCurrentStep();
      }
    }

    window.toggleVoiceSaleDictation = () => {
      if (isVoiceListening) {
        stopVoiceSaleDictation();
        const stEl = document.getElementById('voice-sale-status');
        if (stEl) stEl.textContent = '⏸️ Dictée en pause';
        return;
      }
      if (currentVoiceStepIdx >= VOICE_SALE_STEPS.length) currentVoiceStepIdx = 0;
      startListeningForCurrentStep(true);
    };

    // Validation automatique dès qu'on dicte via le micro natif Siri / Gboard dans `#voice-sale-manual-input`
    let manualDictationAutoTimer = null;
    document.getElementById('voice-sale-manual-input')?.addEventListener('input', (e) => {
      clearTimeout(manualDictationAutoTimer);
      const val = String(e.target.value || '').trim();
      if (!val) return;
      if (val.split(/\s+/).length >= 3) {
        manualDictationAutoTimer = setTimeout(() => {
          applyManualVoiceText();
        }, 1050);
      }
    });

    const drawer = document.getElementById('sale-drawer-backdrop');
    function openNewSaleDrawer() {
      document.getElementById('vente-edit-id').value = '';
      if (document.getElementById('vente-rate-mode')) document.getElementById('vente-rate-mode').value = 'auto';
      document.getElementById('drawer-title').textContent = currentProfile?.role === 'admin' ? 'Enregistrer une nouvelle vente' : 'Déclarer une vente';
      document.getElementById('drawer-subtitle').textContent = 'Votre commission et le tableau KPI se mettent à jour automatiquement';
      document.getElementById('btn-submit-drawer').textContent = 'Enregistrer la vente';
      korpoSafe('populateDrawerSelects', () => populateDrawerSelects());
      const nowLive = new Date();
      const liveDateStr = `${nowLive.getFullYear()}-${String(nowLive.getMonth() + 1).padStart(2, '0')}-${String(nowLive.getDate()).padStart(2, '0')}`;
      document.getElementById('vente-date').value = liveDateStr;
      document.getElementById('vente-mois-comm').value = liveDateStr.slice(0, 7);
      document.getElementById('vente-client-nom').value = '';
      document.getElementById('vente-valeur').value = '';
      document.getElementById('vente-note').value = '';
      document.getElementById('vente-statut-depot').value = 'a_confirmer';
      document.getElementById('vente-statut-paiement').value = 'non_paye';
      window._editingOriginalHadProof = false;
      const hitCb = document.getElementById('vente-is-hit');
      if (hitCb) hitCb.checked = false;
      const hitBearerSel = document.getElementById('vente-hit-bearer');
      if (hitBearerSel) hitBearerSel.value = 'both';
      const hitAmtIn = document.getElementById('vente-hit-amount');
      if (hitAmtIn) hitAmtIn.value = '';
      const hitAmtRepIn = document.getElementById('vente-hit-amount-rep');
      if (hitAmtRepIn) hitAmtRepIn.value = '';
      const hitAmtOliIn = document.getElementById('vente-hit-amount-oli');
      if (hitAmtOliIn) hitAmtOliIn.value = '';
      pendingProofDataUrl = '';
      const pfIn = document.getElementById('vente-proof-file');
      if (pfIn) pfIn.value = '';
      const cmIn = document.getElementById('vente-camera-input');
      if (cmIn) cmIn.value = '';
      document.getElementById('vente-proof-preview-box')?.classList.add('hidden');
      document.getElementById('btn-clear-proof')?.classList.add('hidden');
      document.getElementById('vente-proof-status')?.classList.add('hidden');
      stopVoiceSaleDictation();
      clearVoiceSaleTranscript();
      document.getElementById('voice-sale-live-box')?.classList.add('hidden');
      document.getElementById('voice-sale-manual-box')?.classList.add('hidden');
      drawer.classList.remove('hidden');
      updateDrawerCommissionPreview();
    }
    document.getElementById('btn-open-drawer')?.addEventListener('click', openNewSaleDrawer);
    document.getElementById('btn-rep-open-drawer')?.addEventListener('click', openNewSaleDrawer);
    document.getElementById('btn-mobile-fab-sale')?.addEventListener('click', openNewSaleDrawer);
    document.getElementById('btn-close-drawer')?.addEventListener('click', () => { stopVoiceSaleDictation(); drawer.classList.add('hidden'); });
    document.getElementById('btn-cancel-drawer')?.addEventListener('click', () => { stopVoiceSaleDictation(); drawer.classList.add('hidden'); });
    drawer.addEventListener('click', (e) => { if (e.target === drawer) { stopVoiceSaleDictation(); drawer.classList.add('hidden'); } });

    document.getElementById('btn-close-payslip')?.addEventListener('click', () => document.getElementById('payslip-modal').classList.add('hidden'));

    const userMenuBtn = document.getElementById('btn-user-menu');
    const userMenuDropdown = document.getElementById('user-menu-dropdown');
    if (userMenuBtn && userMenuDropdown) {
      userMenuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        userMenuDropdown.classList.toggle('hidden');
      });
      document.addEventListener('click', (e) => {
        if (!userMenuDropdown.contains(e.target) && !userMenuBtn.contains(e.target)) {
          userMenuDropdown.classList.add('hidden');
        }
      });
    }

    const pwdModal = document.getElementById('pwd-modal');
    document.getElementById('btn-open-pwd')?.addEventListener('click', () => {
      userMenuDropdown?.classList.add('hidden');
      pwdModal.classList.remove('hidden');
    });
    document.getElementById('btn-close-pwd')?.addEventListener('click', () => pwdModal.classList.add('hidden'));
    document.getElementById('btn-cancel-pwd')?.addEventListener('click', () => pwdModal.classList.add('hidden'));
    document.getElementById('form-change-pwd')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const p1 = document.getElementById('new-pwd-1').value;
      const p2 = document.getElementById('new-pwd-2').value;
      if (p1 !== p2) return toast('Les deux mots de passe ne correspondent pas.', 'error');
      const { error } = await sb.auth.updateUser({ password: p1 });
      if (error) return toast(error.message, 'error');
      // Le nouveau mot de passe n'est jamais mémorisé dans le navigateur
      document.getElementById('new-pwd-1').value = '';
      document.getElementById('new-pwd-2').value = '';
      pwdModal.classList.add('hidden');
      toast('Mot de passe mis à jour avec succès');
    });

    ['vente-rep', 'vente-entreprise', 'vente-client-nom', 'vente-valeur', 'vente-mois-comm', 'vente-date'].forEach(id => {
      const el = document.getElementById(id);
      el.addEventListener('input', updateDrawerCommissionPreview);
      el.addEventListener('keyup', updateDrawerCommissionPreview);
      el.addEventListener('change', updateDrawerCommissionPreview);
    });

    document.getElementById('select-all-ventes')?.addEventListener('change', (e) => {
      const checked = e.target.checked;
      currentFilteredAdminSales.forEach(v => {
        if (checked) selectedSaleIds.add(v.id);
        else selectedSaleIds.delete(v.id);
      });
      document.querySelectorAll('.sale-row-cb').forEach(cb => cb.checked = checked);
      updateBulkBar();
    });

    document.getElementById('config-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      lsSet('korpo_sb_url', document.getElementById('cfg-url').value.trim());
      lsSet('korpo_sb_key', document.getElementById('cfg-key').value.trim());
      initApp();
    });

