const express = require('express');
const router = express.Router();
const pool = require('../../config/db');
const auth = require('../../middleware/auth');

// ═══════════════════════════════════════════════════════════════
//  LEVEL 1 — TEXT NORMALIZATION
//  Bevor die KI den Text analysiert, muss er normalisiert werden. Das bedeutet: alles in
//  Kleinbuchstaben umwandeln und Umlaute ersetzen.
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
//  LEVEL 2 — NEGATION DETECTION
//  Erkennt Verneinungen im Kontext
// Das ist die wichtigste und schwierigste Funktion der KI. Sie prüft, ob ein Keyword im Text
// verneint wird. Ohne sie würde "ich habe kein Haustier" als Haustier erkannt werden — ein
// gefährlicher Fehler.
// ═══════════════════════════════════════════════════════════════
function isNegated(text, keyword, windowSize = 6) {
  const negations = ['nicht', 'kein', 'keine', 'keinen', 'keinem', 'nie', 'niemals', 'ohne', 'weder'];
  const words = text.split(' ');
  const idx = words.findIndex(w => w.includes(keyword));
  if (idx === -1) return false;
  const start = Math.max(0, idx - windowSize);
  const context = words.slice(start, idx + 1);
  return negations.some(neg => context.includes(neg));
}

// ═══════════════════════════════════════════════════════════════
//  LEVEL 3 — BUDGET EXTRACTION (sehr intelligent)
// Diese Funktion sucht mit 12 verschiedenen Regex-Patterns nach einer Zahl im Text, die
// das Budget des Nutzers darstellt. Regex ist ein Suchmuster für Text.
// ═══════════════════════════════════════════════════════════════
function extractBudget(text) {
  const t = normalize(text);
  const patterns = [
    // Direkte Angaben
    { p: /(\d{3,4})\s*euro\s*(?:pro|im|\/)\s*monat/, w: 1.0 },
    { p: /(\d{3,4})\s*€\s*(?:pro|im|\/)\s*monat/, w: 1.0 },
    { p: /monatlich(?:e|er|es)?\s*(?:miete|kosten)?\s*(?:von|bis|unter|max)?\s*(\d{3,4})/, w: 1.0 },
    { p: /miete\s*(?:bis|von|unter|max\.?)?\s*(\d{3,4})/, w: 0.95 },
    { p: /budget\s*(?:von|bis|unter|max\.?)?\s*(\d{3,4})/, w: 0.95 },
    { p: /bis\s+(?:zu\s+)?(\d{3,4})\s*(?:euro|€|eur)/, w: 0.9 },
    { p: /maximal\s+(\d{3,4})/, w: 0.9 },
    { p: /max\.\s*(\d{3,4})/, w: 0.9 },
    { p: /unter\s+(\d{3,4})\s*(?:euro|€)?/, w: 0.85 },
    { p: /hoechstens\s+(\d{3,4})/, w: 0.85 },
    { p: /nicht\s+mehr\s+als\s+(\d{3,4})/, w: 0.9 },
    { p: /(\d{3,4})\s*(?:euro|€)\s*(?:warm|kalt)?/, w: 0.8 },
    { p: /(\d{3,4})\s*(?:im|pro)\s*monat/, w: 0.8 },
    // Günstig/teuer Hinweise
    { p: /guenstig|billig|preiswert/, w: 0, flag: 'cheap' },
    { p: /gehoben|luxus|premium/, w: 0, flag: 'expensive' },
  ];

  let best = { value: null, weight: 0 };
  let isCheap = false;
  let isExpensive = false;

  for (const { p, w, flag } of patterns) {
    const m = t.match(p);
    if (m) {
      if (flag === 'cheap') { isCheap = true; continue; }
      if (flag === 'expensive') { isExpensive = true; continue; }
      const val = parseInt(m[1]);
      if (val >= 200 && val <= 3000 && w > best.weight) {
        best = { value: val, weight: w };
      }
    }
  }

  if (best.value) return best.value;
  if (isCheap) return 500;
  if (isExpensive) return 1500;
  return 800; // default
}

// ═══════════════════════════════════════════════════════════════
//  LEVEL 3 — BEZIRK EXTRACTION
// Diese Funktion sucht nach Bezirken im Text. Sie erkennt auch Synonyme und alternative Schreibweisen.
// ═══════════════════════════════════════════════════════════════
function extractDistricts(text) {
  const t = normalize(text);
  const districtMap = [
    { keys: ['mitte', 'berlin mitte', 'stadtmitte'], name: 'Mitte', lat: 52.5200, lng: 13.4050 },
    { keys: ['kreuzberg', 'xberg', 'so36', 'so 36'], name: 'Kreuzberg', lat: 52.4988, lng: 13.4030 },
    { keys: ['prenzlauer berg', 'prenzlberg', 'pberg', 'p-berg'], name: 'Prenzlauer Berg', lat: 52.5384, lng: 13.4155 },
    { keys: ['neukoelln', 'neukolln', 'nk', 'nkl'], name: 'Neukolln', lat: 52.4812, lng: 13.4351 },
    { keys: ['friedrichshain', 'fhain', 'f-hain', 'f/h'], name: 'Friedrichshain', lat: 52.5120, lng: 13.4543 },
    { keys: ['charlottenburg', 'charl', 'ku\'damm', 'kurfuerstendamm'], name: 'Charlottenburg', lat: 52.5167, lng: 13.3033 },
    { keys: ['tempelhof', 'thf'], name: 'Tempelhof', lat: 52.4689, lng: 13.3932 },
    { keys: ['schoeneberg', 'schoneberg', 'winterfeldtplatz'], name: 'Schoneberg', lat: 52.4892, lng: 13.3547 },
    { keys: ['wedding', 'gesundbrunnen'], name: 'Wedding', lat: 52.5491, lng: 13.3622 },
    { keys: ['moabit'], name: 'Moabit', lat: 52.5292, lng: 13.3391 },
    { keys: ['pankow'], name: 'Pankow', lat: 52.5693, lng: 13.4022 },
    { keys: ['steglitz', 'zehlendorf'], name: 'Steglitz', lat: 52.4565, lng: 13.3239 },
    { keys: ['spandau'], name: 'Spandau', lat: 52.5366, lng: 13.2016 },
    { keys: ['marzahn', 'hellersdorf'], name: 'Marzahn', lat: 52.5446, lng: 13.5618 },
    { keys: ['lichtenberg', 'rummelsburg'], name: 'Lichtenberg', lat: 52.5126, lng: 13.5028 },
    { keys: ['treptow', 'koepenick', 'kopenick'], name: 'Treptow', lat: 52.4557, lng: 13.5711 },
    { keys: ['wilmersdorf', 'ludwigkirchplatz'], name: 'Wilmersdorf', lat: 52.4874, lng: 13.3168 },
    { keys: ['reinickendorf', 'tegel'], name: 'Reinickendorf', lat: 52.5766, lng: 13.3401 },
  ];

  const found = [];
  // Check for "in der Nähe von X" or "nahe X" patterns
  const nearPattern = /(?:naehe?|nahe|in der naehe von|neben|bei)\s+(\w+)/g;
  let nearMatch;
  const nearHints = [];
  while ((nearMatch = nearPattern.exec(t)) !== null) {
    nearHints.push(nearMatch[1]);
  }

  for (const district of districtMap) {
    const isMatch = district.keys.some(key => t.includes(key));
    const isNearMatch = nearHints.some(hint =>
      district.keys.some(key => key.includes(hint) || hint.includes(key))
    );
    if ((isMatch || isNearMatch) && !found.find(f => f.name === district.name)) {
      found.push({ name: district.name, lat: district.lat, lng: district.lng });
    }
  }

  return found;
}

// ═══════════════════════════════════════════════════════════════
//  LEVEL 3 — PERSONALITY ANALYSIS
// Diese Funktion erkennt über 18+ Persönlichkeitsmerkmale aus dem Text. Für jedes
// Merkmal gibt es drei Listen: positive Keywords, negative Keywords und starke
// Kontextphrasen
// ═══════════════════════════════════════════════════════════════
function analyzePersonality(text) {
  const t = normalize(text);
  const sentences = text.toLowerCase().split(/[.!?,;]/);

  // Konfidenz-basiertes Scoring
  const traits = {};

  const checkTrait = (name, positives, negatives = [], contextPositives = []) => {
    let score = 0;
    let found = false;

    // Direct keyword matches
    for (const kw of positives) {
      if (t.includes(normalize(kw))) {
        if (!isNegated(t, normalize(kw))) {
          score += 2;
          found = true;
        } else {
          score -= 1;
        }
      }
    }

    // Negative keywords
    for (const kw of negatives) {
      if (t.includes(normalize(kw))) {
        score -= 2;
      }
    }

    // Context phrases (stronger signal)
    for (const phrase of contextPositives) {
      if (t.includes(normalize(phrase))) {
        score += 3;
        found = true;
      }
    }

    traits[name] = { score, detected: score > 0 };
    return score > 0;
  };

  // ── PERSÖNLICHKEIT ──────────────────────────────────────────
  const quiet = checkTrait('quiet',
    ['ruhig', 'leise', 'introvertiert', 'introvert', 'zurueckgezogen', 'ruhe', 'stille', 'zurueckgezogen'],
    ['laut', 'gesellig', 'party', 'viele freunde'],
    ['brauche meine ruhe', 'mag es ruhig', 'bin eher ruhig', 'lebe gerne ruhig', 'ruhige atmosphaere', 'brauche stille', 'wenig kontakt']
  );

  const social = checkTrait('social',
    ['gesellig', 'kommunikativ', 'extrovertiert', 'offen', 'kontaktfreudig'],
    ['introvertiert', 'ruhig', 'alleine'],
    ['liebe es zusammen', 'freunde einladen', 'gemeinsam kochen', 'wir kochen', 'zusammen essen', 'offene wg', 'aktives wg leben', 'gerne zusammen', 'viele freunde']
  );

  const clean = checkTrait('clean',
    ['sauber', 'ordentlich', 'ordnung', 'aufgeraeumt', 'hygienisch', 'reinlich'],
    ['unordentlich', 'chaotisch', 'chaos'],
    ['halte ordnung', 'bin sehr ordentlich', 'putze regelmaessig', 'sauberkeit ist wichtig', 'ordnung halten']
  );

  const pets = checkTrait('pets',
    ['hund', 'katze', 'tier', 'haustier', 'welpe', 'kitten', 'hamster', 'kaninchen', 'vogel'],
    ['keine tiere', 'kein tier', 'tierallergie', 'ohne tiere'],
    ['habe einen hund', 'habe eine katze', 'mit meiner katze', 'mit meinem hund', 'mein haustier', 'meine katze', 'mein hund']
  );

  const smoking = checkTrait('smoking',
    ['rauche', 'raucher', 'raucherin', 'zigarette', 'kippe', 'tabak'],
    ['nichtraucher', 'nicht rauche', 'rauche nicht', 'aufgehoert', 'ex-raucher'],
    ['bin raucher', 'rauche gelegentlich', 'rauche draussen', 'rauche wenig']
  );

  const furnished = checkTrait('furnished',
    ['moebliert', 'eingerichtet', 'moebel vorhanden'],
    ['unmoebliert', 'eigene moebel', 'bringe moebel mit'],
    ['moebliertes zimmer', 'bereits eingerichtet', 'mit moebeln', 'moebel inklusive']
  );

  // ── LEBENSSTIL ──────────────────────────────────────────────
  const is_student = checkTrait('student',
    ['student', 'studentin', 'studiere', 'uni', 'hochschule', 'bachelor', 'master', 'semester', 'bht', 'vorlesung', 'klausur'],
    [],
    ['studiere an der', 'bin student', 'bin studentin', 'im ersten semester', 'schreibe meine']
  );

  const is_working = checkTrait('working',
    ['arbeit', 'beruf', 'job', 'buero', 'vollzeit', 'teilzeit', 'freelance', 'freiberuf', 'angestellt', 'kollegen'],
    [],
    ['arbeite als', 'bin berufstaetig', 'arbeite von', 'gehe zur arbeit', 'bin angestellt']
  );

  const homeoffice = checkTrait('homeoffice',
    ['homeoffice', 'home office', 'remote', 'von zuhause'],
    [],
    ['arbeite von zuhause', 'bin oft zuhause', 'home office tage', 'tage im homeoffice', 'remote work']
  );

  const sport = checkTrait('sport',
    ['sport', 'fitness', 'gym', 'jogge', 'laufe', 'fahrrad', 'schwimme', 'yoga', 'pilates', 'training', 'fussball'],
    [],
    ['treibe sport', 'gehe ins gym', 'mache sport', 'bin sportlich', 'jogge regelmaessig']
  );

  const night_owl = checkTrait('night_owl',
    ['nacht', 'nachtmensch', 'spaet auf', 'spaet schlafen', 'ausgehen'],
    ['fruehaufsteher', 'frueh auf', 'morgenmensch'],
    ['bin ein nachtmensch', 'schlafe spaet', 'komme spaet nach hause']
  );

  const early_bird = checkTrait('early_bird',
    ['fruehaufsteher', 'frueh auf', 'morgenmensch', 'frueh wach'],
    ['nachtmensch', 'spaet aufstehen'],
    ['stehe frueh auf', 'bin ein fruehaufsteher', 'morgens aktiv']
  );

  const vegan = checkTrait('vegan',
    ['vegan', 'vegetarisch', 'vegetarier', 'pflanzenbasiert'],
    [],
    ['lebe vegan', 'esse vegan', 'bin veganer', 'bin vegetarierin']
  );

  const musician = checkTrait('musician',
    ['musik', 'instrument', 'gitarre', 'klavier', 'drums', 'singe', 'band', 'proben'],
    [],
    ['spiele gitarre', 'spiele klavier', 'mache musik', 'bin musiker']
  );

  const international = checkTrait('international',
    ['erasmus', 'austausch', 'international', 'ausland', 'auslaender', 'komme aus'],
    [],
    ['bin aus', 'komme aus', 'bin erasmus', 'bin international', 'lebe seit']
  );

  const cook = checkTrait('cook',
    ['kochen', 'koche', 'rezepte', 'backen'],
    [],
    ['koche gerne', 'liebe kochen', 'bin leidenschaftlicher', 'koche oft']
  );

  const homebody = checkTrait('homebody',
    ['zuhause', 'lieber zuhause', 'abends zuhause'],
    ['ausgehen', 'party', 'unterwegs'],
    ['bin oft zuhause', 'bleibe lieber zuhause', 'gemuetliche abende zuhause']
  );

  const active = checkTrait('active',
    ['aktiv', 'unterwegs', 'ausgehen', 'erkunden', 'reisen'],
    ['zuhause', 'ruhig'],
    ['bin viel unterwegs', 'gehe gerne aus', 'erkunde berlin', 'bin sehr aktiv']
  );

  // ── PRIORITÄTEN ERMITTELN ───────────────────────────────────
  // Was ist der Person am wichtigsten?
  // Die Prioritäten werden aus dem Text extrahiert, indem nach bestimmten Schlüsselwörtern gesucht wird,
  //  die auf die Wichtigkeit bestimmter Aspekte hinweisen.
  const priorities = [];

  // Analyse von Emphase-Wörtern
  const emphasisPatterns = [
    { kw: ['sehr wichtig', 'absolut wichtig', 'unbedingt', 'muss', 'am wichtigsten'], boost: 3 },
    { kw: ['wichtig', 'wuensche mir', 'wuenscht', 'bevorzuge', 'mag'], boost: 2 },
    { kw: ['gerne', 'moechte', 'suche'], boost: 1 },
  ];

  // Bezirk-Priorität
  if (t.includes('unbedingt') && extractDistricts(text).length > 0) priorities.push('district_critical');
  // Budget-Priorität
  if (t.includes('guenstig') || t.includes('preiswert') || t.includes('erschwinglich')) priorities.push('budget_critical');
  // Ruhe-Priorität
  if (t.includes('sehr ruhig') || t.includes('absolute ruhe') || t.includes('ruhe ist mir wichtig')) priorities.push('quiet_critical');
  // Haustier-Priorität
  if (t.includes('haustier erlaubt') || t.includes('katze muss') || t.includes('hund muss')) priorities.push('pets_critical');

  return {
    quiet, social, clean, pets, smoking, furnished,
    is_student, is_working, homeoffice, sport,
    night_owl, early_bird, vegan, musician, international,
    cook, homebody, active,
    priorities,
    trait_scores: traits,
  };
}

// ═══════════════════════════════════════════════════════════════
//  LEVEL 3 — ZIMMER PRÄFERENZEN
// Diese Funktion extrahiert aus dem Text die Präferenzen des Nutzers bezüglich Zimmergröße, Stockwerk,
//  Balkon, Garten, Einzel- oder Doppelzimmer, Badezimmer, Internet/WLAN und Keller/Fahrradkeller.
// ═══════════════════════════════════════════════════════════════
function extractRoomPreferences(text) {
  const t = normalize(text);
  const prefs = {};

  // Zimmergröße
  const sizeMatch = t.match(/(\d{2,3})\s*(?:m2|qm|quadrat)/);
  if (sizeMatch) prefs.preferred_size = parseInt(sizeMatch[1]);

  // Erdgeschoss / Obergeschoss
  if (t.includes('erdgeschoss') || t.includes('eg ')) prefs.floor_preference = 'ground';
  if (t.includes('obergeschoss') || t.includes('hoch oben')) prefs.floor_preference = 'high';

  // Balkon
  if (t.includes('balkon') || t.includes('terrasse')) prefs.wants_balcony = true;

  // Garten
  if (t.includes('garten') || t.includes('innenhof')) prefs.wants_garden = true;

  // Einzel vs. Doppelzimmer
  if (t.includes('einzelzimmer') || t.includes('eigenes zimmer')) prefs.room_type = 'single';
  if (t.includes('doppelzimmer') || t.includes('wg zimmer')) prefs.room_type = 'wg';

  // Badezimmer
  if (t.includes('eigenes bad') || t.includes('eigenes badezimmer')) prefs.private_bathroom = true;

  // Internet / WLAN
  if (t.includes('wlan') || t.includes('internet') || t.includes('wifi')) prefs.needs_wifi = true;

  // Keller / Fahrradkeller
  if (t.includes('keller') || t.includes('fahrradkeller')) prefs.needs_storage = true;

  return prefs;
}

// ═══════════════════════════════════════════════════════════════
//  MAIN ANALYZER — kombiniert alle Level
//  Diese Funktion analysiert den Text des Nutzers und extrahiert alle relevanten Informationen: Budget, Bezirke,
// ═══════════════════════════════════════════════════════════════
function analyzeLifestyle(text) {
  const budget_max = extractBudget(text);
  const districts = extractDistricts(text);
  const personality = analyzePersonality(text);
  const roomPrefs = extractRoomPreferences(text);
  const t = normalize(text);

  // Keywords für späteres Matching
  const keywords = [];
  if (personality.is_student) keywords.push('student');
  if (personality.is_working) keywords.push('working');
  if (personality.homeoffice) keywords.push('homeoffice');
  if (personality.quiet) keywords.push('quiet');
  if (personality.social) keywords.push('social');
  if (personality.clean) keywords.push('clean');
  if (personality.pets) keywords.push('pets');
  if (personality.smoking) keywords.push('smoking');
  if (personality.furnished) keywords.push('furnished');
  if (personality.sport) keywords.push('sport');
  if (personality.vegan) keywords.push('vegan');
  if (personality.night_owl) keywords.push('night_owl');
  if (personality.early_bird) keywords.push('early_bird');
  if (personality.homeoffice) keywords.push('homeoffice');
  if (personality.musician) keywords.push('musician');
  if (personality.international) keywords.push('international');
  if (personality.cook) keywords.push('cook');
  if (personality.homebody) keywords.push('homebody');
  if (personality.active) keywords.push('active');

  // Zusammenfassung
  const traits = [];
  if (personality.is_student) traits.push('Student/in');
  if (personality.is_working) traits.push('Berufstätig');
  if (personality.homeoffice) traits.push('Homeoffice');
  if (personality.quiet) traits.push('Ruhiger Typ');
  if (personality.social) traits.push('Gesellig');
  if (personality.clean) traits.push('Ordentlich');
  if (personality.pets) traits.push('Hat Haustier');
  if (personality.smoking) traits.push('Raucher/in');
  if (personality.furnished) traits.push('Möbliert bevorzugt');
  if (personality.sport) traits.push('Sportlich');
  if (personality.vegan) traits.push('Vegan/Veg.');
  if (personality.night_owl) traits.push('Nachtmensch');
  if (personality.early_bird) traits.push('Frühaufsteher');
  if (personality.musician) traits.push('Musiker/in');
  if (personality.international) traits.push('International');
  if (personality.cook) traits.push('Kochbegeistert');
  if (personality.homebody) traits.push('Homeboddy');
  if (personality.active) traits.push('Aktiv/Unterwegs');

  const summary = [
    traits.length > 0 ? `Profil: ${traits.join(', ')}.` : '',
    districts.length > 0 ? `Bezirke: ${districts.map(d => d.name).join(', ')}.` : '',
    `Budget: bis ${budget_max}€/Monat.`,
    roomPrefs.preferred_size ? `Zimmergröße: ~${roomPrefs.preferred_size}m².` : '',
    personality.priorities.length > 0 ? `Prioritäten: ${personality.priorities.join(', ')}.` : '',
  ].filter(Boolean).join(' ');

  return {
    budget_max,
    preferred_districts: districts.map(d => d.name),
    districts_with_coords: districts,
    ...personality,
    room_preferences: roomPrefs,
    keywords,
    summary,
    text_length: text.length,
    confidence: Math.min(100, Math.round(
      (keywords.length * 5) +
      (districts.length * 10) +
      (budget_max !== 800 ? 15 : 0) +
      (text.length > 100 ? 10 : 0)
    )),
  };
}

// ═══════════════════════════════════════════════════════════════
//  SMART MATCHING SCORE (multi-dimensional)
// Diese Funktion bewertet, wie gut ein Listing zu den Präferenzen des Nutzers passt.
// Sie berücksichtigt Budget, Bezirk, Haustiere, Rauchen, Möblierung, Zimmergröße und Homeoffice-Bonus.
// Die maximale Punktzahl beträgt 100. Ein Score unter 50 gilt als schlecht, 50-70 als mittelmäßig,
//  70-90 als gut und über 90 als sehr gut.
// ═══════════════════════════════════════════════════════════════
function scoreMatch(analysis, listing) {
  let score = 30;
  const positives = [];
  const negatives = [];
  const blockers = []; // dealbreaker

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

  // ── HAUSTIERE (Dealbreaker wenn kritisch) ────────────────
  if (analysis.pets) {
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
  } else if (!analysis.pets && !listing.pets_allowed) {
    score += 5;
    positives.push('✓ Tierfreie WG (passt)');
  }

  // ── RAUCHEN ──────────────────────────────────────────────
  if (analysis.smoking) {
    if (listing.smoking_allowed) { score += 12; positives.push('✓ Rauchen erlaubt'); }
    else { score -= 15; negatives.push('✗ Kein Rauchen'); }
  } else {
    if (!listing.smoking_allowed) { score += 8; positives.push('✓ Nichtraucher-WG'); }
    else { score -= 3; }
  }

  // ── MÖBLIERT ─────────────────────────────────────────────
  if (analysis.furnished) {
    if (listing.furnished) { score += 10; positives.push('✓ Möbliert'); }
    else { score -= 7; negatives.push('✗ Nicht möbliert'); }
  } else {
    if (!listing.furnished) { score += 3; }
  }

  // ── ZIMMERGRÖSSE ─────────────────────────────────────────
  if (analysis.room_preferences?.preferred_size && listing.size_m2) {
    const diff = Math.abs(listing.size_m2 - analysis.room_preferences.preferred_size);
    if (diff <= 3) { score += 8; positives.push(`✓ Perfekte Größe (${listing.size_m2}m²)`); }
    else if (diff <= 8) { score += 4; positives.push(`~ Ähnliche Größe (${listing.size_m2}m²)`); }
    else if (diff > 15) { score -= 3; }
  }

  // ── HOMEOFFICE BONUS ─────────────────────────────────────
  if (analysis.homeoffice && listing.size_m2 && listing.size_m2 >= 18) {
    score += 5;
    positives.push('✓ Ausreichend Platz fürs Homeoffice');
  }

  const finalScore = Math.max(5, Math.min(100, Math.round(score)));

  // Wenn Dealbreaker vorhanden — Score stark reduzieren
  const hasBlocker = blockers.length > 0;
  const adjustedScore = hasBlocker ? Math.min(finalScore, 25) : finalScore;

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
// Diese Routen werden von der Frontend-App aufgerufen, um die KI-Funktionen zu nutzen.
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

    // Sortierung: Zuerst nach Blockers, dann nach Score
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