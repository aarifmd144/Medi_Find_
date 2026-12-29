import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, withTransaction } from '../config/db.js';
import { GENERIC_TO_BRAND_ALIASES, normalizeIngredient } from '../utils/brandMapping.js';
import { runMigrations } from './run.js';

const DEMO_PASSWORD = 'Password123!';

const MEDICINES = [
  ['Paracetamol', 'Acetaminophen', 'Micro Labs', 'Analgesic', 'Tablet', '500mg', false, 32.0],
  ['Amoxicillin', 'Amoxicillin Trihydrate', 'Cipla', 'Antibiotic', 'Capsule', '250mg', true, 85.5],
  ['Metformin', 'Metformin Hydrochloride', 'USV', 'Antidiabetic', 'Tablet', '500mg', true, 48.0],
  ['Atorvastatin', 'Atorvastatin Calcium', 'Sun Pharma', 'Cardiovascular', 'Tablet', '10mg', true, 92.0],
  ['Azithromycin', 'Azithromycin', 'Alkem', 'Antibiotic', 'Tablet', '500mg', true, 118.0],
  ['Omeprazole', 'Omeprazole', 'Dr. Reddy\'s', 'Gastrointestinal', 'Capsule', '20mg', false, 54.0],
  ['Cetirizine', 'Cetirizine Hydrochloride', 'GSK', 'Antihistamine', 'Tablet', '10mg', false, 24.0],
  ['Losartan', 'Losartan Potassium', 'Torrent', 'Cardiovascular', 'Tablet', '50mg', true, 76.0],
  ['Pantoprazole', 'Pantoprazole Sodium', 'Aristo', 'Gastrointestinal', 'Tablet', '40mg', false, 68.0],
  ['Ibuprofen', 'Ibuprofen', 'Abbott', 'Analgesic', 'Tablet', '400mg', false, 29.5],
  ['Amlodipine', 'Amlodipine Besylate', 'Pfizer', 'Cardiovascular', 'Tablet', '5mg', true, 44.0],
  ['Ciprofloxacin', 'Ciprofloxacin', 'Cipla', 'Antibiotic', 'Tablet', '500mg', true, 74.0],
  ['Montelukast', 'Montelukast Sodium', 'Sun Pharma', 'Respiratory', 'Tablet', '10mg', true, 112.0],
  ['Glimepiride', 'Glimepiride', 'Sanofi', 'Antidiabetic', 'Tablet', '2mg', true, 88.0],
  ['Telmisartan', 'Telmisartan', 'Glenmark', 'Cardiovascular', 'Tablet', '40mg', true, 105.0],
  ['Doxycycline', 'Doxycycline Hyclate', 'Pfizer', 'Antibiotic', 'Capsule', '100mg', true, 64.0],
  ['Salbutamol Inhaler', 'Salbutamol', 'Cipla', 'Respiratory', 'Inhaler', '100mcg', true, 165.0],
  ['Insulin Glargine', 'Insulin Glargine', 'Sanofi', 'Antidiabetic', 'Injection', '100IU/ml', true, 680.0],
  ['Levocetirizine', 'Levocetirizine', 'UCB', 'Antihistamine', 'Tablet', '5mg', false, 38.0],
  ['Rabeprazole', 'Rabeprazole Sodium', 'Eisai', 'Gastrointestinal', 'Tablet', '20mg', false, 72.0],
  ['Rosuvastatin', 'Rosuvastatin', 'AstraZeneca', 'Cardiovascular', 'Tablet', '10mg', true, 134.0],
  ['Clopidogrel', 'Clopidogrel Bisulfate', 'Sanofi', 'Cardiovascular', 'Tablet', '75mg', true, 96.0],
  ['Cefixime', 'Cefixime', 'Lupin', 'Antibiotic', 'Tablet', '200mg', true, 126.0],
  ['Vitamin D3', 'Cholecalciferol', 'Abbott', 'Supplement', 'Capsule', '60000IU', false, 145.0],
  ['ORS Electrolyte', 'Oral Rehydration Salts', 'FDC', 'Hydration', 'Sachet', '21g', false, 22.0],
];

const PHARMACIES = [
  {
    ownerName: 'Kavitha Raman',
    email: 'owner1@medifind.in',
    phone: '+91-98401-10001',
    name: 'Apollo Care Pharmacy',
    licence: 'TN-CHN-2026-1001',
    gstin: '33AAACA1234A1Z5',
    address: '42 Cathedral Road, Gopalapuram',
    city: 'Chennai',
    lat: 13.0498,
    lng: 80.2565,
  },
  {
    ownerName: 'Suresh Nair',
    email: 'owner2@medifind.in',
    phone: '+91-98401-10002',
    name: 'MedPlus Health Hub',
    licence: 'TN-CHN-2026-1002',
    gstin: '33AAACB2234B1Z2',
    address: '18 Anna Salai, Teynampet',
    city: 'Chennai',
    lat: 13.0412,
    lng: 80.2491,
  },
  {
    ownerName: 'Meenakshi Sundaram',
    email: 'owner3@medifind.in',
    phone: '+91-98401-10003',
    name: 'Lifeline Medicals',
    licence: 'TN-CHN-2026-1003',
    gstin: '33AAACC3234C1Z8',
    address: '105 LB Road, Adyar',
    city: 'Chennai',
    lat: 13.0012,
    lng: 80.2565,
  },
  {
    ownerName: 'Rajeshwari Iyer',
    email: 'owner4@medifind.in',
    phone: '+91-98401-10004',
    name: 'Wellness Forever Chemists',
    licence: 'TN-CHN-2026-1004',
    gstin: '33AAACD4234D1Z1',
    address: '77 2nd Avenue, Anna Nagar',
    city: 'Chennai',
    lat: 13.085,
    lng: 80.2101,
  },
  {
    ownerName: 'Arvind Krishnan',
    email: 'owner5@medifind.in',
    phone: '+91-98401-10005',
    name: 'GreenCross Pharmacy',
    licence: 'TN-CHN-2026-1005',
    gstin: '33AAACE5234E1Z7',
    address: '12 Velachery Main Road, Velachery',
    city: 'Chennai',
    lat: 12.9815,
    lng: 80.218,
  },
  {
    ownerName: 'Divya Balasubramanian',
    email: 'owner6@medifind.in',
    phone: '+91-98401-10006',
    name: 'Sri Murugan Medicals',
    licence: 'TN-CHN-2026-1006',
    gstin: '33AAACF6234F1Z3',
    address: '54 Luz Church Road, Mylapore',
    city: 'Chennai',
    lat: 13.0339,
    lng: 80.2682,
  },
];

const SUPPLIERS = [
  {
    contactName: 'Vikram Menon',
    email: 'supplier1@medifind.in',
    companyName: 'MedSupply Co.',
    licence: 'TN-SUP-2026-2001',
    gstin: '33AAACS1111A1Z4',
    phone: '+91-98402-20001',
    address: 'Plot 14, Guindy Industrial Estate',
    city: 'Chennai',
    lat: 13.0067,
    lng: 80.2206,
  },
  {
    contactName: 'Nandini Rao',
    email: 'supplier2@medifind.in',
    companyName: 'Apex Pharma Distributors',
    licence: 'TN-SUP-2026-2002',
    gstin: '33AAACS2222B1Z9',
    phone: '+91-98402-20002',
    address: '88 Ambattur Industrial Estate',
    city: 'Chennai',
    lat: 13.0982,
    lng: 80.1622,
  },
  {
    contactName: 'Deepak Sharma',
    email: 'supplier3@medifind.in',
    companyName: 'SouthCare ColdChain Logistics',
    licence: 'TN-SUP-2026-2003',
    gstin: '33AAACS3333C1Z2',
    phone: '+91-98402-20003',
    address: '29 Sriperumbudur Logistics Park',
    city: 'Chennai',
    lat: 12.9675,
    lng: 79.9419,
  },
];

export async function seedDemoData() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  return withTransaction(async (client) => {
    // 1. Seed 1 admin
    await client.query(
      `INSERT INTO users (full_name, email, password_hash, role, status, phone, email_verified, email_verified_at)
       VALUES ($1, $2, $3, 'admin', 'active', $4, TRUE, NOW())
       ON CONFLICT (email) DO NOTHING`,
      ['MediFind Admin', 'admin@medifind.in', passwordHash, '+91-98400-00001']
    );

    // 2. Seed 3 customers
    const customers = [
      ['Anand Sundaram', 'anand@medifind.in', '+91-98400-10001'],
      ['Priya Venkat', 'priya@medifind.in', '+91-98400-10002'],
      ['Karthik Subramanian', 'karthik@medifind.in', '+91-98400-10003'],
    ];
    for (const [name, email, phone] of customers) {
      await client.query(
        `INSERT INTO users (full_name, email, password_hash, role, status, phone, email_verified, email_verified_at)
         VALUES ($1, $2, $3, 'customer', 'active', $4, TRUE, NOW())
         ON CONFLICT (email) DO NOTHING`,
        [name, email, passwordHash, phone]
      );
    }

    // 3. Seed 6 owners + 6 pharmacies
    const pharmacyIds = [];
    for (const ph of PHARMACIES) {
      const userRes = await client.query(
        `INSERT INTO users (full_name, email, password_hash, role, status, phone)
         VALUES ($1, $2, $3, 'owner', 'active', $4)
         ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
         RETURNING id`,
        [ph.ownerName, ph.email, passwordHash, ph.phone]
      );
      const ownerId = userRes.rows[0].id;

      const phRes = await client.query(
        `INSERT INTO pharmacies (owner_id, name, drug_licence_no, gstin, phone, address, city, latitude, longitude, is_open, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, 'verified')
         ON CONFLICT (drug_licence_no) DO UPDATE SET name = EXCLUDED.name, status = 'verified'
         RETURNING id`,
        [ownerId, ph.name, ph.licence, ph.gstin, ph.phone, ph.address, ph.city, ph.lat, ph.lng]
      );
      pharmacyIds.push(phRes.rows[0].id);
    }

    // 4. Seed 3 suppliers
    const supplierIds = [];
    for (const sup of SUPPLIERS) {
      const userRes = await client.query(
        `INSERT INTO users (full_name, email, password_hash, role, status, phone)
         VALUES ($1, $2, $3, 'supplier', 'active', $4)
         ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
         RETURNING id`,
        [sup.contactName, sup.email, passwordHash, sup.phone]
      );
      const userId = userRes.rows[0].id;

      const supRes = await client.query(
        `INSERT INTO suppliers (user_id, company_name, drug_licence_no, gstin, phone, address, city, latitude, longitude, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'approved')
         ON CONFLICT (drug_licence_no) DO UPDATE SET company_name = EXCLUDED.company_name
         RETURNING id`,
        [userId, sup.companyName, sup.licence, sup.gstin, sup.phone, sup.address, sup.city, sup.lat, sup.lng]
      );
      supplierIds.push(supRes.rows[0].id);
    }

    // 5. Seed 25 medicines + medicine_compositions
    const medicineIds = [];
    for (const [name, generic, manufacturer, category, form, strength, rx, mrp] of MEDICINES) {
      const medRes = await client.query(
        `INSERT INTO medicines (name, generic_name, manufacturer, category, dosage_form, strength, requires_prescription, mrp)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (name, strength) DO UPDATE SET mrp = EXCLUDED.mrp
         RETURNING id, mrp`,
        [name, generic, manufacturer, category, form, strength, rx, mrp]
      );
      const med = medRes.rows[0];
      medicineIds.push(med);

      const canonicalGeneric =
        name === 'Paracetamol'
          ? 'Paracetamol'
          : normalizeIngredient(generic) === 'paracetamol'
            ? 'Paracetamol'
            : generic;
      const aliases = GENERIC_TO_BRAND_ALIASES[canonicalGeneric.toLowerCase()] || [];

      await client.query(
        `INSERT INTO medicine_compositions (medicine_id, generic_ingredient, strength, brand_aliases)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (medicine_id, generic_ingredient, strength) DO UPDATE
         SET brand_aliases = EXCLUDED.brand_aliases`,
        [med.id, canonicalGeneric, strength, aliases]
      );
    }

    // 6. Seed sample stock across the 6 pharmacies
    for (let pIdx = 0; pIdx < pharmacyIds.length; pIdx++) {
      const pharmacyId = pharmacyIds[pIdx];
      for (let offset = 0; offset < 6; offset++) {
        const med = medicineIds[(pIdx * 4 + offset) % medicineIds.length];
        const batchNo = `BATCH-${pharmacyId}-${med.id}`;
        const qty = 15 + ((pIdx + offset) * 7) % 60;
        const expiryYear = 2027 + ((pIdx + offset) % 2);
        const expiryDate = `${expiryYear}-0${((offset % 9) + 1)}-28`;

        await client.query(
          `INSERT INTO pharmacy_stock (pharmacy_id, medicine_id, batch_no, quantity, unit_price, expiry_date, low_stock_threshold)
           VALUES ($1, $2, $3, $4, $5, $6, 10)
           ON CONFLICT (pharmacy_id, medicine_id, batch_no) DO NOTHING`,
          [pharmacyId, med.id, batchNo, qty, med.mrp, expiryDate]
        );
      }
    }

    // 7. Seed supplier_catalogue for the 3 suppliers across medicines
    for (let sIdx = 0; sIdx < supplierIds.length; sIdx++) {
      const supplierId = supplierIds[sIdx];
      for (let mIdx = 0; mIdx < medicineIds.length; mIdx++) {
        const med = medicineIds[mIdx];
        const wholesalePrice = Math.round(Number(med.mrp) * (0.68 + sIdx * 0.04) * 100) / 100;
        const minOrderQty = 10 + sIdx * 5;
        const availableStock = 250 + mIdx * 10;
        const expectedDays = 1 + sIdx;

        await client.query(
          `INSERT INTO supplier_catalogue (supplier_id, medicine_id, wholesale_price, min_order_qty, available_stock, expected_delivery_days)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (supplier_id, medicine_id) DO NOTHING`,
          [supplierId, med.id, wholesalePrice, minOrderQty, availableStock, expectedDays]
        );
      }
    }

    // 8. Seed curated openFDA / RxNorm-derived drug interactions
    const INTERACTIONS = [
      ['clopidogrel', 'omeprazole', 'major', 'Omeprazole inhibits CYP2C19 activation of clopidogrel, reducing antiplatelet efficacy.'],
      ['clopidogrel', 'ibuprofen', 'major', 'Concurrent NSAID use with clopidogrel increases gastrointestinal bleeding risk.'],
      ['ibuprofen', 'losartan', 'moderate', 'NSAIDs may attenuate the antihypertensive effect of losartan and impair renal function.'],
      ['ibuprofen', 'telmisartan', 'moderate', 'NSAIDs can reduce angiotensin receptor blocker efficacy and increase renal risk.'],
      ['ciprofloxacin', 'metformin', 'moderate', 'Fluoroquinolones may alter blood glucose control when taken with metformin.'],
      ['atorvastatin', 'azithromycin', 'moderate', 'Macrolides can increase statin exposure and risk of myopathy.'],
      ['amoxicillin', 'doxycycline', 'minor', 'Bacteriostatic tetracyclines may theoretically antagonize bactericidal penicillins.'],
      ['ciprofloxacin', 'ibuprofen', 'moderate', 'Concurrent NSAIDs and fluoroquinolones may increase CNS stimulation risk.'],
    ];

    for (const [a, b, severity, description] of INTERACTIONS) {
      const [ingA, ingB] = [a, b].sort();
      await client.query(
        `INSERT INTO drug_interactions (ingredient_a, ingredient_b, severity, description, source)
         VALUES ($1, $2, $3, $4, 'openFDA / RxNorm curated dataset')
         ON CONFLICT (ingredient_a, ingredient_b) DO NOTHING`,
        [ingA, ingB, severity, description]
      );
    }

    return {
      admins: 1,
      customers: customers.length,
      pharmacies: pharmacyIds.length,
      suppliers: SUPPLIERS.length,
      medicines: medicineIds.length,
    };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(() => seedDemoData())
    .then(async (summary) => {
      console.log('Seed complete:', summary);
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await pool.end();
      process.exit(1);
    });
}
