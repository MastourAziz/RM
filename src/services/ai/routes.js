const express = require('express');
const router = express.Router();
const pool = require('../../config/db');
const auth = require('../../middleware/auth');

// ═══════════════════════════════════════════════════════════════
//  LEVEL 1 — TEXT NORMALIZATION
// ═══════════════════════════════════════════════════════════════
function normalize(text) {
  return text.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^\w\s€]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ═══════════════════════════════════════════════════════════════
//  LEVEL 2 — NEGATION DETECTION (verbessert)
//  Prüft ein 8-Wort-Fenster VOR und NACH dem Keyword
// ═══════════════════════════════════════════════════════════════
function isNegated(text, keyword, windowSize = 8) {
  const negations = [
    'nicht', 'kein', 'keine', 'keinen', 'keinem', 'keiner',
    'nie', 'niemals', 'ohne', 'weder', 'non', 'no'
  ];
  const words = text.split(' ');

  // Suche alle Vorkommen des Keywords
  for (let i = 0; i < words.length; i++) {
    if (words[i].includes(keyword)) {
      // Fenster VOR dem Keyword
      const start = Math.max(0, i - windowSize);
      const before = words.slice(start, i);
      if (negations.some(neg => before.includes(neg))) return true;

      // Fenster NACH dem Keyword (für "Rauchen ist nicht erlaubt")
      const after = words.slice(i + 1, Math.min(words.length, i + 4));
      if (negations.some(neg => after.includes(neg))) return true;
    }
  }
  return false;
}

// ═══════════════════════════════════════════════════════════════
//  LEVEL 3 — BUDGET EXTRACTION
// ═══════════════════════════════════════════════════════════════
function extractBudget(text) {
  const t = normalize(text);
  const patterns = [
    { p: /(\d{3,4})\s*euro\s*(?:pro|im|\/)\s*monat/, w: 1.0 },
    { p: /(\d{3,4})\s*€\s*(?:pro|im|\/)\s*monat/, w: 1.0 },
    { p: /monatlich(?:e|er|es)?\s*(?:miete|kosten)?\s*(?:von|bis|unter|max)?\s*(\d{3,4})/, w: 1.0 },
    { p: /miete\s*(?:bis|von|unter|max\.?)?\s*(\d{3,4})/, w: 0.95 },
    { p: /budget\s*(?:von|bis|unter|max\.?)?\s*(\d{3,4})/, w: 0.95 },
    { p: /bis\s+(?:zu\s+)?(\d{3,4})\s*(?:euro|€|eur)/, w: 0.9 },
    { p: /maximal\s+(\d{3,4})/, w: 0.9 },
    { p: /max\.\s*(\d{3,4})/, w: 0.9 },
    { p: /unter\s+(\d{3,4})\s*(?:euro|€)?/, w: 0.85 },
    { p: /nicht\s+mehr\s+als\s+(\d{3,4})/, w: 0.9 },
    { p: /(\d{3,4})\s*(?:euro|€)\s*(?:warm|kalt)?/, w: 0.8 },
    { p: /(\d{3,4})\s*(?:im|pro)\s*monat/, w: 0.8 },
  ];

  let best = { value: null, weight: 0 };
  let isCheap = false;

  for (const { p, w } of patterns) {
    const m = t.match(p);
    if (m) {
      const val = parseInt(m[1]);
      if (val >= 200 && val <= 3000 && w > best.weight) {
        best = { value: val, weight: w };
      }
    }
  }

  if (t.match(/guenstig|billig|preiswert|erschwinglich/)) isCheap = true;

  if (best.value) return best.value;
  if (isCheap) return 500;
  return 800;
}

// ═══════════════════════════════════════════════════════════════
//  LEVEL 4 — BEZIRK EXTRACTION
// ═══════════════════════════════════════════════════════════════
function extractDistricts(text) {
  const t = normalize(text);
  const districtMap = [
    { keys: ['mitte', 'berlin mitte'], name: 'Mitte', lat: 52.5200, lng: 13.4050 },
    { keys: ['kreuzberg', 'xberg', 'so36'], name: 'Kreuzberg', lat: 52.4988, lng: 13.4030 },
    { keys: ['prenzlauer berg', 'prenzlberg', 'pberg'], name: 'Prenzlauer Berg', lat: 52.5384, lng: 13.4155 },
    { keys: ['neukoelln', 'neukolln'], name: 'Neukolln', lat: 52.4812, lng: 13.4351 },
    { keys: ['friedrichshain', 'fhain'], name: 'Friedrichshain', lat: 52.5120, lng: 13.4543 },
    { keys: ['charlottenburg', 'ku\'damm', 'kurfuerstendamm'], name: 'Charlottenburg', lat: 52.5167, lng: 13.3033 },
    { keys: ['tempelhof'], name: 'Tempelhof', lat: 52.4689, lng: 13.3932 },
    { keys: ['schoeneberg', 'schoneberg'], name: 'Schoneberg', lat: 52.4892, lng: 13.3547 },
    { keys: ['wedding', 'gesundbrunnen'], name: 'Wedding', lat: 52.5491, lng: 13.3622 },
    { keys: ['moabit'], name: 'Moabit', lat: 52.5292, lng: 13.3391 },
    { keys: ['pankow'], name: 'Pankow', lat: 52.5693, lng: 13.4022 },
    { keys: ['steglitz'], name: 'Steglitz', lat: 52.4565, lng: 13.3239 },
    { keys: ['spandau'], name: 'Spandau', lat: 52.5366, lng: 13.2016 },
    { keys: ['wilmersdorf'], name: 'Wilmersdorf', lat: 52.4874, lng: 13.3168 },
    { keys: ['reinickendorf', 'tegel'], name: 'Reinickendorf', lat: 52.5766, lng: 13.3401 },
    { keys: ['lichtenberg'], name: 'Lichtenberg', lat: 52.5126, lng: 13.5028 },
    { keys: ['treptow', 'koepenick'], name: 'Treptow', lat: 52.4557, lng: 13.5711 },
  ];

  const found = [];
  for (const district of districtMap) {
    if (district.keys.some(key => t.includes(key)) && !found.find(f => f.name === district.name)) {
      found.push({ name: district.name, lat: district.lat, lng: district.lng });
    }
  }
  return found;
}

// ═══════════════════════════════════════════════════════════════
//  LEVEL 5 — PERSONALITY ANALYSIS (verbessert mit Negation)
// ═══════════════════════════════════════════════════════════════
function analyzePersonality(text) {
  const t = normalize(text);
  const traits = {};

  const checkTrait = (name, positives, negatives = [], contextPositives = []) => {
    let score = 0;

    for (const kw of positives) {
      const nkw = normalize(kw);
      if (t.includes(nkw)) {
        if (!isNegated(t, nkw)) score += 2;
        else score -= 2; // negiertes Keyword zählt negativ
      }
    }

    for (const kw of negatives) {
      if (t.includes(normalize(kw))) score -= 3;
    }

    for (const phrase of contextPositives) {
      const np = normalize(phrase);
      if (t.includes(np) && !isNegated(t, np)) score += 4;
    }

    traits[name] = { score, detected: score > 0 };
    return score > 0;
  };

  // ── RAUCHEN (kritisch verbessert) ───────────────────────────
  // Positive Signale: "ich rauche", "bin Raucher"
  // Negative Signale: "kein Raucher", "keine Raucher", "Nichtraucher", "rauche nicht"
  const smoking = checkTrait('smoking',
    ['rauche', 'raucher', 'raucherin', 'zigarette', 'kippe', 'tabak', 'rauchen erlaubt'],
    [
      'nichtraucher', 'nicht rauche', 'rauche nicht',
      'keine raucher', 'kein raucher', 'keine raucherin',
      'aufgehoert zu rauchen', 'ex-raucher', 'rauchen verboten',
      'rauchfreie', 'rauchfrei', 'keine zigaretten',
    ],
    ['bin raucher', 'rauche gelegentlich', 'rauche draussen', 'rauche wenig', 'darf geraucht werden']
  );

  // Spezielle Negations-Erkennung für Rauchen
  // Explizite Phrasen die IMMER Nichtraucher bedeuten
  const nonsmokerPhrases = [
    'keine raucher', 'kein raucher', 'nicht rauchen',
    'nichtraucher wg', 'nichtraucher-wg', 'nicht geraucht',
    'rauchen nicht erlaubt', 'rauchen ist nicht',
    'ohne raucher', 'rauche selbst nicht', 'ich rauche nicht',
    'bin nichtraucher', 'bin nichtraucherin',
  ];
  const isDefinitelyNonSmoker = nonsmokerPhrases.some(p => t.includes(normalize(p)));

  // Explizite Phrasen die IMMER Raucher bedeuten
  const smokerPhrases = [
    'bin raucher', 'bin raucherin', 'ich rauche',
    'rauche selber', 'rauche gerne', 'rauche taglich',
    'darf geraucht werden', 'rauchen ist erlaubt',
  ];
  const isDefinitelySmoker = smokerPhrases.some(p => t.includes(normalize(p)));

  // Überschreibe checkTrait-Ergebnis mit expliziten Phrasen
  let finalSmoking;
  if (isDefinitelySmoker) finalSmoking = true;
  else if (isDefinitelyNonSmoker) finalSmoking = false;
  else finalSmoking = smoking;

  // ── HAUSTIERE (verbessert) ──────────────────────────────────
  const pets = checkTrait('pets',
    ['hund', 'katze', 'tier', 'haustier', 'welpe', 'kitten', 'hamster', 'kaninchen'],
    ['keine tiere', 'kein tier', 'tierallergie', 'ohne tiere', 'keine haustiere', 'kein haustier'],
    ['habe einen hund', 'habe eine katze', 'mit meiner katze', 'mit meinem hund', 'mein haustier']
  );

  // Explizite Tier-Phrasen
  const noPetPhrases = ['kein haustier', 'keine haustiere', 'kein tier', 'keine tiere', 'ohne haustier', 'tierallergie'];
  const hasPetPhrases = ['habe einen hund', 'habe eine katze', 'meine katze', 'mein hund', 'mein haustier'];
  let finalPets;
  if (hasPetPhrases.some(p => t.includes(normalize(p)))) finalPets = true;
  else if (noPetPhrases.some(p => t.includes(normalize(p)))) finalPets = false;
  else finalPets = pets;

  // ── WEITERE TRAITS ──────────────────────────────────────────
  const quiet = checkTrait('quiet',
    ['ruhig', 'leise', 'introvertiert', 'zurueckgezogen', 'ruhe'],
    ['laut', 'party', 'viele freunde', 'gesellig'],
    ['brauche meine ruhe', 'bin eher ruhig', 'ruhige atmosphaere', 'wenig kontakt', 'brauche stille']
  );

  const social = checkTrait('social',
    ['gesellig', 'kommunikativ', 'extrovertiert', 'offen', 'kontaktfreudig'],
    ['introvertiert', 'ruhig', 'alleine'],
    ['liebe es zusammen', 'freunde einladen', 'gemeinsam kochen', 'offene wg', 'gerne zusammen']
  );

  const clean = checkTrait('clean',
    ['sauber', 'ordentlich', 'ordnung', 'aufgeraeumt', 'hygienisch'],
    ['unordentlich', 'chaotisch'],
    ['halte ordnung', 'bin sehr ordentlich', 'sauberkeit ist wichtig', 'putze regelmaessig']
  );

  const furnished = checkTrait('furnished',
    ['moebliert', 'eingerichtet', 'moebel vorhanden'],
    ['unmoebliert', 'eigene moebel', 'bringe moebel mit'],
    ['moebliertes zimmer', 'bereits eingerichtet', 'moebel inklusive']
  );

  const is_student = checkTrait('student',
    ['student', 'studentin', 'studiere', 'uni', 'hochschule', 'bachelor', 'master', 'semester', 'bht'],
    [],
    ['studiere an der', 'bin student', 'bin studentin', 'im ersten semester']
  );

  const is_working = checkTrait('working',
    ['arbeit', 'beruf', 'job', 'buero', 'vollzeit', 'teilzeit', 'freelance', 'angestellt'],
    [],
    ['arbeite als', 'bin berufstaetig', 'gehe zur arbeit']
  );

  const homeoffice = checkTrait('homeoffice',
    ['homeoffice', 'home office', 'remote'],
    [],
    ['arbeite von zuhause', 'bin oft zuhause', 'home office tage', 'remote work']
  );

  const sport = checkTrait('sport',
    ['sport', 'fitness', 'gym', 'jogge', 'laufe', 'fahrrad', 'yoga', 'training'],
    [],
    ['treibe sport', 'gehe ins gym', 'bin sportlich', 'jogge regelmaessig']
  );

  const night_owl = checkTrait('night_owl',
    ['nacht', 'nachtmensch', 'spaet auf', 'ausgehen'],
    ['fruehaufsteher', 'frueh auf'],
    ['bin ein nachtmensch', 'schlafe spaet', 'komme spaet nach hause']
  );

  const early_bird = checkTrait('early_bird',
    ['fruehaufsteher', 'frueh auf', 'morgenmensch'],
    ['nachtmensch', 'spaet aufstehen'],
    ['stehe frueh auf', 'bin ein fruehaufsteher']
  );

  const vegan = checkTrait('vegan',
    ['vegan', 'vegetarisch', 'vegetarier'],
    [],
    ['lebe vegan', 'bin veganer', 'bin vegetarierin']
  );

  const musician = checkTrait('musician',
    ['musik', 'gitarre', 'klavier', 'drums', 'singe', 'band'],
    [],
    ['spiele gitarre', 'mache musik', 'bin musiker']
  );

  const international = checkTrait('international',
    ['erasmus', 'austausch', 'international', 'ausland', 'komme aus'],
    [],
    ['bin aus', 'komme aus', 'bin erasmus']
  );

  const cook = checkTrait('cook',
    ['kochen', 'koche', 'rezepte', 'backen'],
    [],
    ['koche gerne', 'liebe kochen', 'koche oft']
  );

  const active = checkTrait('active',
    ['aktiv', 'unterwegs', 'ausgehen', 'erkunden', 'reisen'],
    ['zuhause', 'ruhig'],
    ['bin viel unterwegs', 'gehe gerne aus', 'bin sehr aktiv']
  );

  const homebody = checkTrait('homebody',
    ['zuhause', 'lieber zuhause', 'abends zuhause'],
    ['ausgehen', 'party'],
    ['bin oft zuhause', 'bleibe lieber zuhause', 'gemuetliche abende']
  );

  // Prioritäten
  const priorities = [];
  if (t.includes('unbedingt') && extractDistricts(text).length > 0) priorities.push('district_critical');
  if (t.match(/guenstig|preiswert|erschwinglich|nicht mehr als|maximal/)) priorities.push('budget_critical');
  if (t.match(/sehr ruhig|absolute ruhe|ruhe ist mir wichtig/)) priorities.push('quiet_critical');
  if (t.match(/haustier (?:muss|unbedingt)|katze muss|hund muss/)) priorities.push('pets_critical');

  return {
    quiet, social, clean,
    pets: finalPets,
    smoking: finalSmoking,
    furnished,
    is_student, is_working, homeoffice, sport,
    night_owl, early_bird, vegan, musician, international,
    cook, homebody, active,
    priorities,
    trait_scores: traits,
  };
}

// ═══════════════════════════════════════════════════════════════
//  LEVEL 6 — ZIMMER PRÄFERENZEN
// ═══════════════════════════════════════════════════════════════
function extractRoomPreferences(text) {
  const t = normalize(text);
  const prefs = {};

  const sizeMatch = t.match(/(\d{2,3})\s*(?:m2|qm|quadrat)/);
  if (sizeMatch) prefs.preferred_size = parseInt(sizeMatch[1]);

  if (t.includes('balkon') || t.includes('terrasse')) prefs.wants_balcony = true;
  if (t.includes('garten') || t.includes('innenhof')) prefs.wants_garden = true;
  if (t.includes('eigenes bad') || t.includes('eigenes badezimmer')) prefs.private_bathroom = true;
  if (t.includes('wlan') || t.includes('internet') || t.includes('wifi')) prefs.needs_wifi = true;
  if (t.includes('keller') || t.includes('fahrradkeller')) prefs.needs_storage = true;

  return prefs;
}

// ═══════════════════════════════════════════════════════════════
//  MAIN ANALYZER
// ═══════════════════════════════════════════════════════════════
function analyzeLifestyle(text) {
  const budget_max = extractBudget(text);
  const districts = extractDistricts(text);
  const personality = analyzePersonality(text);
  const roomPrefs = extractRoomPreferences(text);

  const keywords = Object.entries(personality)
    .filter(([key, val]) => val === true && key !== 'priorities')
    .map(([key]) => key);

  const traits = [];
  if (personality.is_student) traits.push('Student/in');
  if (personality.is_working) traits.push('Berufstätig');
  if (personality.homeoffice) traits.push('Homeoffice');
  if (personality.quiet) traits.push('Ruhiger Typ');
  if (personality.social) traits.push('Gesellig');
  if (personality.clean) traits.push('Ordentlich');
  if (personality.pets) traits.push('Hat Haustier');
  if (personality.smoking) traits.push('Raucher/in');
  else traits.push('Nichtraucher/in');
  if (personality.furnished) traits.push('Möbliert bevorzugt');
  if (personality.sport) traits.push('Sportlich');
  if (personality.vegan) traits.push('Vegan/Veg.');
  if (personality.night_owl) traits.push('Nachtmensch');
  if (personality.early_bird) traits.push('Frühaufsteher');
  if (personality.musician) traits.push('Musiker/in');
  if (personality.international) traits.push('International');
  if (personality.cook) traits.push('Kochbegeistert');
  if (personality.active) traits.push('Aktiv/Unterwegs');

  const summary = [
    traits.length > 0 ? `Profil: ${traits.join(', ')}.` : '',
    districts.length > 0 ? `Bezirke: ${districts.map(d => d.name).join(', ')}.` : '',
    `Budget: bis ${budget_max}€/Monat.`,
    roomPrefs.preferred_size ? `Zimmergröße: ~${roomPrefs.preferred_size}m².` : '',
  ].filter(Boolean).join(' ');

  const confidence = Math.min(100, Math.round(
    (keywords.length * 5) +
    (districts.length * 10) +
    (budget_max !== 800 ? 15 : 0) +
    (text.length > 100 ? 10 : 0) +
    (text.length > 200 ? 5 : 0)
  ));

  // smoking_mentioned: war Rauchen explizit im Text?
  const t_check = normalize(text);
  const smokingMentioned =
    t_check.includes('rauche') || t_check.includes('raucher') ||
    t_check.includes('zigarette') || t_check.includes('nichtraucher') ||
    t_check.includes('nicht rauche') || t_check.includes('rauchfrei') ||
    t_check.includes('keine raucher') || t_check.includes('kein raucher');

  return {
    budget_max,
    preferred_districts: districts.map(d => d.name),
    districts_with_coords: districts,
    ...personality,
    smoking_mentioned: smokingMentioned,
    room_preferences: roomPrefs,
    keywords,
    summary,
    text_length: text.length,
    confidence,
  };
}

// ═══════════════════════════════════════════════════════════════
//  SMART MATCHING SCORE
// ═══════════════════════════════════════════════════════════════
function scoreMatch(analysis, listing) {
  let score = 30;
  const positives = [];
  const negatives = [];
  const blockers = [];

  // ── BUDGET (35 Punkte max) ───────────────────────────────
  if (analysis.budget_max && listing.price) {
    const diff = listing.price - analysis.budget_max;
    if (diff <= 0) {
      const savings = Math.abs(diff);
      if (savings >= 200) { score += 35; positives.push(`✓ Sehr günstig — ${savings}€ unter Budget`); }
      else if (savings >= 100) { score += 28; positives.push(`✓ Gut im Budget (${listing.price}€)`); }
      else { score += 22; positives.push(`✓ Passt zum Budget (${listing.price}€)`); }
    } else if (diff <= 50) { score += 10; positives.push(`~ Knapp über Budget (+${diff}€)`); }
    else if (diff <= 150) { score -= 10; negatives.push(`✗ Über Budget (+${diff}€)`); }
    else if (diff <= 300) { score -= 20; negatives.push(`✗ Deutlich über Budget (+${diff}€)`); }
    else {
      score -= 30;
      if (analysis.priorities?.includes('budget_critical')) {
        blockers.push(`🚫 Budget-Dealbreaker: ${listing.price}€ >> ${analysis.budget_max}€`);
      } else {
        negatives.push(`✗ Weit über Budget (+${diff}€)`);
      }
    }
  }

  // ── BEZIRK (25 Punkte max) ───────────────────────────────
  if (analysis.preferred_districts?.length > 0 && listing.district) {
    const ld = listing.district.toLowerCase();
    const exactMatch = analysis.preferred_districts.some(d => ld === d.toLowerCase());
    const partialMatch = analysis.preferred_districts.some(d =>
      ld.includes(d.toLowerCase()) || d.toLowerCase().includes(ld)
    );
    if (exactMatch) {
      score += analysis.priorities?.includes('district_critical') ? 30 : 25;
      positives.push(`✓ Wunsch-Bezirk: ${listing.district}`);
    } else if (partialMatch) {
      score += 12;
      positives.push(`~ Ähnlicher Bezirk: ${listing.district}`);
    } else {
      score -= 5;
      negatives.push(`~ Anderer Bezirk (${listing.district})`);
    }
  }

  // ── RAUCHEN (verbessert — klare Logik) ───────────────────
  // analysis.smoking = true  → Nutzer raucht
  // analysis.smoking = false → Nutzer raucht NICHT (Nichtraucher)
  if (analysis.smoking === true) {
    // Nutzer ist Raucher
    if (listing.smoking_allowed) {
      score += 12;
      positives.push('✓ Rauchen erlaubt');
    } else {
      score -= 20;
      negatives.push('✗ Kein Rauchen erlaubt — Raucher-WG nicht passend');
    }
  } else if (analysis.smoking === false) {
    // Nutzer ist Nichtraucher
    if (!listing.smoking_allowed) {
      score += 10;
      positives.push('✓ Nichtraucher-WG — perfekt');
    } else {
      // Raucher-WG für Nichtraucher = Dealbreaker!
      score -= 25;
      blockers.push('🚫 Raucher-WG — du bist Nichtraucher!');
    }
  }

  // ── HAUSTIERE ────────────────────────────────────────────
  if (analysis.pets === true) {
    if (listing.pets_allowed) {
      score += analysis.priorities?.includes('pets_critical') ? 20 : 15;
      positives.push('✓ Haustiere erlaubt');
    } else {
      const penalty = analysis.priorities?.includes('pets_critical') ? 40 : 20;
      score -= penalty;
      if (analysis.priorities?.includes('pets_critical')) {
        blockers.push('🚫 Haustiere NICHT erlaubt — Dealbreaker!');
      } else {
        negatives.push('✗ Keine Haustiere erlaubt');
      }
    }
  } else if (analysis.pets === false) {
    if (!listing.pets_allowed) {
      score += 5;
      positives.push('✓ Tierfreie WG (passt)');
    }
  }

  // ── MÖBLIERT ─────────────────────────────────────────────
  if (analysis.furnished) {
    if (listing.furnished) { score += 10; positives.push('✓ Möbliert'); }
    else { score -= 7; negatives.push('✗ Nicht möbliert'); }
  } else {
    if (!listing.furnished) score += 3;
  }

  // ── ZIMMERGRÖSSE ─────────────────────────────────────────
  if (analysis.room_preferences?.preferred_size && listing.size_m2) {
    const diff = Math.abs(listing.size_m2 - analysis.room_preferences.preferred_size);
    if (diff <= 3) { score += 8; positives.push(`✓ Perfekte Größe (${listing.size_m2}m²)`); }
    else if (diff <= 8) { score += 4; positives.push(`~ Ähnliche Größe (${listing.size_m2}m²)`); }
    else if (diff > 15) score -= 3;
  }

  // ── HOMEOFFICE BONUS ─────────────────────────────────────
  if (analysis.homeoffice && listing.size_m2 && listing.size_m2 >= 18) {
    score += 5;
    positives.push('✓ Ausreichend Platz fürs Homeoffice');
  }

  const hasBlocker = blockers.length > 0;
  const rawScore = Math.max(5, Math.min(100, Math.round(score)));
  const adjustedScore = hasBlocker ? Math.min(rawScore, 25) : rawScore;

  const label =
    adjustedScore >= 90 ? '🔥 Perfekter Match!' :
      adjustedScore >= 78 ? '✅ Sehr guter Match' :
        adjustedScore >= 65 ? '👍 Guter Match' :
          adjustedScore >= 50 ? '~ Passabler Match' :
            adjustedScore >= 35 ? '⚠️ Wenig passend' :
              '❌ Nicht empfohlen';

  return {
    score: adjustedScore,
    label,
    details: { positives, negatives, blockers },
    has_blockers: hasBlocker,
  };
}

// ═══════════════════════════════════════════════════════════════
//  ROUTES
// ═══════════════════════════════════════════════════════════════

// POST /api/ai/analyze
router.post('/analyze', auth, async (req, res) => {
  const { lifestyle_text } = req.body;
  if (!lifestyle_text || lifestyle_text.trim().length < 10)
    return res.status(400).json({ error: 'Bitte mindestens 10 Zeichen eingeben' });
  try {
    const analysis = analyzeLifestyle(lifestyle_text);
    await pool.query(
      `UPDATE users SET lifestyle_text = $1, lifestyle_analysis = $2 WHERE id = $3`,
      [lifestyle_text, JSON.stringify(analysis), req.userId]
    );
    res.json({ analysis });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/ai/recommendations
router.get('/recommendations', auth, async (req, res) => {
  try {
    const userRes = await pool.query(
      'SELECT lifestyle_analysis FROM users WHERE id = $1', [req.userId]
    );
    const analysis = userRes.rows[0]?.lifestyle_analysis;
    if (!analysis) return res.json([]);

    const listingsRes = await pool.query(
      `SELECT l.*, u.name as owner_name, u.avatar as owner_avatar
       FROM listings l JOIN users u ON l.user_id = u.id
       ORDER BY l.created_at DESC`
    );

    const scored = listingsRes.rows.map(listing => {
      const { score, label, details, has_blockers } = scoreMatch(analysis, listing);
      return { ...listing, ai_score: score, ai_label: label, ai_details: details, has_blockers };
    });

    scored.sort((a, b) => {
      if (a.has_blockers && !b.has_blockers) return 1;
      if (!a.has_blockers && b.has_blockers) return -1;
      return b.ai_score - a.ai_score;
    });

    res.json(scored.slice(0, 15));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/ai/profile
router.get('/profile', auth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT lifestyle_text, lifestyle_analysis FROM users WHERE id = $1', [req.userId]
    );
    res.json(result.rows[0] || {});
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.analyzeLifestyle = analyzeLifestyle;
module.exports.scoreMatch = scoreMatch;