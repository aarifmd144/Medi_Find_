import { query, withTransaction } from '../config/db.js';

/**
 * Generate 60 days of realistic SYNTHETIC daily sales data for seeded
 * verified pharmacies and medicines, including weekly seasonality and
 * festival / monsoon demand spikes. Clearly marked as is_synthetic = TRUE.
 */
export async function generateSyntheticSales60Days() {
  const [phRes, medRes] = await Promise.all([
    query(`SELECT id FROM pharmacies WHERE status = 'verified' ORDER BY id ASC LIMIT 6`),
    query(`SELECT id FROM medicines ORDER BY id ASC LIMIT 10`),
  ]);

  if (phRes.rows.length === 0 || medRes.rows.length === 0) {
    return { rowsInserted: 0, isSynthetic: true };
  }

  const today = new Date();
  let rowsInserted = 0;

  await withTransaction(async (client) => {
    for (const ph of phRes.rows) {
      for (let mIdx = 0; mIdx < medRes.rows.length; mIdx += 1) {
        const med = medRes.rows[mIdx];
        const baseDemand = 4 + (ph.id + mIdx) % 6;

        for (let dayOffset = 59; dayOffset >= 0; dayOffset -= 1) {
          const d = new Date(today);
          d.setDate(today.getDate() - dayOffset);
          const dateStr = d.toISOString().slice(0, 10);
          const dow = d.getDay(); // 0=Sun..6=Sat

          // Weekly seasonality: Monday & Saturday higher, Sunday slightly lower
          const weeklyFactor = dow === 1 || dow === 6 ? 1.35 : dow === 0 ? 0.75 : 1.0;
          // Festival / monsoon window (e.g., days 15..22 and 40..47)
          const isFestivalOrMonsoon =
            (dayOffset >= 15 && dayOffset <= 22) || (dayOffset >= 40 && dayOffset <= 47);
          const eventBoost = isFestivalOrMonsoon ? 1.45 : 1.0;
          const trend = 1 + (59 - dayOffset) * 0.004;
          const deterministicWave = ((ph.id * 7 + mIdx * 13 + dayOffset * 5) % 5) - 2;

          const units = Math.max(
            0,
            Math.round(baseDemand * weeklyFactor * eventBoost * trend + deterministicWave)
          );

          await client.query(
            `INSERT INTO synthetic_sales_history (
               pharmacy_id, medicine_id, sale_date, units_sold, day_of_week, is_festival_or_monsoon, is_synthetic
             )
             VALUES ($1, $2, $3, $4, $5, $6, TRUE)
             ON CONFLICT (pharmacy_id, medicine_id, sale_date) DO UPDATE SET
               units_sold = EXCLUDED.units_sold,
               is_festival_or_monsoon = EXCLUDED.is_festival_or_monsoon`,
            [ph.id, med.id, dateStr, units, dow, isFestivalOrMonsoon]
          );
          rowsInserted += 1;
        }
      }
    }
  });

  return { rowsInserted, isSynthetic: true };
}

function computeMetrics(actuals, preds) {
  let absErr = 0;
  let absActual = 0;
  let sqErr = 0;
  for (let i = 0; i < actuals.length; i += 1) {
    const err = actuals[i] - preds[i];
    absErr += Math.abs(err);
    absActual += Math.abs(actuals[i]);
    sqErr += err * err;
  }
  const wape = absActual > 0 ? Math.round((absErr / absActual) * 10000) / 100 : 0;
  const rmse = actuals.length > 0 ? Math.round(Math.sqrt(sqErr / actuals.length) * 10000) / 10000 : 0;
  return { wape, rmse };
}

// 1. Baseline Least-Squares Linear Trend
function predictLeastSquaresTrend(trainSeries, testLen) {
  const n = trainSeries.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += i;
    sumY += trainSeries[i].units_sold;
    sumXY += i * trainSeries[i].units_sold;
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  const slope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slope * sumX) / n;

  const preds = [];
  for (let k = 0; k < testLen; k += 1) {
    preds.push(Math.max(0, intercept + slope * (n + k)));
  }
  return preds;
}

// 2. ARIMA-style seasonal differenced AR(7) + MA(1)
function predictSeasonalArima(trainSeries, testLen) {
  const history = trainSeries.map((r) => r.units_sold);
  const preds = [];
  let prevError = 0;

  for (let k = 0; k < testLen; k += 1) {
    const idx = history.length;
    const lag1 = history[idx - 1] ?? 0;
    const lag7 = history[idx - 7] ?? lag1;
    const lag8 = history[idx - 8] ?? lag7;
    // Seasonal AR + differenced momentum + MA correction
    const pred = Math.max(0, 0.55 * lag7 + 0.45 * lag1 + 0.15 * (lag1 - lag8) + 0.1 * prevError);
    preds.push(pred);
    history.push(pred);
    prevError = pred - lag1;
  }
  return preds;
}

// 3. Gradient Boosting Trees (decision stumps over weekly, festival/monsoon, lag, rolling features)
function buildFeatures(series, idx) {
  const row = series[idx];
  const lag1 = idx >= 1 ? series[idx - 1].units_sold : row.units_sold;
  const lag7 = idx >= 7 ? series[idx - 7].units_sold : lag1;
  let sum7 = 0;
  let cnt7 = 0;
  for (let j = Math.max(0, idx - 7); j < idx; j += 1) {
    sum7 += series[j].units_sold;
    cnt7 += 1;
  }
  const rolling7 = cnt7 > 0 ? sum7 / cnt7 : lag1;
  return {
    timeTrend: idx,
    dow: row.day_of_week,
    isWeekend: row.day_of_week === 0 || row.day_of_week === 6 ? 1 : 0,
    isMonday: row.day_of_week === 1 ? 1 : 0,
    isFestivalOrMonsoon: row.is_festival_or_monsoon ? 1 : 0,
    lag1,
    lag7,
    rolling7,
  };
}

function trainAndPredictGradientBoosting(fullSeries, trainLen) {
  const trainX = [];
  const trainY = [];
  for (let i = 7; i < trainLen; i += 1) {
    trainX.push(buildFeatures(fullSeries, i));
    trainY.push(fullSeries[i].units_sold);
  }

  const basePred = trainY.reduce((a, b) => a + b, 0) / Math.max(1, trainY.length);
  const residuals = trainY.map((y) => y - basePred);
  const featureKeys = [
    'rolling7',
    'lag7',
    'lag1',
    'isFestivalOrMonsoon',
    'isWeekend',
    'isMonday',
    'dow',
    'timeTrend',
  ];

  const learningRate = 0.22;
  const stumps = [];

  for (let round = 0; round < 18; round += 1) {
    let bestStump = null;
    let bestLoss = Infinity;

    for (const key of featureKeys) {
      const vals = Array.from(new Set(trainX.map((x) => x[key]))).sort((a, b) => a - b);
      for (const thresh of vals) {
        let leftSum = 0;
        let leftCnt = 0;
        let rightSum = 0;
        let rightCnt = 0;
        for (let i = 0; i < trainX.length; i += 1) {
          if (trainX[i][key] <= thresh) {
            leftSum += residuals[i];
            leftCnt += 1;
          } else {
            rightSum += residuals[i];
            rightCnt += 1;
          }
        }
        if (leftCnt === 0 || rightCnt === 0) continue;
        const leftVal = leftSum / leftCnt;
        const rightVal = rightSum / rightCnt;

        let loss = 0;
        for (let i = 0; i < trainX.length; i += 1) {
          const pred = trainX[i][key] <= thresh ? leftVal : rightVal;
          const diff = residuals[i] - pred;
          loss += diff * diff;
        }
        if (loss < bestLoss) {
          bestLoss = loss;
          bestStump = { key, thresh, leftVal, rightVal };
        }
      }
    }

    if (!bestStump) break;
    stumps.push(bestStump);
    for (let i = 0; i < trainX.length; i += 1) {
      const step =
        trainX[i][bestStump.key] <= bestStump.thresh ? bestStump.leftVal : bestStump.rightVal;
      residuals[i] -= learningRate * step;
    }
  }

  const preds = [];
  for (let i = trainLen; i < fullSeries.length; i += 1) {
    const feat = buildFeatures(fullSeries, i);
    let yHat = basePred;
    for (const st of stumps) {
      yHat += learningRate * (feat[st.key] <= st.thresh ? st.leftVal : st.rightVal);
    }
    preds.push(Math.max(0, yHat));
  }
  return preds;
}

/**
 * Evaluate Least-Squares Trend, ARIMA, and Gradient Boosting on the same
 * 60-day synthetic sales dataset using WAPE and RMSE, and store results.
 */
export async function runForecastComparison() {
  const existing = await query(`SELECT COUNT(*)::int AS cnt FROM synthetic_sales_history`);
  if (existing.rows[0].cnt === 0) {
    await generateSyntheticSales60Days();
  }

  const { rows } = await query(
    `SELECT pharmacy_id, medicine_id, sale_date, units_sold, day_of_week, is_festival_or_monsoon
     FROM synthetic_sales_history
     ORDER BY pharmacy_id ASC, medicine_id ASC, sale_date ASC`
  );

  const grouped = new Map();
  for (const r of rows) {
    const k = `${r.pharmacy_id}:${r.medicine_id}`;
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(r);
  }

  const trainDays = 46;
  const testDays = 14;
  const actualAll = [];
  const lsPredAll = [];
  const arimaPredAll = [];
  const gbPredAll = [];

  for (const series of grouped.values()) {
    if (series.length < 60) continue;
    const train = series.slice(0, trainDays);
    const test = series.slice(trainDays, trainDays + testDays);

    const lsPreds = predictLeastSquaresTrend(train, testDays);
    const arimaPreds = predictSeasonalArima(train, testDays);
    const gbPreds = trainAndPredictGradientBoosting(series.slice(0, trainDays + testDays), trainDays);

    for (let i = 0; i < test.length; i += 1) {
      actualAll.push(test[i].units_sold);
      lsPredAll.push(lsPreds[i]);
      arimaPredAll.push(arimaPreds[i]);
      gbPredAll.push(gbPreds[i]);
    }
  }

  const models = [
    {
      modelName: 'least_squares_trend',
      ...computeMetrics(actualAll, lsPredAll),
      featuresUsed: ['time_trend'],
    },
    {
      modelName: 'arima_seasonal',
      ...computeMetrics(actualAll, arimaPredAll),
      featuresUsed: ['lag_1', 'lag_7', 'differenced_momentum'],
    },
    {
      modelName: 'gradient_boosting',
      ...computeMetrics(actualAll, gbPredAll),
      featuresUsed: [
        'time_trend',
        'day_of_week',
        'is_weekend',
        'is_festival_or_monsoon',
        'lag_1',
        'lag_7',
        'rolling_7d_mean',
      ],
    },
  ];

  await withTransaction(async (client) => {
    await client.query(`DELETE FROM forecast_evaluations`);
    for (const m of models) {
      await client.query(
        `INSERT INTO forecast_evaluations (
           model_name, wape, rmse, train_days, test_days, sample_count, is_synthetic_data, features_used
         )
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7)`,
        [
          m.modelName,
          m.wape,
          m.rmse,
          trainDays,
          testDays,
          actualAll.length,
          m.featuresUsed,
        ]
      );
    }
  });

  return {
    isSyntheticData: true,
    dataLabel: 'Synthetic 60-day sales dataset (weekly seasonality + festival/monsoon effects)',
    trainDays,
    testDays,
    sampleCount: actualAll.length,
    models,
  };
}

/**
 * Aggregate active stock and 7-day predicted demand by area (city) and medicine,
 * flagging medicines likely to run short in the next 7 days.
 */
export async function predictAreaShortages() {
  const { rows } = await query(`
    WITH area_stock AS (
      SELECT p.city AS area,
             ps.medicine_id,
             m.name AS medicine_name,
             m.strength,
             COALESCE(SUM(CASE WHEN ps.status = 'active' AND ps.expiry_date > CURRENT_DATE THEN ps.quantity ELSE 0 END), 0)::int AS total_area_stock
      FROM pharmacies p
      JOIN pharmacy_stock ps ON ps.pharmacy_id = p.id
      JOIN medicines m ON m.id = ps.medicine_id
      WHERE p.status = 'verified'
      GROUP BY p.city, ps.medicine_id, m.name, m.strength
    ),
    area_demand AS (
      SELECT p.city AS area,
             ssh.medicine_id,
             ROUND(AVG(ssh.units_sold) * 7, 1)::numeric AS synthetic_7d_demand
      FROM synthetic_sales_history ssh
      JOIN pharmacies p ON p.id = ssh.pharmacy_id
      WHERE ssh.sale_date >= CURRENT_DATE - INTERVAL '14 days'
      GROUP BY p.city, ssh.medicine_id
    ),
    real_demand AS (
      SELECT p.city AS area,
             si.medicine_id,
             COALESCE(SUM(si.quantity), 0)::int AS real_30d_units
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      JOIN pharmacies p ON p.id = s.pharmacy_id
      WHERE s.created_at >= NOW() - INTERVAL '30 days'
      GROUP BY p.city, si.medicine_id
    )
    SELECT s.area,
           s.medicine_id,
           s.medicine_name,
           s.strength,
           s.total_area_stock,
           GREATEST(
             COALESCE(ad.synthetic_7d_demand, 28),
             ROUND(COALESCE(rd.real_30d_units, 0) * 7.0 / 30.0, 1)
           )::numeric(10, 1) AS predicted_7d_demand
    FROM area_stock s
    LEFT JOIN area_demand ad ON ad.area = s.area AND ad.medicine_id = s.medicine_id
    LEFT JOIN real_demand rd ON rd.area = s.area AND rd.medicine_id = s.medicine_id
    ORDER BY s.total_area_stock ASC
  `);

  const shortages = rows
    .map((r) => {
      const stock = Number(r.total_area_stock);
      const demand7d = Number(r.predicted_7d_demand);
      const shortageUnits = Math.round((demand7d - stock) * 10) / 10;
      return {
        area: r.area,
        medicineId: r.medicine_id,
        medicineName: r.medicine_name,
        strength: r.strength,
        totalAreaStock: stock,
        predicted7dDemand: demand7d,
        shortageUnits: Math.max(0, shortageUnits),
        likelyShort: stock < demand7d,
        severity: stock <= demand7d * 0.5 ? 'critical' : 'warning',
      };
    })
    .filter((item) => item.likelyShort);

  return { shortages };
}
