import { resolveBrandToGeneric } from './brandMapping.js';
import { resolveTamilPhrase } from './tamilMapping.js';

/**
 * Compute Levenshtein edit distance between two strings.
 */
export function levenshteinDistance(a, b) {
  const s = String(a || '').toLowerCase().trim();
  const t = String(b || '').toLowerCase().trim();
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const dp = Array.from({ length: s.length + 1 }, () => new Array(t.length + 1).fill(0));
  for (let i = 0; i <= s.length; i += 1) dp[i][0] = i;
  for (let j = 0; j <= t.length; j += 1) dp[0][j] = j;

  for (let i = 1; i <= s.length; i += 1) {
    for (let j = 1; j <= t.length; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[s.length][t.length];
}

/**
 * Normalized Levenshtein similarity in [0, 1].
 */
export function levenshteinSimilarity(a, b) {
  const s = String(a || '').toLowerCase().trim();
  const t = String(b || '').toLowerCase().trim();
  if (!s && !t) return 1;
  if (!s || !t) return 0;
  const maxLen = Math.max(s.length, t.length);
  return (maxLen - levenshteinDistance(s, t)) / maxLen;
}

function bestTokenSimilarity(queryToken, candidateText) {
  const tokens = String(candidateText || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let best = levenshteinSimilarity(queryToken, candidateText);
  for (const token of tokens) {
    const sim = levenshteinSimilarity(queryToken, token);
    if (sim > best) best = sim;
  }
  return best;
}

/**
 * Reusable fuzzy matcher for medicine brand and generic names.
 * Works completely locally without any external API key.
 */
export function matchMedicineName(queryName, medicine, threshold = 0.6) {
  const q = String(queryName || '').toLowerCase().trim();
  if (!q) return { matched: false, score: 0, matchedOn: null };

  const brand = String(medicine.name || '').toLowerCase().trim();
  const generic = String(medicine.generic_name || '').toLowerCase().trim();
  const fullBrand = `${brand} ${String(medicine.strength || '').toLowerCase()}`.trim();
  const resolvedBrandGeneric = resolveBrandToGeneric(q);
  const resolvedTamil = resolveTamilPhrase(q);

  if (brand === q || fullBrand === q) {
    return { matched: true, score: 1, matchedOn: 'brand' };
  }
  if (generic === q) {
    return { matched: true, score: 0.99, matchedOn: 'generic' };
  }
  if (
    resolvedTamil &&
    (brand === resolvedTamil.toLowerCase() ||
      generic.includes(resolvedTamil.toLowerCase()))
  ) {
    return { matched: true, score: 0.96, matchedOn: 'tamil_phrase' };
  }
  if (
    resolvedBrandGeneric &&
    (brand === resolvedBrandGeneric.toLowerCase() ||
      generic.includes(resolvedBrandGeneric.toLowerCase()))
  ) {
    return { matched: true, score: 0.95, matchedOn: 'brand_alias' };
  }
  if (brand.includes(q) || q.includes(brand)) {
    return { matched: true, score: 0.92, matchedOn: 'brand' };
  }
  if (generic && (generic.includes(q) || q.includes(generic))) {
    return { matched: true, score: 0.9, matchedOn: 'generic' };
  }

  const queryTokens = q.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  const brandScore = Math.max(
    levenshteinSimilarity(q, brand),
    ...queryTokens.map((qt) => bestTokenSimilarity(qt, brand))
  );
  const genericScore = generic
    ? Math.max(
        levenshteinSimilarity(q, generic),
        ...queryTokens.map((qt) => bestTokenSimilarity(qt, generic))
      )
    : 0;

  const bestScore = Math.max(brandScore, genericScore);
  if (bestScore >= threshold) {
    return {
      matched: true,
      score: Math.round(bestScore * 1000) / 1000,
      matchedOn: brandScore >= genericScore ? 'brand_fuzzy' : 'generic_fuzzy',
    };
  }

  return { matched: false, score: Math.round(bestScore * 1000) / 1000, matchedOn: null };
}

/**
 * Find all medicines matching queryName at or above the similarity threshold.
 */
export function findMatchingMedicines(queryName, medicines, threshold = 0.6) {
  return medicines
    .map((med) => ({
      medicine: med,
      ...matchMedicineName(queryName, med, threshold),
    }))
    .filter((entry) => entry.matched)
    .sort((a, b) => b.score - a.score);
}
