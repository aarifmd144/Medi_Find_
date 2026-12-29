import Tesseract from 'tesseract.js';
import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { findMatchingMedicines } from '../utils/fuzzyMatch.js';

const STRENGTH_RE = /\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu(?:\/ml)?\b|%))/i;
const DOSAGE_RE =
  /\b((?:once|twice|thrice)\s+(?:a\s+day|daily)|(?:1|2|3|4)\s*times?\s*(?:daily|a\s*day)|OD|BD|TDS|QID|HS|SOS|stat|(?:after|before)\s+food)\b/i;
const MED_LINE_HINT_RE = /\b(?:tab|tablet|cap|capsule|syp|syrup|inj|iv|im|rx|sachets?|drops?)\b/i;

const VISION_EXTRACTION_PROMPT = [
  "You are a clinical pharmacist reading a doctor's handwritten or printed prescription image.",
  'Extract ONLY the prescribed medicines, IV fluids, injections, syrups, drops, or sachets.',
  'Do NOT include patient vitals (BP, PR, RBS, Temp), diagnosis/impression (Imp, O/E), or general non-medicine advice (e.g. "Adequate fluid intake", "Rest").',
  'Keep the clean medicine/product name in "name", put concentration/dose in "strength" (e.g. "5%", "500mg"), and route/frequency in "dosage" (e.g. "IV stat", "twice daily").',
  'Return strict JSON only: {"items":[{"name":"...","strength":"...","dosage":"...","quantity":1,"confidence":0.95}]}',
].join(' ');

function parseJsonResponse(content) {
  const cleaned = String(content || '{}')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || '{}');
}

function enrichWithCatalogue(extractedItems, catalogue) {
  return extractedItems.map((item) => {
    const matches = findMatchingMedicines(item.name, catalogue, 0.78);
    const best = matches[0] || null;
    const confidence =
      typeof item.confidence === 'number'
        ? Math.round(item.confidence * 100) / 100
        : best
          ? Math.round(best.score * 100) / 100
          : 0.4;

    return {
      name: best ? best.medicine.name : item.name,
      extractedName: item.name,
      strength: item.strength || best?.medicine.strength || '',
      dosage: item.dosage || 'As directed by physician',
      quantity: Math.max(1, Number.parseInt(item.quantity, 10) || 1),
      confidence,
      lowConfidence: confidence < 0.75 || !best,
      matchedMedicineId: best?.medicine.id || null,
      genericName: best?.medicine.generic_name || null,
      requiresPrescription: Boolean(best?.medicine.requires_prescription),
    };
  });
}

export function parseOcrTextToItems(rawText, catalogue) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 3);

  const seenMedicineIds = new Set();
  const parsed = [];

  for (const line of lines) {
    const strengthMatch = line.match(STRENGTH_RE);
    const dosageMatch = line.match(DOSAGE_RE);

    // Clean line to isolate candidate medicine name
    const cleaned = line
      .replace(STRENGTH_RE, '')
      .replace(DOSAGE_RE, '')
      .replace(/\b(?:tab|tablet|cap|capsule|syp|syrup|inj|rx|qty|x\d+)\b/gi, '')
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned || cleaned.length < 3) continue;

    // Try matching the cleaned phrase and individual words against catalogue
    const matches = findMatchingMedicines(cleaned, catalogue, 0.6);
    let best = matches[0] || null;

    if (!best) {
      const words = cleaned.split(' ').filter((w) => w.length >= 4);
      for (const word of words) {
        const wordMatches = findMatchingMedicines(word, catalogue, 0.65);
        if (wordMatches[0] && (!best || wordMatches[0].score > best.score)) {
          best = wordMatches[0];
        }
      }
    }

    if (best && !seenMedicineIds.has(best.medicine.id)) {
      seenMedicineIds.add(best.medicine.id);
      parsed.push({
        name: best.medicine.name,
        extractedName: cleaned,
        strength: strengthMatch ? strengthMatch[1] : best.medicine.strength || '',
        dosage: dosageMatch ? dosageMatch[1] : 'As directed by physician',
        quantity: 1,
        confidence: Math.round(best.score * 100) / 100,
        lowConfidence: best.score < 0.75,
        matchedMedicineId: best.medicine.id,
        genericName: best.medicine.generic_name,
        requiresPrescription: Boolean(best.medicine.requires_prescription),
      });
    } else if (!best && (strengthMatch || dosageMatch || MED_LINE_HINT_RE.test(line))) {
      parsed.push({
        name: cleaned,
        extractedName: cleaned,
        strength: strengthMatch ? strengthMatch[1] : '',
        dosage: dosageMatch ? dosageMatch[1] : 'As directed by physician',
        quantity: 1,
        confidence: 0.4,
        lowConfidence: true,
        matchedMedicineId: null,
        genericName: null,
        requiresPrescription: false,
      });
    }
  }

  return parsed;
}

function normalizeImageMimeType(mimeType) {
  const m = String(mimeType || '').toLowerCase().trim();
  if (m === 'image/png' || m === 'image/webp' || m === 'image/gif') return m;
  return 'image/jpeg';
}

async function extractWithOpenRouter(imageBuffer, mimeType, catalogue) {
  const base64 = imageBuffer.toString('base64');
  const dataUrl = `data:${normalizeImageMimeType(mimeType)};base64,${base64}`;
  const isFreeModel = String(env.openRouterModel || '').includes(':free');

  const body = {
    model: env.openRouterModel,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: VISION_EXTRACTION_PROMPT,
          },
          {
            type: 'image_url',
            image_url: { url: dataUrl },
          },
        ],
      },
    ],
  };
  if (!isFreeModel) {
    body.response_format = { type: 'json_object' };
  }

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.openRouterApiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`OpenRouter ${response.status}: ${errText.slice(0, 160)}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content || '{}';
  const parsed = parseJsonResponse(content);
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  return enrichWithCatalogue(rawItems, catalogue);
}

async function extractWithGemini(imageBuffer, mimeType, catalogue) {
  const base64 = imageBuffer.toString('base64');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    env.geminiModel
  )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: VISION_EXTRACTION_PROMPT,
            },
            {
              inline_data: {
                mime_type: normalizeImageMimeType(mimeType),
                data: base64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini ${response.status}: ${errText.slice(0, 160)}`);
  }

  const data = await response.json();
  const content = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = parseJsonResponse(content);
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  return enrichWithCatalogue(rawItems, catalogue);
}

/**
 * Extract medicines from a prescription image.
 * Uses Google Gemini Vision (GEMINI_API_KEY) or OpenRouter Vision (OPENROUTER_API_KEY)
 * when configured, otherwise falls back to local Tesseract OCR + fuzzy matching.
 */
export async function extractPrescriptionMedicines(
  imageBuffer,
  mimeType = 'image/jpeg',
  { ocrRunner = null } = {}
) {
  const { rows: catalogue } = await query(
    `SELECT id, name, generic_name, strength, requires_prescription FROM medicines`
  );

  const warnings = [];

  if (env.geminiApiKey) {
    try {
      const items = await extractWithGemini(imageBuffer, mimeType, catalogue);
      return {
        extractionMethod: 'gemini_vision',
        rawText: null,
        items,
        warnings,
      };
    } catch (err) {
      warnings.push(err.message);
      console.warn('[prescriptionExtractor] Gemini Vision failed, falling back:', err.message);
    }
  }

  if (env.openRouterApiKey) {
    try {
      const items = await extractWithOpenRouter(imageBuffer, mimeType, catalogue);
      return {
        extractionMethod: 'openrouter_vision',
        rawText: null,
        items,
        warnings,
      };
    } catch (err) {
      warnings.push(err.message);
      console.warn('[prescriptionExtractor] OpenRouter Vision failed, falling back:', err.message);
    }
  }

  let rawText = '';
  if (typeof ocrRunner === 'function') {
    rawText = await ocrRunner(imageBuffer);
  } else {
    try {
      const result = await Tesseract.recognize(imageBuffer, 'eng');
      rawText = result?.data?.text || '';
    } catch {
      rawText = '';
    }
  }

  const items = parseOcrTextToItems(rawText, catalogue);
  return {
    extractionMethod: 'tesseract_ocr',
    rawText,
    items,
    warnings,
  };
}
