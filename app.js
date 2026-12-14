/* ==========================================================================
   Agarwal Automobiles · Fuel Ordering Dashboard
   Gurgaon Consulting Group — Exact Excel Model Reproduction
   ========================================================================== */

(() => {
  'use strict';

  const FUELS = ['diesel', 'petrol', 'hsp'];
  const FUEL_LABELS = { diesel: 'Diesel', petrol: 'Petrol', hsp: 'HSP' };
  const STORAGE_KEY_HISTORY = 'agarwal_fuel_history_overrides_v1';
  const STORAGE_KEY_STATE = 'agarwal_fuel_ui_state_v1';

  const DEFAULT_OPENING = { diesel: 16574, petrol: 9395, hsp: 6161 };

  const DEFAULT_SETTINGS = {
    tank: { diesel: 20000, petrol: 15000, hsp: 10000 },
    price: { diesel: 60, petrol: 70, hsp: 73 },
    margin: { diesel: 1.50, petrol: 2.33, hsp: 2.50 },
    truckload: 12000,
    compartment: 3000,
    usableFactor: 0.996,
    orderingCost: 150,
    holdingRatePct: 10,
    failurePExpr: '1/30',
    z: { diesel: 2.9, petrol: 2.8, hsp: 2.42 },
    tankMarginSigma: 1.5,
    sigmaPeak: { diesel: 1725, petrol: 559, hsp: 153 },
    sigmaOther: { diesel: 1231, petrol: 519, hsp: 153 },
    alpha: { diesel: 0.2, petrol: 0.25, hsp: 0.25 },
    gammaDiesel: 0.1,
    peakWeight: 0.2,
    peakMonthsStr: '4,5,6,10,11',
    dieselSIStr: '0.9144,0.9110,1.0008,1.1498,1.1778,1.1842,0.8381,0.6620,0.7469,1.2433,1.1876,0.9840',
    petrolSIStr: '0.9852,0.9294,1.0078,1.0684,1.1597,1.0792,0.9679,0.9150,0.8930,0.9996,1.0181,0.9764'
  };

  // Global state
  let baseHistory = [];
  let monthlyData = [];
  let historyOverrides = {}; // keyed by YYYY-MM-DD
  let settings = deepClone(DEFAULT_SETTINGS);
  let todayDate = '2016-06-01';
  let openingStock = { ...DEFAULT_OPENING };
  let activeSalesFuel = 'diesel';
  let activeStockFuel = 'diesel';
  let salesChart = null;
  let stockChart = null;

  /* ------------------------------------------------------------------------
     Utility Helpers
     ------------------------------------------------------------------------ */

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function parseDateUTC(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }

  function formatDateUTC(dt) {
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function addDays(dateStr, days) {
    const dt = parseDateUTC(dateStr);
    dt.setUTCDate(dt.getUTCDate() + days);
    return formatDateUTC(dt);
  }

  function isoWeekday(dateStr) {
    const dow = parseDateUTC(dateStr).getUTCDay();
    return dow === 0 ? 7 : dow; // 1 = Mon ... 7 = Sun
  }

  function weekdayShort(dateStr) {
    const names = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    return names[isoWeekday(dateStr)];
  }

  function getYearMonth(dateStr) {
    return dateStr.slice(0, 7);
  }

  function getMonthNumber(dateStr) {
    return Number(dateStr.slice(5, 7)); // 1..12
  }

  function getYearNumber(dateStr) {
    return Number(dateStr.slice(0, 4));
  }

  function daysInMonth(year, month1to12) {
    return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
  }

  function prevThreeCalendarMonths(year, month1to12) {
    const result = [];
    for (let k = 3; k >= 1; k--) {
      const dt = new Date(Date.UTC(year, month1to12 - 1 - k, 1));
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      result.push(`${y}-${m}`);
    }
    return result;
  }

  function monthLabel(ym) {
    const [y, m] = ym.split('-').map(Number);
    const names = [
      '', 'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    return `${names[m]} ${y}`;
  }

  function fmtIN(val, decimals = 0) {
    if (!Number.isFinite(val)) return '—';
    return new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).format(val);
  }

  function fmtLitres(val, decimals = 0) {
    return `${fmtIN(val, decimals)} L`;
  }

  function fmtINR(val, decimals = 0) {
    return `₹${fmtIN(val, decimals)}`;
  }

  function parseFractionOrNumber(expr, fallback) {
    const s = String(expr || '').trim();
    if (s.includes('/')) {
      const [a, b] = s.split('/').map(Number);
      if (Number.isFinite(a) && Number.isFinite(b) && b !== 0) return a / b;
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
  }

  function parseNumberList(str, expectedLen) {
    const arr = String(str || '')
      .split(',')
      .map(s => Number(s.trim()))
      .filter(n => Number.isFinite(n));
    if (expectedLen && arr.length !== expectedLen) return null;
    return arr;
  }

  function getParsedSettings(cfg) {
    const peakMonths = parseNumberList(cfg.peakMonthsStr) || [4, 5, 6, 10, 11];
    const dieselSI = parseNumberList(cfg.dieselSIStr, 12) ||
      parseNumberList(DEFAULT_SETTINGS.dieselSIStr, 12);
    const petrolSI = parseNumberList(cfg.petrolSIStr, 12) ||
      parseNumberList(DEFAULT_SETTINGS.petrolSIStr, 12);
    const p = parseFractionOrNumber(cfg.failurePExpr, 1 / 30);
    const holdingRate = Number(cfg.holdingRatePct) / 100;

    return {
      tank: { ...cfg.tank },
      price: { ...cfg.price },
      margin: { ...cfg.margin },
      purchaseCost: {
        diesel: cfg.price.diesel - cfg.margin.diesel,
        petrol: cfg.price.petrol - cfg.margin.petrol,
        hsp: cfg.price.hsp - cfg.margin.hsp
      },
      truckload: Number(cfg.truckload),
      compartment: Number(cfg.compartment),
      usableFactor: Number(cfg.usableFactor),
      orderingCost: Number(cfg.orderingCost),
      holdingRate,
      p,
      z: { ...cfg.z },
      tankMarginSigma: Number(cfg.tankMarginSigma),
      sigmaPeak: { ...cfg.sigmaPeak },
      sigmaOther: { ...cfg.sigmaOther },
      alpha: { ...cfg.alpha },
      gammaDiesel: Number(cfg.gammaDiesel),
      peakWeight: Number(cfg.peakWeight),
      peakMonths,
      dieselSI, // 0-indexed for Jan..Dec
      petrolSI
    };
  }

  /* ------------------------------------------------------------------------
     CSV Parsing & Export
     ------------------------------------------------------------------------ */

  function parseCSVText(text) {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().split('\n');
    if (lines.length < 2) return [];
    const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const cols = line.split(',').map(c => c.trim());
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] !== undefined ? cols[idx] : '';
      });
      rows.push(obj);
    }
    return rows;
  }

  function parseOrderFailed(val) {
    const s = String(val || '').trim().toLowerCase();
    return s === '1' || s === 'true' || s === 'yes' || s === 'y' ? 1 : 0;
  }

  function parseHistoryCSV(text) {
    return parseCSVText(text)
      .map(r => ({
        date: r.date,
        diesel: Number(r.diesel),
        petrol: Number(r.petrol),
        hsp: Number(r.hsp),
        order_failed: parseOrderFailed(r.order_failed)
      }))
      .filter(r => r.date && Number.isFinite(r.diesel))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function parseMonthlyCSV(text) {
    return parseCSVText(text)
      .map(r => ({
        month: r.month,
        diesel: Number(r.diesel),
        petrol: Number(r.petrol),
        hsp: Number(r.hsp)
      }))
      .filter(r => r.month && Number.isFinite(r.diesel))
      .sort((a, b) => a.month.localeCompare(b.month));
  }

  function getMergedHistory() {
    const map = new Map();
    for (const row of baseHistory) {
      map.set(row.date, { ...row });
    }
    for (const [dt, row] of Object.entries(historyOverrides)) {
      map.set(dt, { ...row });
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }

  function downloadHistoryCSV() {
    const rows = getMergedHistory();
    const lines = ['date,diesel,petrol,hsp,order_failed'];
    for (const r of rows) {
      lines.push(`${r.date},${r.diesel},${r.petrol},${r.hsp},${r.order_failed}`);
    }
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'history.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /* ------------------------------------------------------------------------
     Acklam's Inverse Standard Normal CDF Approximation
     ------------------------------------------------------------------------ */

  function normSInv(p) {
    if (p <= 0) return -Infinity;
    if (p >= 1) return Infinity;

    const a = [
      -3.969683028665376e+01,
       2.209460984245205e+02,
      -2.759285104469687e+02,
       1.383577518672690e+02,
      -3.066479806614716e+01,
       2.506628277459239e+00
    ];
    const b = [
      -5.447609879822406e+01,
       1.615858368580409e+02,
      -1.556989798598866e+02,
       6.680131188771972e+01,
      -1.328068155288572e+01
    ];
    const c = [
      -7.784894002430293e-03,
      -3.223964580411365e-01,
      -2.400758277161838e+00,
      -2.549732539343734e+00,
       4.374664141464968e+00,
       2.938163982698783e+00
    ];
    const d = [
       7.784695709041462e-03,
       3.224671290700398e-01,
       2.445134137142996e+00,
       3.754408661907416e+00
    ];

    const pLow = 0.02425;
    const pHigh = 1 - pLow;
    let q, r;

    if (p < pLow) {
      q = Math.sqrt(-2 * Math.log(p));
      return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    if (p <= pHigh) {
      q = p - 0.5;
      r = q * q;
      return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    }
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }

  /* ------------------------------------------------------------------------
     CORE MODEL (Literal Implementation of Specification)
     ------------------------------------------------------------------------ */

  // Model 1: Petrol & HSP simple exponential smoothing
  function fitSimpleES(sales, alpha) {
    const n = sales.length;
    if (n === 0) return { todayForecast: 0 };
    if (n === 1) return { todayForecast: sales[0] };

    const f = new Array(n);
    f[1] = sales[0];
    for (let t = 2; t < n; t++) {
      f[t] = alpha * sales[t - 1] + (1 - alpha) * f[t - 1];
    }
    const last = n - 1;
    const todayForecast = alpha * sales[last] + (1 - alpha) * f[last];
    return { todayForecast };
  }

  // Build monthly diesel lookup (monthly.csv + daily history fallback)
  function buildMonthlyDieselLookup(historyRows, monthlyRows) {
    const map = new Map();
    for (const r of monthlyRows) {
      map.set(r.month, r.diesel);
    }
    // Daily sums by YYYY-MM for fallback when missing in monthly.csv
    const dailySums = new Map();
    for (const r of historyRows) {
      const ym = getYearMonth(r.date);
      dailySums.set(ym, (dailySums.get(ym) || 0) + r.diesel);
    }
    return {
      get(ym) {
        if (map.has(ym)) return map.get(ym);
        if (dailySums.has(ym)) return dailySums.get(ym);
        return null;
      }
    };
  }

  // Model 2: Diesel Holt-Winters weekday + peak-month seasonal blend
  function fitDieselModel(historyRows, monthlyRows, cfg) {
    const n = historyRows.length;
    const sales = historyRows.map(r => r.diesel);
    const weekdays = historyRows.map(r => isoWeekday(r.date));

    // 2a. Start-up over sales[0..13]
    const initLen = Math.min(14, n);
    let initSum = 0;
    const wdSum = new Array(8).fill(0);
    const wdCnt = new Array(8).fill(0);
    for (let i = 0; i < initLen; i++) {
      initSum += sales[i];
      wdSum[weekdays[i]] += sales[i];
      wdCnt[weekdays[i]] += 1;
    }
    let level = initSum / initLen;
    const factor = new Array(8).fill(1);
    for (let w = 1; w <= 7; w++) {
      if (wdCnt[w] > 0 && level > 0) {
        factor[w] = (wdSum[w] / wdCnt[w]) / level;
      }
    }

    // 2b. Iterate t = 1 .. last
    const alpha = cfg.alpha.diesel;
    const gamma = cfg.gammaDiesel;
    for (let t = 1; t < n; t++) {
      const w = weekdays[t];
      // base[t] = level * factor[w] (before updating)
      const newLevel = (alpha * sales[t]) / factor[w] + (1 - alpha) * level;
      factor[w] = (gamma * sales[t]) / newLevel + (1 - gamma) * factor[w];
      level = newLevel;
    }

    // Precompute weekday means over full history [0..last] for today & future days
    let allSum = 0;
    const allWdSum = new Array(8).fill(0);
    const allWdCnt = new Array(8).fill(0);
    for (let i = 0; i < n; i++) {
      allSum += sales[i];
      allWdSum[weekdays[i]] += sales[i];
      allWdCnt[weekdays[i]] += 1;
    }
    const allMean = n > 0 ? allSum / n : 0;

    const monthlyLookup = buildMonthlyDieselLookup(historyRows, monthlyRows);

    function forecastForDate(dateStr, stepIndexFromLastPlusOne) {
      const t = n + stepIndexFromLastPlusOne; // today => t = n (= last + 1)
      const w = isoWeekday(dateStr);
      const base = level * factor[w];

      // 2c. Weekday ratio R[t]
      let R = 1;
      if (t >= 29 && allMean > 0 && allWdCnt[w] > 0) {
        R = (allWdSum[w] / allWdCnt[w]) / allMean;
      }

      // 2d. Peak month blend
      const m = getMonthNumber(dateStr);
      const y = getYearNumber(dateStr);
      if (cfg.peakMonths.includes(m)) {
        const prevMonths = prevThreeCalendarMonths(y, m);
        let deseasonSum = 0;
        let deseasonCount = 0;
        for (const pm of prevMonths) {
          const val = monthlyLookup.get(pm);
          const pmNum = Number(pm.slice(5, 7));
          const si = cfg.dieselSI[pmNum - 1];
          if (val !== null && si > 0) {
            deseasonSum += val / si;
            deseasonCount += 1;
          }
        }
        if (deseasonCount > 0) {
          const meanDeseason = deseasonSum / deseasonCount;
          const siThis = cfg.dieselSI[m - 1];
          const dim = daysInMonth(y, m);
          const E = (meanDeseason * siThis / dim) * R;
          return (1 - cfg.peakWeight) * base + cfg.peakWeight * E;
        }
      }
      return base;
    }

    return { level, factor, forecastForDate };
  }

  // Model 3 & 4: Lead time, ROP, safety stock
  function computeROP(forecasts, dateStr, cfg) {
    const Lbar = 1 + cfg.p;
    const sigmaL = Math.sqrt(cfg.p * (1 - cfg.p));
    const m = getMonthNumber(dateStr);
    const isPeak = cfg.peakMonths.includes(m);

    const rop = {};
    const safetyStock = {};
    const sigma = {};

    for (const fuel of FUELS) {
      const s = isPeak ? cfg.sigmaPeak[fuel] : cfg.sigmaOther[fuel];
      const f = forecasts[fuel];
      const ss = cfg.z[fuel] * Math.sqrt(Lbar * s * s + f * f * sigmaL * sigmaL);
      sigma[fuel] = s;
      safetyStock[fuel] = ss;
      rop[fuel] = f * Lbar + ss;
    }

    return { Lbar, sigmaL, isPeak, sigma, safetyStock, rop };
  }

  // Model 5: Daily ordering decision
  function evaluateDayDecision(opening, forecasts, ropInfo, cfg) {
    const tonight = {};
    const belowROP = [];

    for (const fuel of FUELS) {
      tonight[fuel] = opening[fuel] - forecasts[fuel];
      if (tonight[fuel] < ropInfo.rop[fuel]) {
        belowROP.push({
          fuel,
          shortfall: ropInfo.rop[fuel] - tonight[fuel]
        });
      }
    }

    const triggered = belowROP.length > 0;
    const given = { diesel: 0, petrol: 0, hsp: 0 };
    const totalCompartments = Math.floor(cfg.truckload / cfg.compartment);

    if (triggered) {
      for (let c = 0; c < totalCompartments; c++) {
        let bestFuel = null;
        let bestScore = Infinity;

        for (const fuel of FUELS) {
          const minSales = Math.max(
            forecasts[fuel] - cfg.tankMarginSigma * ropInfo.sigma[fuel],
            0
          );
          const projectedHighStock = opening[fuel] - minSales + given[fuel];
          const freeSpace = cfg.tank[fuel] - projectedHighStock;

          if (freeSpace >= cfg.compartment) {
            const score = (tonight[fuel] + given[fuel]) / Math.max(forecasts[fuel], 1);
            if (score < bestScore) {
              bestScore = score;
              bestFuel = fuel;
            }
          }
        }

        if (bestFuel) {
          given[bestFuel] += cfg.compartment;
        } else {
          break;
        }
      }
    }

    const totalGiven = given.diesel + given.petrol + given.hsp;
    const order = triggered && totalGiven === cfg.truckload;
    const blockedBySpace = triggered && !order;

    const comps = {
      diesel: Math.round(given.diesel / cfg.compartment),
      petrol: Math.round(given.petrol / cfg.compartment),
      hsp: Math.round(given.hsp / cfg.compartment)
    };

    const splitShort = order
      ? `${comps.diesel} D + ${comps.petrol} P + ${comps.hsp} H`
      : '—';
    const splitLong = order
      ? `${comps.diesel} Diesel + ${comps.petrol} Petrol + ${comps.hsp} HSP`
      : '';

    const deliveryTomorrow = {
      diesel: order ? given.diesel * cfg.usableFactor : 0,
      petrol: order ? given.petrol * cfg.usableFactor : 0,
      hsp: order ? given.hsp * cfg.usableFactor : 0
    };

    return {
      tonight,
      belowROP,
      triggered,
      order,
      blockedBySpace,
      given,
      comps,
      splitShort,
      splitLong,
      deliveryTomorrow
    };
  }

  // Full forward run: Today + 14-day outlook (Model 1–6)
  function runForwardModel(historyRows, monthlyRows, startDate, startOpening, rawCfg) {
    const cfg = getParsedSettings(rawCfg);

    // Use history strictly before startDate for forecasting startDate
    const histForModel = historyRows.filter(r => r.date < startDate);

    const petrolFit = fitSimpleES(histForModel.map(r => r.petrol), cfg.alpha.petrol);
    const hspFit = fitSimpleES(histForModel.map(r => r.hsp), cfg.alpha.hsp);
    const dieselFit = fitDieselModel(histForModel, monthlyRows, cfg);

    // Day 0 = today, Days 1..14 = 14-day outlook from tomorrow
    const days = [];
    let currentOpening = { ...startOpening };

    for (let step = 0; step <= 14; step++) {
      const dt = addDays(startDate, step);
      const forecasts = {
        diesel: dieselFit.forecastForDate(dt, step),
        petrol: petrolFit.todayForecast,
        hsp: hspFit.todayForecast
      };
      const ropInfo = computeROP(forecasts, dt, cfg);
      const decision = evaluateDayDecision(currentOpening, forecasts, ropInfo, cfg);

      const stockoutFuels = [];
      for (const fuel of FUELS) {
        if (currentOpening[fuel] - forecasts[fuel] < 0) {
          stockoutFuels.push(FUEL_LABELS[fuel]);
        }
      }

      days.push({
        step,
        date: dt,
        opening: { ...currentOpening },
        forecasts,
        ropInfo,
        decision,
        possibleStockout: stockoutFuels.length > 0,
        stockoutFuels
      });

      // Roll forward to next day's opening (never sell below 0 stock)
      const nextOpening = {};
      for (const fuel of FUELS) {
        const closing = Math.max(0, currentOpening[fuel] - forecasts[fuel]);
        nextOpening[fuel] = Math.min(
          cfg.tank[fuel],
          closing + decision.deliveryTomorrow[fuel]
        );
      }
      currentOpening = nextOpening;
    }

    return { cfg, days };
  }

  // Model 7: EOQ, Joint EOQ & Course Service Level
  function computeEOQAndService(monthlyRows, rawCfg) {
    const cfg = getParsedSettings(rawCfg);
    const last12 = monthlyRows.slice(-12);

    const D = { diesel: 0, petrol: 0, hsp: 0 };
    for (const r of last12) {
      D.diesel += r.diesel;
      D.petrol += r.petrol;
      D.hsp += r.hsp;
    }

    const perFuel = {};
    let sumD = 0;
    let sumDH = 0;

    for (const fuel of FUELS) {
      const pc = cfg.purchaseCost[fuel];
      const H = cfg.holdingRate * pc;
      const eoq = Math.sqrt((2 * D[fuel] * cfg.orderingCost) / H);
      const ordersPerYr = D[fuel] / eoq;
      const daysBetween = eoq / (D[fuel] / 366);

      const MB = cfg.margin[fuel];
      const MC = H / 365;
      const courseSL = MB / (MB + MC);
      const courseZ = normSInv(courseSL);

      perFuel[fuel] = {
        D: D[fuel],
        purchaseCost: pc,
        H,
        eoq,
        ordersPerYr,
        daysBetween,
        MB,
        MC,
        courseSL,
        courseZ,
        usedZ: cfg.z[fuel]
      };

      sumD += D[fuel];
      sumDH += D[fuel] * H;
    }

    const TstarDays = Math.sqrt((2 * cfg.orderingCost) / sumDH) * 365;
    const jointQ = (TstarDays / 365) * sumD;
    const costAtJoint = Math.sqrt(2 * cfg.orderingCost * sumDH);
    const costAtTruck = (sumD / cfg.truckload) * cfg.orderingCost +
      (cfg.truckload / 2) * (sumDH / sumD);
    const penalty = costAtTruck / costAtJoint - 1;

    return {
      perFuel,
      joint: {
        sumD,
        sumDH,
        TstarDays,
        jointQ,
        costAtJoint,
        costAtTruck,
        penalty
      }
    };
  }

  // Model 8: Next month plan for BPCL
  function computeNextMonthPlan(monthlyRows, rawCfg) {
    const cfg = getParsedSettings(rawCfg);
    const lastRow = monthlyRows[monthlyRows.length - 1];
    if (!lastRow) return null;

    const [y, m] = lastRow.month.split('-').map(Number);
    const nextDt = new Date(Date.UTC(y, m, 1)); // m is 1-based, so this is next month
    const nextYM = `${nextDt.getUTCFullYear()}-${String(nextDt.getUTCMonth() + 1).padStart(2, '0')}`;
    const nextM = nextDt.getUTCMonth() + 1;

    const dRatio = cfg.dieselSI[nextM - 1] / cfg.dieselSI[m - 1];
    const pRatio = cfg.petrolSI[nextM - 1] / cfg.petrolSI[m - 1];
    const hRatio = 1;

    const dieselPlan = lastRow.diesel * dRatio;
    const petrolPlan = lastRow.petrol * pRatio;
    const hspPlan = lastRow.hsp;

    return {
      lastMonth: lastRow.month,
      nextMonth: nextYM,
      rows: [
        {
          fuel: 'Diesel',
          lastActual: lastRow.diesel,
          ratio: dRatio,
          planned: dieselPlan,
          compartments: dieselPlan / cfg.compartment
        },
        {
          fuel: 'Petrol',
          lastActual: lastRow.petrol,
          ratio: pRatio,
          planned: petrolPlan,
          compartments: petrolPlan / cfg.compartment
        },
        {
          fuel: 'HSP',
          lastActual: lastRow.hsp,
          ratio: hRatio,
          planned: hspPlan,
          compartments: hspPlan / cfg.compartment
        }
      ]
    };
  }

  /* ------------------------------------------------------------------------
     SELF-TEST (Runs Automatically on Load)
     ------------------------------------------------------------------------ */

  function runSelfTests() {
    const results = [];
    const check = (name, actual, expected, tol) => {
      const pass = Math.abs(actual - expected) <= tol;
      results.push({ name, pass, actual, expected, tol });
      console.log(
        `[SELF-TEST] ${pass ? 'PASS' : 'FAIL'} | ${name}: got ${actual.toFixed(4)}, expected ${expected} (±${tol})`
      );
    };
    const checkExact = (name, actual, expected) => {
      const pass = actual === expected;
      results.push({ name, pass, actual, expected });
      console.log(
        `[SELF-TEST] ${pass ? 'PASS' : 'FAIL'} | ${name}: got "${actual}", expected "${expected}"`
      );
    };

    // Test A: history up to 2016-05-30, today = 2016-05-31
    const histA = baseHistory.filter(r => r.date <= '2016-05-30');
    const resA = runForwardModel(
      histA,
      monthlyData,
      '2016-05-31',
      { diesel: 15175, petrol: 7127, hsp: 6522 },
      DEFAULT_SETTINGS
    );
    const dayA = resA.days[0];

    check('Test A Diesel forecast', dayA.forecasts.diesel, 5146.14, 0.5);
    check('Test A Petrol forecast', dayA.forecasts.petrol, 3193.37, 0.5);
    check('Test A HSP forecast', dayA.forecasts.hsp, 361.50, 0.5);

    check('Test A Diesel tonight', dayA.decision.tonight.diesel, 10028.86, 0.5);
    check('Test A Petrol tonight', dayA.decision.tonight.petrol, 3933.63, 0.5);
    check('Test A HSP tonight', dayA.decision.tonight.hsp, 6160.50, 0.5);

    check('Test A Diesel ROP', dayA.ropInfo.rop.diesel, 11065.34, 0.5);
    check('Test A Petrol ROP', dayA.ropInfo.rop.petrol, 5559.83, 0.5);
    check('Test A HSP ROP', dayA.ropInfo.rop.hsp, 781.37, 0.5);

    checkExact('Test A decision', dayA.decision.order ? 'ORDER' : 'NO ORDER', 'ORDER');
    checkExact('Test A split', dayA.decision.splitShort, '2 D + 2 P + 0 H');

    // Test B: EOQ with full monthly.csv
    const resB = computeEOQAndService(monthlyData, DEFAULT_SETTINGS);
    check('Test B Annual D Diesel', resB.perFuel.diesel.D, 1966291, 5);
    check('Test B Annual D Petrol', resB.perFuel.petrol.D, 1346037, 5);
    check('Test B Annual D HSP', resB.perFuel.hsp.D, 133225, 5);

    check('Test B EOQ Diesel', resB.perFuel.diesel.eoq, 10042, 2);
    check('Test B EOQ Petrol', resB.perFuel.petrol.eoq, 7725, 2);
    check('Test B EOQ HSP', resB.perFuel.hsp.eoq, 2381, 2);

    check('Test B Joint EOQ', resB.joint.jointQ, 12856, 2);
    check('Test B Penalty (%)', resB.joint.penalty * 100, 0.24, 0.02);

    check('Test B Course SL Diesel (%)', resB.perFuel.diesel.courseSL * 100, 98.94, 0.02);
    check('Test B Course SL Petrol (%)', resB.perFuel.petrol.courseSL * 100, 99.21, 0.02);
    check('Test B Course SL HSP (%)', resB.perFuel.hsp.courseSL * 100, 99.23, 0.02);

    const allPassed = results.every(r => r.pass);
    const badge = document.getElementById('verified-badge');
    if (allPassed) {
      badge.classList.remove('hidden');
      console.log('[SELF-TEST] ALL CHECKS PASSED — Model verified.');
    } else {
      badge.classList.add('hidden');
      console.warn('[SELF-TEST] One or more checks FAILED.');
    }
  }

  /* ------------------------------------------------------------------------
     Rendering Functions
     ------------------------------------------------------------------------ */

  function renderHistoryTable(mergedHistory) {
    const tbody = document.getElementById('history-tbody');
    const last14 = mergedHistory.slice(-14).reverse();

    tbody.innerHTML = last14.map(r => `
      <tr data-date="${r.date}">
        <td>${r.date}</td>
        <td>${weekdayShort(r.date)}</td>
        <td><input type="number" step="any" min="0" class="hist-edit" data-field="diesel" value="${r.diesel}" /></td>
        <td><input type="number" step="any" min="0" class="hist-edit" data-field="petrol" value="${r.petrol}" /></td>
        <td><input type="number" step="any" min="0" class="hist-edit" data-field="hsp" value="${r.hsp}" /></td>
        <td>
          <select class="hist-edit" data-field="order_failed">
            <option value="0" ${r.order_failed === 0 ? 'selected' : ''}>No</option>
            <option value="1" ${r.order_failed === 1 ? 'selected' : ''}>Yes</option>
          </select>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('.hist-edit').forEach(el => {
      el.addEventListener('change', e => {
        const tr = e.target.closest('tr');
        const dt = tr.dataset.date;
        const current = getMergedHistory().find(x => x.date === dt);
        if (!current) return;
        const field = e.target.dataset.field;
        const val = field === 'order_failed' ? Number(e.target.value) : Number(e.target.value);
        if (!Number.isFinite(val)) return;
        historyOverrides[dt] = { ...current, [field]: val };
        saveToStorage();
        renderAll();
      });
    });
  }

  function renderDecisionBanner(todayResult, cfg) {
    const banner = document.getElementById('decision');
    const headline = document.getElementById('decision-headline');
    const reason = document.getElementById('decision-reason');
    const d = todayResult.decision;

    banner.classList.remove('order-yes', 'no-order');
    if (d.order) {
      banner.classList.add('order-yes');
      headline.textContent = `ORDER ${fmtLitres(cfg.truckload)} TODAY: ${d.splitLong}`;
      const parts = d.belowROP.map(
        b => `${FUEL_LABELS[b.fuel]} is ${fmtLitres(b.shortfall, 0)} below its reorder point`
      );
      reason.textContent = parts.join('; ') + '.';
    } else {
      banner.classList.add('no-order');
      headline.textContent = 'NO ORDER TODAY';
      if (d.blockedBySpace) {
        const parts = d.belowROP.map(
          b => `${FUEL_LABELS[b.fuel]} is ${fmtLitres(b.shortfall, 0)} below its reorder point`
        );
        reason.textContent = `${parts.join('; ')}, but there isn't enough tank space for a full ${fmtLitres(cfg.truckload)} truck.`;
      } else {
        reason.textContent = 'All fuels are projected to stay above their reorder points tonight.';
      }
    }
  }

  function renderFuelCards(todayResult) {
    const container = document.getElementById('fuel-cards');
    const { forecasts, ropInfo, decision } = todayResult;

    container.innerHTML = FUELS.map(fuel => {
      const f = forecasts[fuel];
      const tonight = decision.tonight[fuel];
      const rop = ropInfo.rop[fuel];
      const ss = ropInfo.safetyStock[fuel];
      const cover = f > 0 ? tonight / f : 0;
      const isBelow = tonight < rop;

      return `
        <div class="fuel-card">
          <div class="fuel-card-header">
            <span class="fuel-card-title">${FUEL_LABELS[fuel]}</span>
            <span class="pill ${isBelow ? 'pill-alert' : 'pill-ok'}">
              ${isBelow ? 'Below reorder point' : 'OK'}
            </span>
          </div>
          <div class="metric-list">
            <span class="metric-label">Forecast today</span>
            <span class="metric-value">${fmtLitres(f, 0)}</span>

            <span class="metric-label">Stock tonight</span>
            <span class="metric-value ${isBelow ? 'danger' : ''}">${fmtLitres(tonight, 0)}</span>

            <span class="metric-label">Reorder point</span>
            <span class="metric-value">${fmtLitres(rop, 0)}</span>

            <span class="metric-label">Safety stock</span>
            <span class="metric-value">${fmtLitres(ss, 0)}</span>

            <span class="metric-label">Days of cover</span>
            <span class="metric-value ${cover < 1 ? 'danger' : ''}">${cover.toFixed(1)} days</span>
          </div>
        </div>
      `;
    }).join('');
  }

  // Chart.js plugin to shade peak-month columns
  const peakShadePlugin = {
    id: 'peakShadePlugin',
    beforeDatasetsDraw(chart, _args, options) {
      const peakFlags = options.peakFlags || [];
      if (!peakFlags.length) return;
      const { ctx, chartArea, scales } = chart;
      const xScale = scales.x;
      if (!xScale || !chartArea) return;

      ctx.save();
      ctx.fillStyle = 'rgba(232, 196, 104, 0.18)';

      const step = peakFlags.length > 1
        ? (xScale.getPixelForValue(1) - xScale.getPixelForValue(0))
        : (chartArea.right - chartArea.left);

      for (let i = 0; i < peakFlags.length; i++) {
        if (!peakFlags[i]) continue;
        const center = xScale.getPixelForValue(i);
        const left = Math.max(chartArea.left, center - step / 2);
        const right = Math.min(chartArea.right, center + step / 2);
        ctx.fillRect(left, chartArea.top, right - left, chartArea.bottom - chartArea.top);
      }
      ctx.restore();
    }
  };

  function renderSalesChart(mergedHistory, modelResult) {
    const fuel = activeSalesFuel;
    const { cfg, days } = modelResult;

    const histBeforeToday = mergedHistory.filter(r => r.date < todayDate);
    const last30 = histBeforeToday.slice(-30);
    const next14 = days.slice(0, 14); // Today + 13 days = 14 forecast days

    const labels = [
      ...last30.map(r => r.date.slice(5)),
      ...next14.map(d => d.date.slice(5))
    ];
    const allDates = [
      ...last30.map(r => r.date),
      ...next14.map(d => d.date)
    ];
    const peakFlags = allDates.map(dt => cfg.peakMonths.includes(getMonthNumber(dt)));

    const actualSeries = [
      ...last30.map(r => r[fuel]),
      ...new Array(next14.length).fill(null)
    ];

    // Connect forecast line smoothly from last actual point
    const forecastSeries = new Array(allDates.length).fill(null);
    if (last30.length > 0) {
      forecastSeries[last30.length - 1] = last30[last30.length - 1][fuel];
    }
    next14.forEach((d, idx) => {
      forecastSeries[last30.length + idx] = d.forecasts[fuel];
    });

    const ctx = document.getElementById('sales-chart').getContext('2d');
    if (salesChart) salesChart.destroy();

    salesChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: `${FUEL_LABELS[fuel]} Actual (L)`,
            data: actualSeries,
            borderColor: '#0A4A2E',
            backgroundColor: 'rgba(10, 74, 46, 0.08)',
            borderWidth: 2,
            pointRadius: 2.5,
            tension: 0.15
          },
          {
            label: `${FUEL_LABELS[fuel]} Forecast (L)`,
            data: forecastSeries,
            borderColor: '#0C6B41',
            borderDash: [6, 5],
            borderWidth: 2.5,
            pointRadius: 3,
            pointBackgroundColor: '#E8C468',
            tension: 0.15
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          peakShadePlugin: { peakFlags },
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              title: items => {
                const idx = items[0].dataIndex;
                const dt = allDates[idx];
                const tag = peakFlags[idx] ? ' (Peak)' : '';
                return `${dt} · ${weekdayShort(dt)}${tag}`;
              },
              label: item => `${item.dataset.label}: ${fmtLitres(item.parsed.y, 0)}`
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { callback: v => fmtIN(v, 0) }
          }
        }
      },
      plugins: [peakShadePlugin]
    });
  }

  function renderStockChartAndCalendar(modelResult) {
    const fuel = activeStockFuel;
    const { cfg, days } = modelResult;

    // Show today + next 14 days (15 points total)
    const labels = days.map(d => d.date.slice(5));
    const stockSeries = days.map(d => d.opening[fuel]);
    const ropSeries = days.map(d => d.ropInfo.rop[fuel]);
    const tankSeries = days.map(() => cfg.tank[fuel]);
    const orderMarkerSeries = days.map(d => (d.decision.order ? d.opening[fuel] : null));

    const ctx = document.getElementById('stock-chart').getContext('2d');
    if (stockChart) stockChart.destroy();

    stockChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: `${FUEL_LABELS[fuel]} Opening Stock (L)`,
            data: stockSeries,
            borderColor: '#0C6B41',
            backgroundColor: 'rgba(12, 107, 65, 0.08)',
            borderWidth: 2.5,
            pointRadius: 3,
            tension: 0.15
          },
          {
            label: 'Reorder Point (L)',
            data: ropSeries,
            borderColor: '#B23A2E',
            borderDash: [6, 4],
            borderWidth: 2,
            pointRadius: 0
          },
          {
            label: 'Tank Capacity (L)',
            data: tankSeries,
            borderColor: '#5A6660',
            borderDash: [3, 3],
            borderWidth: 1.5,
            pointRadius: 0
          },
          {
            label: 'Order Placed',
            data: orderMarkerSeries,
            showLine: false,
            pointRadius: 7,
            pointHoverRadius: 9,
            pointBackgroundColor: '#E8C468',
            pointBorderColor: '#0A4A2E',
            pointBorderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top' },
          tooltip: {
            callbacks: {
              title: items => {
                const d = days[items[0].dataIndex];
                return `${d.date} · ${weekdayShort(d.date)}${d.step === 0 ? ' (Today)' : ''}`;
              },
              label: item => {
                if (item.dataset.label === 'Order Placed') {
                  const d = days[item.dataIndex];
                  return `Order: ${d.decision.splitShort}`;
                }
                return `${item.dataset.label}: ${fmtLitres(item.parsed.y, 0)}`;
              }
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            suggestedMax: cfg.tank[fuel] * 1.06,
            ticks: { callback: v => fmtIN(v, 0) }
          }
        }
      }
    });

    // Order calendar table
    const tbody = document.getElementById('order-calendar-tbody');
    tbody.innerHTML = days.map(d => {
      const rowClass = d.possibleStockout
        ? 'row-stockout'
        : d.decision.order
          ? 'row-order'
          : '';
      const notes = [];
      if (d.step === 0) notes.push('Today');
      if (d.decision.blockedBySpace) notes.push('Triggered, but insufficient tank space');
      if (d.possibleStockout) notes.push(`Possible stockout (${d.stockoutFuels.join(', ')})`);

      return `
        <tr class="${rowClass}">
          <td>${d.date}</td>
          <td>${weekdayShort(d.date)}</td>
          <td><strong>${d.decision.order ? 'ORDER 12,000 L' : 'No order'}</strong></td>
          <td>${d.decision.splitShort}</td>
          <td>${notes.join(' · ') || '—'}</td>
        </tr>
      `;
    }).join('');
  }

  function renderEOQAndService(eoqResult, cfg) {
    const eoqTbody = document.getElementById('eoq-tbody');
    eoqTbody.innerHTML = FUELS.map(fuel => {
      const r = eoqResult.perFuel[fuel];
      return `
        <tr>
          <td><strong>${FUEL_LABELS[fuel]}</strong></td>
          <td class="num">${fmtIN(r.D, 0)}</td>
          <td class="num">${fmtINR(r.purchaseCost, 2)}</td>
          <td class="num">${fmtINR(r.H, 2)}</td>
          <td class="num"><strong>${fmtIN(r.eoq, 0)}</strong></td>
          <td class="num">${fmtIN(r.ordersPerYr, 1)}</td>
          <td class="num">${r.daysBetween.toFixed(2)}</td>
        </tr>
      `;
    }).join('');

    const j = eoqResult.joint;
    document.getElementById('joint-eoq-summary').innerHTML = `
      <div class="summary-tile">
        <div class="summary-tile-label">Joint Cycle T*</div>
        <div class="summary-tile-val">${j.TstarDays.toFixed(2)} days</div>
      </div>
      <div class="summary-tile">
        <div class="summary-tile-label">Ideal Joint EOQ</div>
        <div class="summary-tile-val">${fmtLitres(j.jointQ, 0)}</div>
      </div>
      <div class="summary-tile">
        <div class="summary-tile-label">Annual Cost at Joint EOQ</div>
        <div class="summary-tile-val">${fmtINR(j.costAtJoint, 0)}</div>
      </div>
      <div class="summary-tile">
        <div class="summary-tile-label">Annual Cost at ${fmtLitres(cfg.truckload)}</div>
        <div class="summary-tile-val">${fmtINR(j.costAtTruck, 0)}</div>
      </div>
      <div class="summary-tile">
        <div class="summary-tile-label">Fixed-Truck Penalty</div>
        <div class="summary-tile-val">${(j.penalty * 100).toFixed(2)}%</div>
      </div>
    `;

    document.getElementById('eoq-takeaway').textContent =
      `BPCL's ${fmtLitres(cfg.truckload)} load is within ${(j.penalty * 100).toFixed(2)}% of the ideal order size.`;

    // Service level table
    const slTbody = document.getElementById('service-tbody');
    slTbody.innerHTML = FUELS.map(fuel => {
      const r = eoqResult.perFuel[fuel];
      return `
        <tr>
          <td><strong>${FUEL_LABELS[fuel]}</strong></td>
          <td class="num">${fmtINR(r.MB, 2)}</td>
          <td class="num">${fmtINR(r.MC, 4)}</td>
          <td class="num">${(r.courseSL * 100).toFixed(2)}%</td>
          <td class="num">${r.courseZ.toFixed(2)}</td>
          <td class="num"><strong>${r.usedZ.toFixed(2)}</strong></td>
        </tr>
      `;
    }).join('');
  }

  function renderNextMonthPlan(plan) {
    if (!plan) return;
    document.getElementById('next-month-heading').textContent =
      `Next Month's Plan for BPCL (${monthLabel(plan.nextMonth)})`;

    let totalLast = 0;
    let totalPlan = 0;
    let totalComps = 0;

    const rowsHtml = plan.rows.map(r => {
      totalLast += r.lastActual;
      totalPlan += r.planned;
      totalComps += r.compartments;
      return `
        <tr>
          <td><strong>${r.fuel}</strong></td>
          <td class="num">${fmtLitres(r.lastActual, 0)}</td>
          <td class="num">${r.ratio.toFixed(4)}×</td>
          <td class="num"><strong>${fmtLitres(r.planned, 0)}</strong></td>
          <td class="num">≈ ${r.compartments.toFixed(1)}</td>
        </tr>
      `;
    }).join('');

    document.getElementById('next-month-tbody').innerHTML = rowsHtml + `
      <tr class="total-row">
        <td>Total</td>
        <td class="num">${fmtLitres(totalLast, 0)}</td>
        <td class="num">—</td>
        <td class="num">${fmtLitres(totalPlan, 0)}</td>
        <td class="num">≈ ${totalComps.toFixed(1)} (${(totalComps / 4).toFixed(1)} trucks)</td>
      </tr>
    `;
  }

  function renderAlerts(modelResult) {
    const { cfg, days } = modelResult;
    const today = days[0];
    const alerts = [];

    // 1. Peak season starts within 30 days
    const todayMonth = getMonthNumber(today.date);
    if (!cfg.peakMonths.includes(todayMonth)) {
      for (let k = 1; k <= 30; k++) {
        const dStr = addDays(today.date, k);
        if (cfg.peakMonths.includes(getMonthNumber(dStr))) {
          alerts.push({
            level: 'alert-gold',
            text: `Peak season starts in ${k} day${k === 1 ? '' : 's'} (${dStr}). Expect higher daily demand and wider safety stock.`
          });
          break;
        }
      }
    } else {
      alerts.push({
        level: 'alert-gold',
        text: `Currently in a peak demand month (${monthLabel(getYearMonth(today.date))}). Peak σ and seasonal diesel blending are active.`
      });
    }

    // 2. Any fuel under 1 day of cover
    for (const fuel of FUELS) {
      const cover = today.forecasts[fuel] > 0
        ? today.decision.tonight[fuel] / today.forecasts[fuel]
        : 999;
      if (cover < 1) {
        alerts.push({
          level: 'alert-red',
          text: `${FUEL_LABELS[fuel]} has only ${cover.toFixed(2)} days of cover tonight (${fmtLitres(today.decision.tonight[fuel], 0)} projected). Prioritise replenishment immediately.`
        });
      }
    }

    // 3. HSP tank cover over 20 days
    const hspTankCover = today.forecasts.hsp > 0
      ? cfg.tank.hsp / today.forecasts.hsp
      : 0;
    if (hspTankCover > 20) {
      alerts.push({
        level: 'alert-gold',
        text: `HSP tank cover is ${hspTankCover.toFixed(1)} days (${fmtLitres(cfg.tank.hsp)} tank ÷ ${fmtLitres(today.forecasts.hsp, 0)}/day). Consider asking BPCL to reassign part of the HSP tank capacity to Diesel or Petrol.`
      });
    }

    // 4. Possible stockout days in 14-day outlook
    const stockoutDays = days.filter(d => d.possibleStockout);
    if (stockoutDays.length > 0) {
      const list = stockoutDays.map(d => `${d.date} (${d.stockoutFuels.join(', ')})`).join(', ');
      alerts.push({
        level: 'alert-red',
        text: `Possible stockout flagged in 14-day outlook: ${list}.`
      });
    }

    if (alerts.length === 0) {
      alerts.push({
        level: 'alert-green',
        text: 'No operational alerts. Stock cover and upcoming schedule look healthy.'
      });
    }

    document.getElementById('alerts-list').innerHTML = alerts
      .map(a => `<div class="alert-item ${a.level}">${a.text}</div>`)
      .join('');
  }

  function renderAll() {
    const mergedHistory = getMergedHistory();
    renderHistoryTable(mergedHistory);

    const modelResult = runForwardModel(
      mergedHistory,
      monthlyData,
      todayDate,
      openingStock,
      settings
    );
    const eoqResult = computeEOQAndService(monthlyData, settings);
    const nextMonthPlan = computeNextMonthPlan(monthlyData, settings);

    renderDecisionBanner(modelResult.days[0], modelResult.cfg);
    renderFuelCards(modelResult.days[0]);
    renderSalesChart(mergedHistory, modelResult);
    renderStockChartAndCalendar(modelResult);
    renderEOQAndService(eoqResult, modelResult.cfg);
    renderNextMonthPlan(nextMonthPlan);
    renderAlerts(modelResult);
  }

  /* ------------------------------------------------------------------------
     Storage & UI Binding
     ------------------------------------------------------------------------ */

  function saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(historyOverrides));
      localStorage.setItem(STORAGE_KEY_STATE, JSON.stringify({
        todayDate,
        openingStock,
        settings
      }));
    } catch (err) {
      console.warn('Could not save to localStorage:', err);
    }
  }

  function loadFromStorage() {
    try {
      const rawHist = localStorage.getItem(STORAGE_KEY_HISTORY);
      if (rawHist) historyOverrides = JSON.parse(rawHist) || {};

      const rawState = localStorage.getItem(STORAGE_KEY_STATE);
      if (rawState) {
        const parsed = JSON.parse(rawState);
        if (parsed.todayDate) todayDate = parsed.todayDate;
        if (parsed.openingStock) openingStock = { ...DEFAULT_OPENING, ...parsed.openingStock };
        if (parsed.settings) settings = { ...deepClone(DEFAULT_SETTINGS), ...parsed.settings };
      }
    } catch (err) {
      console.warn('Could not read localStorage:', err);
    }
  }

  function setNested(obj, path, value) {
    const parts = path.split('.');
    let curr = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      curr = curr[parts[i]];
    }
    curr[parts[parts.length - 1]] = value;
  }

  function getNested(obj, path) {
    return path.split('.').reduce((acc, key) => (acc ? acc[key] : undefined), obj);
  }

  function syncInputsFromState() {
    document.getElementById('input-today-date').value = todayDate;
    document.getElementById('input-open-diesel').value = openingStock.diesel;
    document.getElementById('input-open-petrol').value = openingStock.petrol;
    document.getElementById('input-open-hsp').value = openingStock.hsp;

    const merged = getMergedHistory();
    const lastHistDate = merged.length ? merged[merged.length - 1].date : '2016-05-31';
    document.getElementById('add-date').value = addDays(lastHistDate, 1);

    document.querySelectorAll('[data-setting]').forEach(el => {
      const val = getNested(settings, el.dataset.setting);
      if (val !== undefined) el.value = val;
    });
  }

  function bindEvents() {
    document.getElementById('input-today-date').addEventListener('change', e => {
      if (e.target.value) {
        todayDate = e.target.value;
        saveToStorage();
        renderAll();
      }
    });

    for (const fuel of FUELS) {
      document.getElementById(`input-open-${fuel}`).addEventListener('input', e => {
        const v = Number(e.target.value);
        if (Number.isFinite(v)) {
          openingStock[fuel] = v;
          saveToStorage();
          renderAll();
        }
      });
    }

    document.getElementById('add-sales-form').addEventListener('submit', e => {
      e.preventDefault();
      const dt = document.getElementById('add-date').value;
      const diesel = Number(document.getElementById('add-diesel').value);
      const petrol = Number(document.getElementById('add-petrol').value);
      const hsp = Number(document.getElementById('add-hsp').value);
      const order_failed = Number(document.getElementById('add-failed').value);

      if (!dt || !Number.isFinite(diesel) || !Number.isFinite(petrol) || !Number.isFinite(hsp)) {
        return;
      }

      historyOverrides[dt] = { date: dt, diesel, petrol, hsp, order_failed };

      // Advance todayDate if this entry is on or after current todayDate
      const nextDay = addDays(dt, 1);
      if (nextDay > todayDate) {
        todayDate = nextDay;
      }

      saveToStorage();
      document.getElementById('add-diesel').value = '';
      document.getElementById('add-petrol').value = '';
      document.getElementById('add-hsp').value = '';
      document.getElementById('add-failed').value = '0';
      syncInputsFromState();
      renderAll();
    });

    document.getElementById('btn-download-csv').addEventListener('click', downloadHistoryCSV);

    document.getElementById('btn-reset').addEventListener('click', () => {
      if (!confirm('Reset added days, opening stock, and settings back to the original CSV defaults?')) {
        return;
      }
      localStorage.removeItem(STORAGE_KEY_HISTORY);
      localStorage.removeItem(STORAGE_KEY_STATE);
      historyOverrides = {};
      settings = deepClone(DEFAULT_SETTINGS);
      openingStock = { ...DEFAULT_OPENING };
      const lastBaseDate = baseHistory.length ? baseHistory[baseHistory.length - 1].date : '2016-05-31';
      todayDate = addDays(lastBaseDate, 1);
      syncInputsFromState();
      renderAll();
    });

    document.getElementById('btn-reset-settings').addEventListener('click', () => {
      settings = deepClone(DEFAULT_SETTINGS);
      saveToStorage();
      syncInputsFromState();
      renderAll();
    });

    document.querySelectorAll('[data-setting]').forEach(el => {
      el.addEventListener('change', e => {
        const path = e.target.dataset.setting;
        const val = e.target.type === 'number' ? Number(e.target.value) : e.target.value.trim();
        if (e.target.type === 'number' && !Number.isFinite(val)) return;
        setNested(settings, path, val);
        saveToStorage();
        renderAll();
      });
    });

    document.querySelectorAll('#sales-fuel-toggle .toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#sales-fuel-toggle .toggle-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeSalesFuel = btn.dataset.fuel;
        renderAll();
      });
    });

    document.querySelectorAll('#stock-fuel-toggle .toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#stock-fuel-toggle .toggle-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeStockFuel = btn.dataset.fuel;
        renderAll();
      });
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */

  async function init() {
    try {
      const [histRes, monRes] = await Promise.all([
        fetch('data/history.csv'),
        fetch('data/monthly.csv')
      ]);

      if (!histRes.ok || !monRes.ok) {
        throw new Error('CSV fetch returned non-OK status');
      }

      const [histText, monText] = await Promise.all([
        histRes.text(),
        monRes.text()
      ]);

      baseHistory = parseHistoryCSV(histText);
      monthlyData = parseMonthlyCSV(monText);

      const lastBaseDate = baseHistory.length
        ? baseHistory[baseHistory.length - 1].date
        : '2016-05-31';
      todayDate = addDays(lastBaseDate, 1);

      loadFromStorage();
      syncInputsFromState();
      bindEvents();
      runSelfTests();
      renderAll();
    } catch (err) {
      console.error('Failed to load CSV data:', err);
      document.getElementById('fetch-error').classList.remove('hidden');
      document.getElementById('decision-headline').textContent = 'Data could not be loaded';
      document.getElementById('decision-reason').textContent =
        'See the red notice at the top of the page.';
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
