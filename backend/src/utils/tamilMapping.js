export const TAMIL_PHRASE_TO_MEDICINE = {
  'kaichal mathirai': 'Paracetamol',
  'kaichal': 'Paracetamol',
  'காய்ச்சல் மாத்திரை': 'Paracetamol',
  'காய்ச்சல்': 'Paracetamol',
  'thalai vali': 'Paracetamol',
  'தலைவலி': 'Paracetamol',
  'udal vali': 'Paracetamol',
  'உடல் வலி': 'Paracetamol',
  'sali mathirai': 'Cetirizine',
  'sali': 'Cetirizine',
  'சளி மாத்திரை': 'Cetirizine',
  'சளி': 'Cetirizine',
  'vayiru vali': 'Pantoprazole',
  'வயிற்று வலி': 'Pantoprazole',
  'irumal': 'Salbutamol',
  'இருமல்': 'Salbutamol',
  'sugar mathirai': 'Metformin',
  'சர்க்கரை மாத்திரை': 'Metformin',
  'bp mathirai': 'Amlodipine',
  'இரத்த அழுத்தம்': 'Amlodipine',
};

/**
 * Resolve Tamil script or transliterated Tamil phrases (e.g. 'kaichal mathirai')
 * to canonical medicine/generic names.
 */
export function resolveTamilPhrase(queryText) {
  const q = String(queryText || '').toLowerCase().trim();
  if (!q) return null;
  if (TAMIL_PHRASE_TO_MEDICINE[q]) return TAMIL_PHRASE_TO_MEDICINE[q];

  for (const [phrase, mapped] of Object.entries(TAMIL_PHRASE_TO_MEDICINE)) {
    if (q.includes(phrase)) return mapped;
  }
  return null;
}
