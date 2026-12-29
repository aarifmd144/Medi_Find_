import { query } from '../config/db.js';
import { normalizeIngredient, resolveBrandToGeneric } from '../utils/brandMapping.js';
import { findMatchingMedicines } from '../utils/fuzzyMatch.js';

const SALT_SUFFIX_RE =
  /\s+(?:bisulfate|hydrochloride|sodium|potassium|calcium|trihydrate|hyclate|besylate|maleate|tartrate|fumarate)$/i;

function normalizeBaseIngredient(raw) {
  return normalizeIngredient(raw).replace(SALT_SUFFIX_RE, '').trim();
}

/**
 * Check known drug interactions strictly from the trusted `drug_interactions`
 * dataset (derived from openFDA / RxNorm sources).
 * NEVER invents interactions. If a pair is not in the dataset, returns
 * "no information available" rather than "safe".
 */
export async function checkDrugInteractions(medicineNames = []) {
  const cleaned = medicineNames
    .map((n) => String(n || '').trim())
    .filter(Boolean);

  if (cleaned.length < 2) {
    return [];
  }

  const { rows: medRows } = await query(`
    SELECT m.id, m.name, m.generic_name, m.strength, mc.generic_ingredient
    FROM medicines m
    LEFT JOIN medicine_compositions mc ON mc.medicine_id = m.id
  `);

  const resolved = cleaned.map((inputName) => {
    const brandMapped = resolveBrandToGeneric(inputName);
    if (brandMapped) {
      return { inputName, ingredient: normalizeBaseIngredient(brandMapped) };
    }
    const matches = findMatchingMedicines(inputName, medRows, 0.6);
    if (matches.length > 0) {
      const m = matches[0].medicine;
      return {
        inputName,
        ingredient: normalizeBaseIngredient(m.generic_ingredient || m.generic_name || m.name),
      };
    }
    return { inputName, ingredient: normalizeBaseIngredient(inputName) };
  });

  const results = [];
  const seenPairs = new Set();

  for (let i = 0; i < resolved.length; i += 1) {
    for (let j = i + 1; j < resolved.length; j += 1) {
      const left = resolved[i];
      const right = resolved[j];
      if (!left.ingredient || !right.ingredient || left.ingredient === right.ingredient) {
        continue;
      }

      const [ingA, ingB] = [left.ingredient, right.ingredient].sort();
      const pairKey = `${ingA}|${ingB}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const { rows } = await query(
        `SELECT severity, description, source
         FROM drug_interactions
         WHERE LOWER(ingredient_a) = $1 AND LOWER(ingredient_b) = $2
         LIMIT 1`,
        [ingA, ingB]
      );

      if (rows.length > 0) {
        results.push({
          pair: [left.inputName, right.inputName],
          ingredients: [ingA, ingB],
          status: 'interaction_found',
          severity: rows[0].severity,
          description: rows[0].description,
          source: rows[0].source,
        });
      } else {
        results.push({
          pair: [left.inputName, right.inputName],
          ingredients: [ingA, ingB],
          status: 'no_information',
          severity: null,
          description: 'no information available',
          source: 'openFDA / RxNorm curated dataset',
        });
      }
    }
  }

  return results;
}
