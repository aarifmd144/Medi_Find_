export const INDIAN_BRAND_TO_GENERIC = {
  calpol: 'Paracetamol',
  dolo: 'Paracetamol',
  crocin: 'Paracetamol',
  pacimol: 'Paracetamol',
  acetaminophen: 'Paracetamol',
  mox: 'Amoxicillin',
  novamox: 'Amoxicillin',
  amoxil: 'Amoxicillin',
  glycomet: 'Metformin',
  gluconorm: 'Metformin',
  obimet: 'Metformin',
  atorva: 'Atorvastatin',
  lipitor: 'Atorvastatin',
  azithral: 'Azithromycin',
  azee: 'Azithromycin',
  omez: 'Omeprazole',
  prilosec: 'Omeprazole',
  zyrtec: 'Cetirizine',
  cetzine: 'Cetirizine',
  okacet: 'Cetirizine',
  losar: 'Losartan',
  repacer: 'Losartan',
  pan: 'Pantoprazole',
  pantocid: 'Pantoprazole',
  pantop: 'Pantoprazole',
  brufen: 'Ibuprofen',
  combiflam: 'Ibuprofen',
  stamlo: 'Amlodipine',
  amlopin: 'Amlodipine',
  ciplox: 'Ciprofloxacin',
  cifran: 'Ciprofloxacin',
  montair: 'Montelukast',
  montek: 'Montelukast',
  amaryl: 'Glimepiride',
  telma: 'Telmisartan',
  telsar: 'Telmisartan',
  doxt: 'Doxycycline',
  asthalin: 'Salbutamol',
  lantus: 'Insulin Glargine',
  xyzal: 'Levocetirizine',
  levocet: 'Levocetirizine',
  razo: 'Rabeprazole',
  rabeloc: 'Rabeprazole',
  crestor: 'Rosuvastatin',
  rozavel: 'Rosuvastatin',
  plavix: 'Clopidogrel',
  clopilet: 'Clopidogrel',
  'taxim-o': 'Cefixime',
  zifi: 'Cefixime',
  'uprise-d3': 'Cholecalciferol',
  electral: 'Oral Rehydration Salts',
};

export const GENERIC_TO_BRAND_ALIASES = Object.entries(INDIAN_BRAND_TO_GENERIC).reduce(
  (acc, [brand, generic]) => {
    const key = generic.toLowerCase();
    if (!acc[key]) acc[key] = [];
    acc[key].push(brand);
    return acc;
  },
  {}
);

/**
 * Normalize a generic ingredient name (e.g. Acetaminophen -> paracetamol).
 */
export function normalizeIngredient(name) {
  const cleaned = String(name || '').toLowerCase().trim();
  if (!cleaned) return '';
  if (INDIAN_BRAND_TO_GENERIC[cleaned]) {
    return INDIAN_BRAND_TO_GENERIC[cleaned].toLowerCase();
  }
  return cleaned;
}

/**
 * Normalize strength string (e.g. "500 mg" -> "500mg").
 */
export function normalizeStrength(strength) {
  return String(strength || '').toLowerCase().replace(/\s+/g, '').trim();
}

/**
 * Resolve a brand query (e.g. "Calpol 500mg" or "Dolo") to its generic ingredient if known.
 */
export function resolveBrandToGeneric(queryName) {
  const lower = String(queryName || '').toLowerCase().trim();
  if (!lower) return null;
  if (INDIAN_BRAND_TO_GENERIC[lower]) return INDIAN_BRAND_TO_GENERIC[lower];

  const tokens = lower.split(/[^a-z0-9-]+/).filter(Boolean);
  for (const token of tokens) {
    if (INDIAN_BRAND_TO_GENERIC[token]) {
      return INDIAN_BRAND_TO_GENERIC[token];
    }
  }
  return null;
}
