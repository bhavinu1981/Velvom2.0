// ═══════════════════════════════════════════════════════════════
// 4-PHASE WARMUP SYSTEM
// Gradual confidence building from market open
// ═══════════════════════════════════════════════════════════════
// Author: Built for your F&O trading system
// Version: 1.0.0
// Date: March 25, 2026
// ═══════════════════════════════════════════════════════════════

(function(global) {
  'use strict';

  // ═══════════════════════════════════════════════════════════════
  // CONFIGURATION
  // ═══════════════════════════════════════════════════════════════
  
  var CONFIG = {
    // Seeding configuration
    SEED_CANDLE_COUNT: 50,              // How many yesterday candles to save
    SEED_INDICATORS: ['RSI', 'EMA', 'ATR', 'BB', 'ADX', 'HTF'],
    NO_SEED_INDICATORS: ['VWAP', 'DAY_HL', 'OPENING_RANGE', 'VOLUME_PROFILE'],
    
    // Phase boundaries (in number of live candles)
    PHASE_0_END: 3,    // 0-3 candles = Phase 0 (Very Cautious)
    PHASE_1_END: 6,    // 4-6 candles = Phase 1 (Partial Confidence)
    PHASE_2_END: 10,   // 7-10 candles = Phase 2 (Near-Normal)
    PHASE_3_START: 11, // 11+ candles = Phase 3 (Full Confidence)
    
    // Monday adjustments (extend each phase)
    MONDAY_EXTENSION: 2,
    
    // Gap thresholds
    GAP_MODERATE_PCT: 1.5,  // Extend Phase 0
    GAP_LARGE_PCT: 3.0,     // Skip first 15 min
    
    // Phase 0 specific settings
    PHASE_0: {
      CONFIDENCE_CAP: 0.40,
      POSITION_MULTIPLIER: 0.5,
      MIN_SCORE: 6.0,
      ALLOWED_ENTRIES: ['RSI_ROCKET', 'RSI_P1'],
      HTF_PENALTY_MILD: 0.5,    // HTF -1
      HTF_PENALTY_STRONG: 1.5,  // HTF -2
      RISK_CAP_PCT: 1.2,
      EMERGENCY_EXIT_PCT: 12,   // Wider tolerance
      EMERGENCY_EXIT_TIME: 120  // 2 minutes
    },
    
    // Phase 1 specific settings  
    PHASE_1: {
      CONFIDENCE_CAP: 0.60,
      POSITION_MULTIPLIER: 0.75,
      MIN_SCORE: 6.0,             // relaxed to match runtime score floor
      P1_CONTINUATION_MIN: 6.25,  // slightly looser so Phase 1 is cautious, not frozen
      ALLOWED_ENTRIES: ['RSI_ROCKET', 'RSI_P1', 'RSI_P1_EARLY', 'RSI_P2'], // allow one continuation family earlier
      EARLY_MIN_SCORE: 6.25,
      HTF_PENALTY_MILD: 1.0,
      HTF_PENALTY_STRONG: 2.0,
      RISK_CAP_PCT: 1.5,
      EMERGENCY_EXIT_PCT: 10,
      EMERGENCY_EXIT_TIME: 120
    },
    
    // Phase 2 specific settings
    PHASE_2: {
      CONFIDENCE_CAP_START: 0.70, // At 7 candles
      CONFIDENCE_CAP_END: 0.90,   // At 10 candles  
      POSITION_MULTIPLIER: 1.0,
      MIN_SCORE: 6.0,              // ✓ FIX #2: EXPLICIT threshold (was mode-based)
      ALLOWED_ENTRIES: 'ALL',
      HTF_PENALTY_MILD: 1.5,      // May block
      HTF_PENALTY_STRONG: 'BLOCK', // Hard block
      RISK_CAP_PCT: 1.8,
      EMERGENCY_EXIT_PCT: 9,
      EMERGENCY_EXIT_TIME: 120
    },
    
    // Phase 3 specific settings
    PHASE_3: {
      CONFIDENCE_CAP: 1.0, // No cap
      POSITION_MULTIPLIER: 1.0,
      MIN_SCORE: 6.0,              // ✓ FIX #2: EXPLICIT threshold (was ~5.0-5.5)
      ALLOWED_ENTRIES: 'ALL',
      HTF_PENALTY_MILD: 2.0,
      HTF_PENALTY_STRONG: 'BLOCK',
      RISK_CAP_PCT: null, // No cap
      EMERGENCY_EXIT_PCT: 9,
      EMERGENCY_EXIT_TIME: 120
    }
  };

  // ═══════════════════════════════════════════════════════════════
  // STATE
  // ═══════════════════════════════════════════════════════════════
  
  var WarmupState = {
    seededCandles: [],           // Yesterday's candles for seeding
    seededIndicators: {},        // Pre-calculated indicator values
    sessionStartTime: null,      // When market opened today
    liveCandleCount: 0,          // Count of live (non-historical) candles
    currentPhase: 0,             // 0, 1, 2, or 3
    signalCountToday: 0,         // How many signals fired today
    gapPercentage: 0,            // Gap from yesterday's close
    isMonday: false,             // Special handling
    phaseConfig: null,           // Active phase configuration
    boundaries: null,
    _boundaryLogKey: null
  };


  function getRuntimeMeta(opts) {
    opts = opts || {};
    var symbol = (opts.symbol || (typeof S !== 'undefined' && S && S.index) || 'NIFTY').toUpperCase();
    var timeframeMinutes = parseInt(opts.timeframeMinutes || (typeof S !== 'undefined' && S && S.intervalMinutes) || 5, 10);
    if (!isFinite(timeframeMinutes) || timeframeMinutes <= 0) timeframeMinutes = 5;
    return {
      symbol: symbol,
      timeframeMinutes: timeframeMinutes,
      storageKey: 'warmup_seeded_candles_' + symbol + '_' + timeframeMinutes + 'm'
    };
  }



  function getISTDateKey(input) {
    var d = input ? new Date(input) : new Date();
    var ist = new Date(d.getTime() + 19800000);
    return ist.getUTCFullYear() + '-' +
      String(ist.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(ist.getUTCDate()).padStart(2, '0');
  }

  function getISTClock() {
    return new Date(Date.now() + 19800000);
  }

  // ═══════════════════════════════════════════════════════════════
  // CORE FUNCTIONS
  // ═══════════════════════════════════════════════════════════════

  /**
   * Save yesterday's candles to localStorage for tomorrow's seeding
   * Call this at end of trading day (3:30 PM)
   */
  function saveYesterdayCandles(candles, opts) {
    if (!candles || candles.length === 0) return;
    
    try {
      var meta = getRuntimeMeta(opts);
      var candlesToSave = candles.slice(-CONFIG.SEED_CANDLE_COUNT);
      var saveData = {
        timestamp: new Date().toISOString(),
        candles: candlesToSave,
        lastClose: candlesToSave[candlesToSave.length - 1].c,
        count: candlesToSave.length,
        symbol: meta.symbol,
        timeframeMinutes: meta.timeframeMinutes
      };
      
      localStorage.setItem(meta.storageKey, JSON.stringify(saveData));
      console.log('💾 Saved ' + candlesToSave.length + ' candles for tomorrow\'s seeding [' + meta.symbol + ' ' + meta.timeframeMinutes + 'm]');
      
      return true;
    } catch (e) {
      console.error('❌ Failed to save yesterday candles:', e);
      return false;
    }
  }

  /**
   * Load yesterday's candles for seeding
   * Call this at market open (before first candle)
   */
  function loadYesterdayCandles(opts) {
    try {
      var meta = getRuntimeMeta(opts);
      var savedData = localStorage.getItem(meta.storageKey);
      if (!savedData) {
        console.log('⚠️ No seeded candles found for ' + meta.symbol + ' ' + meta.timeframeMinutes + 'm (first run?)');
        return null;
      }
      
      var data = JSON.parse(savedData);
      if ((data.symbol && data.symbol !== meta.symbol) || (data.timeframeMinutes && data.timeframeMinutes !== meta.timeframeMinutes)) {
        console.log('⚠️ Seed metadata mismatch for ' + meta.symbol + ' ' + meta.timeframeMinutes + 'm, skipping seed');
        return null;
      }
      
      // Check if data is too old (more than 5 days = likely stale)
      var savedDate = new Date(data.timestamp);
      var daysDiff = (new Date() - savedDate) / (1000 * 60 * 60 * 24);
      
      if (daysDiff > 5) {
        console.log('⚠️ Seeded candles too old (' + daysDiff.toFixed(1) + ' days), skipping seed');
        return null;
      }

      // Same-day guard: if seed was saved today, the app restarted mid-session.
      // Do NOT reload same-day candles as "yesterday" — the gap detector would then
      // compare the current index LTP (firstOpen ~22700) against an option premium
      // stored briefly in S.ltp on restart (~1350), producing a spurious 94% gap
      // warning that zeroes the gap calculation for the whole session.
      // Valid seed = saved on a PRIOR calendar day (overnight cross-day load only).
      var savedDateStr = getISTDateKey(savedDate);
      var todayStr     = getISTDateKey();
      if (savedDateStr === todayStr) {
        // v68.8: sliding-window hybrid warmup — same-day reload now permitted.
        // Gap detection (detectGap) MUST source yesterdayClose from seed array .c field,
        // never from S.ltp, to avoid the 94% spurious-gap bug documented above.
        console.log('ℹ️ Seed saved today — sliding-window v68.8 reload (gap source: seed.c, NOT S.ltp).');
      }

      console.log('✅ Loaded ' + data.count + ' seeded candles from ' + savedDate.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' [' + meta.symbol + ' ' + meta.timeframeMinutes + 'm]');
      
      WarmupState.seededCandles = data.candles || [];
      return data;
    } catch (e) {
      console.error('❌ Failed to load yesterday candles:', e);
      return null;
    }
  }

  /**
   * Detect gap from yesterday's close
   */
  function detectGap(currentOpen, yesterdayClose) {
    // v68.8: hard guard against S.ltp contamination (option premium leak bug).
    // yesterdayClose MUST be index price (>1000, <100000). If it's an option premium
    // (~50–2000 typical) we'd compute a 90%+ spurious gap. Reject loudly.
    if (yesterdayClose < 1000 || yesterdayClose > 100000) {
      console.error('🚨 GAP REJECTED: yesterdayClose='+yesterdayClose+' out of index range [1000,100000]. Likely S.ltp contamination — discarding gap calc.');
      return 0;
    }
    if (!isFinite(currentOpen) || !isFinite(yesterdayClose) || currentOpen <= 0 || yesterdayClose <= 0) {
      WarmupState.gapPercentage = 0;
      console.log('⚠️ Gap skipped — invalid open/close for active symbol/timeframe');
      return 0;
    }
    
    var gapPct = ((currentOpen - yesterdayClose) / yesterdayClose) * 100;
    if (!isFinite(gapPct) || Math.abs(gapPct) > 20) {
      WarmupState.gapPercentage = 0;
      console.log('⚠️ Gap skipped — suspect symbol/timeframe mismatch (open ₹' + currentOpen.toFixed(2) + ', close ₹' + yesterdayClose.toFixed(2) + ')');
      return 0;
    }
    WarmupState.gapPercentage = gapPct;
    
    console.log('📊 Gap detected: ' + gapPct.toFixed(2) + '% from yesterday close ₹' + yesterdayClose.toFixed(2));
    
    return gapPct;
  }

  /**
   * Check if today is Monday
   */
  function isMonday() {
    var istNow = getISTClock(); // UTC+5:30
    return istNow.getUTCDay() === 1;
  }

  /**
   * Get adjusted phase boundaries based on day and gap.
   *
   * v69.3 — IST-live Monday detection:
   * isMonday is recomputed from the IST clock on every call (never cached
   * across ticks), and the IST date is included in the memoization key so
   * that a session which was started Monday IST and continues past midnight
   * into Tuesday IST invalidates its cached boundaries automatically.
   * Previously WarmupState.isMonday was set once in initialize() and never
   * re-read, causing Tuesday sessions to run with Monday phase extensions
   * (+2 candles on every phase) whenever the process was started the day before.
   *
   * Memoized: recomputes only when isMonday, IST-date, or gapPercentage changes.
   */
  function getAdjustedPhaseBoundaries() {
    // IST-live Monday + date — computed BEFORE cache short-circuit so that
    // WarmupState.isMonday always reflects current truth for any downstream
    // reader (snapshot, debug logs) even if the cache hits.
    var istNow       = getISTClock();
    var istDateKey   = istNow.getUTCFullYear() + '-' +
                       String(istNow.getUTCMonth() + 1).padStart(2, '0') + '-' +
                       String(istNow.getUTCDate()).padStart(2, '0');
    var isMondayNow  = (istNow.getUTCDay() === 1);
    WarmupState.isMonday = isMondayNow;

    // Cache key encodes every input that can change the result, including
    // the IST date so midnight crossings force a recompute.
    var cacheKey = istDateKey + '|' + (isMondayNow ? 'M' : '') + WarmupState.gapPercentage.toFixed(2);
    if (WarmupState.boundaries && WarmupState._boundaryLogKey === cacheKey) {
      return WarmupState.boundaries;
    }

    var boundaries = {
      phase0End: CONFIG.PHASE_0_END,
      phase1End: CONFIG.PHASE_1_END,
      phase2End: CONFIG.PHASE_2_END,
      phase3Start: CONFIG.PHASE_3_START
    };
    
    // Monday adjustment — log only on cache miss (once per IST day)
    if (isMondayNow) {
      boundaries.phase0End += CONFIG.MONDAY_EXTENSION;
      boundaries.phase1End += CONFIG.MONDAY_EXTENSION;
      boundaries.phase2End += CONFIG.MONDAY_EXTENSION;
      boundaries.phase3Start += CONFIG.MONDAY_EXTENSION;
      console.log('📅 Monday detected (IST) - extended phase boundaries by +' + CONFIG.MONDAY_EXTENSION);
    }
    
    // Large gap adjustment — log only on cache miss (once per session)
    var absGap = Math.abs(WarmupState.gapPercentage);
    if (absGap > CONFIG.GAP_LARGE_PCT) {
      boundaries.phase0End += 2;
      console.log('⚠️ Large gap (' + absGap.toFixed(1) + '%) - extended Phase 0 by +2 candles');
    } else if (absGap > CONFIG.GAP_MODERATE_PCT) {
      boundaries.phase0End += 1;
      console.log('⚠️ Moderate gap (' + absGap.toFixed(1) + '%) - extended Phase 0 by +1 candle');
    }

    // Store in WarmupState so getPhaseConfig (Phase 2 branch) reuses same object
    WarmupState.boundaries = boundaries;
    WarmupState._boundaryLogKey = cacheKey;
    return boundaries;
  }

  /**
   * Determine current phase based on live candle count
   */
  function getCurrentPhase(liveCount) {
    var boundaries = getAdjustedPhaseBoundaries();
    
    if (liveCount <= boundaries.phase0End) {
      return 0; // Very Cautious
    } else if (liveCount <= boundaries.phase1End) {
      return 1; // Partial Confidence
    } else if (liveCount <= boundaries.phase2End) {
      return 2; // Near-Normal
    } else {
      return 3; // Full Confidence
    }
  }

  /**
   * Get phase configuration for current phase
   */
  function getPhaseConfig(phase, liveCount) {
    switch (phase) {
      case 0:
        return CONFIG.PHASE_0;
      case 1:
        return CONFIG.PHASE_1;
      case 2:
        // Phase 2 has gradual confidence ramp
        var boundaries = getAdjustedPhaseBoundaries();
        var phase2Start = boundaries.phase1End + 1;
        var phase2End = boundaries.phase2End;
        var progress = (liveCount - phase2Start) / (phase2End - phase2Start);
        progress = Math.max(0, Math.min(1, progress)); // Clamp 0-1
        
        var confidenceCap = CONFIG.PHASE_2.CONFIDENCE_CAP_START + 
                           (progress * (CONFIG.PHASE_2.CONFIDENCE_CAP_END - CONFIG.PHASE_2.CONFIDENCE_CAP_START));
        
        return Object.assign({}, CONFIG.PHASE_2, { CONFIDENCE_CAP: confidenceCap });
      case 3:
        return CONFIG.PHASE_3;
      default:
        return CONFIG.PHASE_3;
    }
  }

  /**
   * Update warmup state (call every time a new live candle arrives)
   */
  function updateWarmupState(liveCount) {
    WarmupState.liveCandleCount = liveCount;
    
    var oldPhase = WarmupState.currentPhase;
    var newPhase = getCurrentPhase(liveCount);
    
    if (newPhase !== oldPhase) {
      var jumpLabel = (newPhase - oldPhase > 1) ? ' [BULK LOAD — skipped phases]' : '';
      console.log('🔄 Phase transition: Phase ' + oldPhase + ' → Phase ' + newPhase + 
                 ' (at ' + liveCount + ' live candles)' + jumpLabel);
      WarmupState.currentPhase = newPhase;
    }
    
    WarmupState.phaseConfig = getPhaseConfig(newPhase, liveCount);
    
    return {
      phase: newPhase,
      liveCount: liveCount,
      config: WarmupState.phaseConfig
    };
  }

  /**
   * Get effective confidence cap for day-type
   */
  function getConfidenceCap() {
    return WarmupState.phaseConfig ? WarmupState.phaseConfig.CONFIDENCE_CAP : 1.0;
  }

  /**
   * Apply confidence cap to raw day-type confidence
   */
  function applyConfidenceCap(rawConfidence) {
    var cap = getConfidenceCap();
    var capped = Math.min(rawConfidence / 100, cap) * 100;
    
    if (capped < rawConfidence) {
      console.log('🔒 Day-type confidence capped: ' + rawConfidence.toFixed(0) + '% → ' + capped.toFixed(0) + '% (Phase ' + WarmupState.currentPhase + ')');
    }
    
    return capped;
  }

  /**
   * Get position size multiplier for current phase
   */
  function getPositionMultiplier(signalCount) {
    var phaseMultiplier = WarmupState.phaseConfig ? WarmupState.phaseConfig.POSITION_MULTIPLIER : 1.0;
    
    // Additional: First 3 signals of day at half size
    if (signalCount < 3 && phaseMultiplier > 0.5) {
      console.log('⚠️ First 3 signals: Reducing position to 0.5× (signal #' + (signalCount + 1) + ')');
      return 0.5;
    }
    
    return phaseMultiplier;
  }

  /**
   * Get minimum score threshold for current phase
   */
  function getMinScoreThreshold(modeBasedThreshold) {
    var phaseMinScore = WarmupState.phaseConfig ? WarmupState.phaseConfig.MIN_SCORE : null;
    
    if (phaseMinScore === null) {
      // Use mode-based threshold (Phase 2/3)
      return modeBasedThreshold;
    }
    
    // Use phase-specific threshold (Phase 0/1)
    return phaseMinScore;
  }

  /**
   * Check if entry type is allowed in current phase
   */
  function isEntryTypeAllowed(entryType, score) {
    if (!WarmupState.phaseConfig) return true;
    
    var allowedEntries = WarmupState.phaseConfig.ALLOWED_ENTRIES;
    
    // Phase 2/3: All entries allowed
    if (allowedEntries === 'ALL') return true;
    
    // Phase 0/1: Check whitelist
    if (Array.isArray(allowedEntries)) {
      // Special case: RSI_P1_EARLY in Phase 1 needs score 7+
      if (entryType === 'RSI_P1_EARLY' && WarmupState.currentPhase === 1) {
        if (score < WarmupState.phaseConfig.EARLY_MIN_SCORE) {
          console.log('⛔ RSI_P1_EARLY blocked in Phase 1: score ' + score.toFixed(1) + ' < ' + WarmupState.phaseConfig.EARLY_MIN_SCORE + ' required');
          return false;
        }
      }
      
      return allowedEntries.indexOf(entryType) !== -1;
    }
    
    return true;
  }

  /**
   * Apply HTF filter based on current phase
   */
  function applyHTFFilter(htfScore, baseScore) {
    if (!WarmupState.phaseConfig || htfScore >= 0) return baseScore;
    
    var config = WarmupState.phaseConfig;
    
    if (htfScore === -1) {
      // Mild conflict
      var penalty = config.HTF_PENALTY_MILD;
      if (penalty === 'BLOCK') {
        console.log('⛔ HTF mild conflict: HARD BLOCK (Phase ' + WarmupState.currentPhase + ')');
        return 'BLOCK';
      }
      var adjusted = baseScore - penalty;
      console.log('⚠️ HTF mild conflict: Score ' + baseScore.toFixed(1) + ' → ' + adjusted.toFixed(1) + ' (-' + penalty + ')');
      return adjusted;
      
    } else if (htfScore === -2) {
      // Strong conflict
      var penalty = config.HTF_PENALTY_STRONG;
      if (penalty === 'BLOCK') {
        console.log('⛔ HTF strong conflict: HARD BLOCK (Phase ' + WarmupState.currentPhase + ')');
        return 'BLOCK';
      }
      var adjusted = baseScore - penalty;
      console.log('⚠️ HTF strong conflict: Score ' + baseScore.toFixed(1) + ' → ' + adjusted.toFixed(1) + ' (-' + penalty + ')');
      return adjusted;
    }
    
    return baseScore;
  }

  /**
   * Get emergency exit threshold for current phase
   */
  function getEmergencyExitThreshold() {
    if (!WarmupState.phaseConfig) {
      return { pctDrop: 9, timeWindow: 120 };
    }
    
    return {
      pctDrop: WarmupState.phaseConfig.EMERGENCY_EXIT_PCT,
      timeWindow: WarmupState.phaseConfig.EMERGENCY_EXIT_TIME
    };
  }

  /**
   * Get risk cap percentage for current phase
   */
  function getRiskCapPct() {
    if (!WarmupState.phaseConfig || WarmupState.phaseConfig.RISK_CAP_PCT === null) {
      return null; // No cap
    }
    
    return WarmupState.phaseConfig.RISK_CAP_PCT;
  }

  /**
   * Check if we should skip trading (large gap + early time)
   */
  function shouldSkipTrading() {
    var absGap = Math.abs(WarmupState.gapPercentage);
    
    if (absGap > CONFIG.GAP_LARGE_PCT) {
      // Check current time (IST)
      var istTime = getISTClock();
      var hour = istTime.getUTCHours();
      var minute = istTime.getUTCMinutes();
      var currentMins = hour * 60 + minute;
      
      // 9:15 = 555 mins, 9:30 = 570 mins
      if (currentMins >= 555 && currentMins < 570) {
        console.log('⛔ Large gap (' + absGap.toFixed(1) + '%) - SKIP TRADING until 9:30 AM');
        return true;
      }
    }
    
    return false;
  }

  /**
   * Initialize warmup system at market open
   */
  function initialize(firstOpen, yesterdayClose, opts) {
    console.log('🚀 Initializing 4-Phase Warmup System...');

    // v69.3: Do NOT pin WarmupState.isMonday here. It is now refreshed from
    // the IST clock inside getAdjustedPhaseBoundaries() on every tick so that
    // cross-midnight sessions (started Monday IST, running into Tuesday IST)
    // do not carry a stale Monday flag into the new trading day.
    
    // Load seeded candles
    var seededData = loadYesterdayCandles(opts);
    
    // Detect gap
    if (seededData && seededData.lastClose) {
      detectGap(firstOpen, seededData.lastClose);
    } else if (yesterdayClose) {
      detectGap(firstOpen, yesterdayClose);
    }

    // v68.8.1: gap-discard enforcement at seed-load time.
    // Per sliding-window design, gap >0.8% means yesterday's regime is irrelevant —
    // discard seed entirely and fall back to cold-start. This must run BEFORE
    // any indicators compute on the seed.
    var _gapAbs = Math.abs(WarmupState.gapPercentage || 0);
    if (_gapAbs > 0.8) {
      var _had = (WarmupState.seededCandles || []).length;
      WarmupState.seededCandles = [];
      console.log('🪟 Seed DISCARDED: gap '+_gapAbs.toFixed(2)+'% >0.8% — cold-start mode (dropped '+_had+' candles)');
    } else if (_gapAbs > 0.3) {
      console.log('🪟 Seed STRICT trust: gap '+_gapAbs.toFixed(2)+'% in [0.3,0.8] band — entries permitted with stricter scoring (TODO v68.9)');
    } else {
      console.log('🪟 Seed FULL trust: gap '+_gapAbs.toFixed(2)+'% <0.3%');
    }
    
    // Set session start time
    WarmupState.sessionStartTime = new Date();
    
    // Reset counters
    WarmupState.liveCandleCount = 0;
    WarmupState.signalCountToday = 0;
    WarmupState.currentPhase = 0;

    // B2 fix: clear memoized boundary cache so this session's Monday/gap
    // values are computed fresh — not carried over from a previous session.
    WarmupState.boundaries = null;
    WarmupState._boundaryLogKey = null;
    
    // Get initial phase config
    WarmupState.phaseConfig = getPhaseConfig(0, 0);

    // v69.3: Prime the boundaries cache AND refresh WarmupState.isMonday
    // from the IST clock so the init log below reports current truth.
    // (getPhaseConfig(0,...) short-circuits for Phase 0 without calling
    //  getAdjustedPhaseBoundaries, so we call it explicitly here.)
    getAdjustedPhaseBoundaries();

    console.log('✅ Warmup system initialized');
    console.log('   Phase: 0 (Very Cautious)');
    console.log('   Is Monday (IST): ' + WarmupState.isMonday);
    console.log('   Gap: ' + WarmupState.gapPercentage.toFixed(2) + '%');
    console.log('   Seeded candles: ' + WarmupState.seededCandles.length);
    
    return {
      phase: 0,
      gapPct: WarmupState.gapPercentage,
      skipTrading: shouldSkipTrading(),
      seededCount: WarmupState.seededCandles.length
    };
  }

  /**
   * Get current state summary (for logging/debugging)
   */
  function getStateSummary() {
    return {
      phase: WarmupState.currentPhase,
      liveCandles: WarmupState.liveCandleCount,
      signalsToday: WarmupState.signalCountToday,
      gapPct: WarmupState.gapPercentage,
      confidenceCap: getConfidenceCap(),
      positionMultiplier: getPositionMultiplier(WarmupState.signalCountToday),
      skipTrading: shouldSkipTrading()
    };
  }

  /**
   * Increment signal count
   */
  function incrementSignalCount() {
    WarmupState.signalCountToday++;
  }

  /**
   * Reset for new day
   */
  function getWarmupSnapshot() {
    // v69.3: Call getAdjustedPhaseBoundaries() unconditionally so
    // WarmupState.isMonday is refreshed from the IST clock (cache may still
    // hit — returns early but refresh happens before short-circuit).
    var _bounds = getAdjustedPhaseBoundaries();
    return {
      phase: WarmupState.currentPhase,
      liveCount: WarmupState.liveCandleCount,
      gapPercentage: WarmupState.gapPercentage,
      isMonday: WarmupState.isMonday,
      boundaries: _bounds
    };
  }

  function reset() {
    WarmupState.liveCandleCount = 0;
    WarmupState.signalCountToday = 0;
    WarmupState.currentPhase = 0;
    WarmupState.gapPercentage = 0;
    WarmupState.sessionStartTime = null;
    // B2 fix: clear memoized boundary cache so next initialize() recomputes
    WarmupState.boundaries = null;
    WarmupState._boundaryLogKey = null;
    console.log('🔄 Warmup system reset for new session');
  }

  // ═══════════════════════════════════════════════════════════════
  // EXPORT PUBLIC API
  // ═══════════════════════════════════════════════════════════════

  global.FourPhaseWarmup = {
    // Lifecycle
    initialize: initialize,
    reset: reset,
    
    // Candle management
    saveYesterdayCandles: saveYesterdayCandles,
    loadYesterdayCandles: loadYesterdayCandles,
    updateWarmupState: updateWarmupState,
    
    // Filters & adjustments
    applyConfidenceCap: applyConfidenceCap,
    getPositionMultiplier: getPositionMultiplier,
    getMinScoreThreshold: getMinScoreThreshold,
    isEntryTypeAllowed: isEntryTypeAllowed,
    applyHTFFilter: applyHTFFilter,
    getEmergencyExitThreshold: getEmergencyExitThreshold,
    getRiskCapPct: getRiskCapPct,
    
    // State queries
    getCurrentPhase: getCurrentPhase,
    getConfidenceCap: getConfidenceCap,
    shouldSkipTrading: shouldSkipTrading,
    getStateSummary: getStateSummary,
    getWarmupSnapshot: getWarmupSnapshot,
    incrementSignalCount: incrementSignalCount,
    analyzeBlockedSignals: function(){
      return {
        totalBlocked: 0,
        byType: {},
        phase: WarmupState.currentPhase,
        liveCandles: WarmupState.liveCandleCount,
        gapPercentage: WarmupState.gapPercentage
      };
    },
    
    // Direct state access (read-only)
    getState: function() { return WarmupState; },
    getConfig: function() { return CONFIG; }
  };

  console.log('✅ 4-Phase Warmup System loaded');

})(typeof window !== 'undefined' ? window : global);
