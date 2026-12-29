ALTER TABLE prescriptions
  DROP CONSTRAINT IF EXISTS prescriptions_extraction_method_check;

ALTER TABLE prescriptions
  ADD CONSTRAINT prescriptions_extraction_method_check
  CHECK (extraction_method IN ('gemini_vision', 'openrouter_vision', 'tesseract_ocr'));
