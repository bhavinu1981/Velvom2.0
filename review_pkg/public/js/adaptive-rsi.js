// ═══════════════════════════════════════════════════════════════
// ADAPTIVE RSI LOGIC
// Adjusts RSI reset thresholds based on market context
// Prevents missing trending days where RSI stays elevated
// ═══════════════════════════════════════════════════════════════

(function() {
  'use strict';
  
  var AdaptiveRsi = {
    
    // Configuration
    config: {
      // CHOPPY/SIDEWAYS: Strict reset required
      STRICT: {
        prevMax: 54,
        currentMin: 53,
        label: 'STRICT',
        description: 'Strict reset (45-53) for choppy markets'
      },
      
      // TREND_DAY: Shallow reset allowed
      SHALLOW: {
        prevMax: 63,
        currentMin: 58,
        label: 'SHALLOW',
        description: 'Shallow reset (58-63) for trending markets'
      },
      
      // STRONG MOMENTUM: No reset needed
      MOMENTUM: {
        prevMax: 100,
        currentMin: 50,
        label: 'MOMENTUM',
        description: 'No reset needed - strong momentum override'
      },
      
      // DEFAULT: Standard
      STANDARD: {
        prevMax: 54,
        currentMin: 53,
        label: 'STANDARD',
        description: 'Standard reset (default)'
      },
      
      // Momentum detection thresholds
      momentum: {
        rsiJumpMin: 8,        // RSI must jump >8 points
        emaSlopeMin: 0.02,     // EMA slope >2%
        volRatioMin: 1.5,      // Volume >1.5× average
        barsLookback: 3        // Look back 3 bars for slope
      }
    },
    
    // Current session tracking
    session: {
      currentMode: 'STANDARD',
      choppySafeActive: false,
      modeReason: '',
      lastModeChangeCandle: 0,
      modeChanges: [],
      entriesByMode: {
        STRICT: [],
        SHALLOW: [],
        MOMENTUM: [],
        STANDARD: []
      }
    },
    
    // ═══════════════════════════════════════════════════════════
    // MOMENTUM DETECTION (MULTI-CANDLE CONFIRMATION)
    // ═══════════════════════════════════════════════════════════
    

    setMode: function(mode, reason, message, cfg, usableCandles) {
      usableCandles = usableCandles || 0;
      var nextMode = mode;
      if (this.session.currentMode && this.session.currentMode !== mode) {
        if ((usableCandles - (this.session.lastModeChangeCandle || 0)) < 2) {
          nextMode = this.session.currentMode;
          if (nextMode === 'STRICT') cfg = this.config.STRICT;
          else if (nextMode === 'SHALLOW') cfg = this.config.SHALLOW;
          else if (nextMode === 'MOMENTUM') cfg = this.config.MOMENTUM;
          else cfg = this.config.STANDARD;
        } else {
          this.session.lastModeChangeCandle = usableCandles;
        }
      }
      // Only log on genuine mode transitions — not on every tick.
      // modeReason changes (e.g. different candle count in reason string) should
      // not trigger repeated console.log spam.
      var modeChanged = this.session.currentMode !== nextMode;
      this.session.currentMode = nextMode;
      this.session.modeReason = reason;
      if (modeChanged && message) console.log(message);
      return cfg;
    },

    detectStrongMomentum: function(context) {
      if (!context || !context.candles || context.candles.length < 10) {
        return false;
      }
      
      var cfg = this.config.momentum;
      var candles = context.candles;
      var len = candles.length;
      
      // Get RSI values for last 3 candles (sustained movement check)
      var r9 = context.rsi || 50;
      var r9prev = context.rsiPrev || 50;
      var r9prev2 = context.rsiPrev2 || r9prev;  // 2 candles ago
      
      // ═══════════════════════════════════════════════════════════
      // MITIGATION 2: MULTI-CANDLE MOMENTUM CONFIRMATION
      // Require sustained 2-3 candle momentum, not just 1 spike
      // ═══════════════════════════════════════════════════════════
      
      // Check 1: Sustained upward RSI (all rising over 3 candles)
      var allRising = r9 > r9prev && r9prev > r9prev2;
      if (!allRising) {
        return false;
      }
      
      // Check 2: Total RSI move over 2-3 candles (not just 1 jump)
      var totalRsiMove = r9 - r9prev2;
      if (totalRsiMove < 12) {  // Need 12+ point move over 2-3 candles
        return false;
      }
      
      // Check 3: EMA slope sustained (not just 1 candle)
      var ema9 = context.ema9 || 0;
      var ema9prev = context.ema9Prev || ema9;
      if (ema9 <= ema9prev) {
        return false;  // EMA must be rising
      }
      
      // Check 4: Volume sustained (average of last 3 > 1.5×)
      var recentVols = candles.slice(-3).map(function(c) { return c.v || 0; });
      var avgRecentVol = recentVols.reduce(function(a,b) { return a+b; }, 0) / 3;
      
      // B6 fix: use historicalVols.length not hardcoded 17.
      // slice(-20,-3) returns fewer than 17 elements when candles.length < 20,
      // which deflated avgHistoricalVol and inflated volRatio on thin sessions.
      var historicalVols = candles.slice(-20, -3).map(function(c) { return c.v || 0; });
      var avgHistoricalVol = historicalVols.length > 0
        ? historicalVols.reduce(function(a,b) { return a+b; }, 0) / historicalVols.length
        : 0;
      
      var volRatio = avgHistoricalVol > 0 ? avgRecentVol / avgHistoricalVol : 1;
      var volSustained = volRatio >= cfg.volRatioMin;
      
      if (!volSustained) {
        return false;
      }
      
      // All checks passed - sustained momentum confirmed!
      console.log('🚀 SUSTAINED MOMENTUM CONFIRMED | 3-candle RSI: +' + totalRsiMove.toFixed(1) + 
                  ' | Vol: ' + volRatio.toFixed(1) + '× | All rising: ' + allRising);
      return true;
    },
    
    // ═══════════════════════════════════════════════════════════
    // GET ADAPTIVE THRESHOLDS (WITH DELAYED MODE SWITCHING)
    // ═══════════════════════════════════════════════════════════
    
    getThresholds: function(context) {
      if (!context) {
        this.session.choppySafeActive = false;
        this.session.modeReason = 'NO_CONTEXT';
        return this.config.STANDARD;
      }

      var dayType = context.dayType || 'UNKNOWN';
      var confidence = context.dayConfidence || 0;
      var liveCandles = context.liveCandles || 0;
      var usableCandles = context.usableCandles || liveCandles;
      var rsi = context.rsi || 50;
      var ema9 = context.ema9 || 0;
      var ema9Prev = context.ema9Prev || ema9;
      var emaSlope = ema9Prev ? ((ema9 - ema9Prev) / Math.abs(ema9Prev)) * 100 : 0;
      var directionalBias = Math.abs(rsi - 50) >= 8 && Math.abs(emaSlope) >= 0.015;
      var lateSession = usableCandles >= 24;
      var veryLateSession = usableCandles >= 36;

      // Do NOT reset modeReason here — resetting it every tick makes changed=true
      // on every single getThresholds call, producing console.log spam.
      // modeReason is only reset when the mode actually changes in setMode().

      var midSession = usableCandles >= 16;

      // IST time-of-day overrides only apply during an active trading session.
      // During pre-start candle loading (engine not running), these overrides
      // produce misleading STRICT mode and spam the console.
      var _engRunning = (typeof S !== 'undefined' && S && S.running);
      if (_engRunning) {
        var istNowAR = new Date(Date.now() + 19800000); // UTC+5:30 — use getUTC* methods
        var istMinsAR = istNowAR.getUTCHours() * 60 + istNowAR.getUTCMinutes();
        var isOpeningBurst = (istMinsAR >= 555 && istMinsAR < 580); // 9:15–9:40 AM IST
        var isLateClose    = (istMinsAR >= 885 && istMinsAR < 915); // 2:45–3:15 PM IST

        if (isOpeningBurst && liveCandles >= 2) {
          return this.setMode('SHALLOW', 'IST_OPENING_BURST',
            '🌅 Adaptive RSI: SHALLOW (IST opening burst 9:15–9:40 | live candles: ' + liveCandles + ')',
            this.config.SHALLOW, usableCandles);
        }
        if (isLateClose) {
          return this.setMode('STRICT', 'IST_LATE_CLOSE',
            '⏰ Adaptive RSI: STRICT forced (IST late session 2:45–3:15 | expiry/close risk)',
            this.config.STRICT, usableCandles);
        }
      }

      // SAFETY: Stay in STANDARD until enough data
      if (usableCandles < 6) {
        return this.setMode('STANDARD', 'EARLY_STANDARD',
          '📊 Adaptive RSI: STANDARD (waiting for 6+ usable candles, current: ' + usableCandles + ' | live: ' + liveCandles + ')',
          this.config.STANDARD, usableCandles);
      }

      // Priority 1: Check for strong momentum (override everything)
      if (this.detectStrongMomentum(context)) {
        if (confidence >= 82 && liveCandles >= 7) {
          return this.setMode('MOMENTUM', 'MOMENTUM_CONFIRMED',
            '🚀 Adaptive RSI: MOMENTUM (confidence: ' + confidence + '%, candles: ' + liveCandles + ')',
            this.config.MOMENTUM, usableCandles);
        }
        return this.setMode('STANDARD', 'MOMENTUM_LOW_CONF',
          '⚠️ MOMENTUM detected but confidence too low (' + confidence + '% < 82%) or candles < 7 - using STANDARD',
          this.config.STANDARD, usableCandles);
      }

      // Priority 2: CHOPPY/SIDEWAYS - default strict, but allow earlier safe relaxation when a real bias develops.
      if (dayType === 'CHOPPY_DAY' || dayType === 'SIDEWAYS_DAY' || dayType === 'RANGE_BOUND') {
        if (((midSession && confidence >= 62 && directionalBias) || (lateSession && confidence >= 56 && directionalBias))) {
          this.session.choppySafeActive = true;
          return this.setMode('STANDARD', veryLateSession ? 'CHOPPY_SAFE_LATE' : 'CHOPPY_SAFE',
            '📊 Adaptive RSI: STANDARD (choppy-safe relaxation | confidence: ' + confidence + '% | candles: ' + usableCandles + ' | RSI: ' + rsi.toFixed(1) + ' | slope: ' + emaSlope.toFixed(3) + '%)',
            this.config.STANDARD, usableCandles);
        }
        return this.setMode('STRICT', 'CHOPPY_STRICT', '📊 Adaptive RSI: STRICT (choppy day)', this.config.STRICT, usableCandles);
      }

      // Priority 3: TREND_DAY - switch to STANDARD sooner, SHALLOW only when confidence is truly stronger.
      if (dayType === 'TREND_DAY' || dayType === 'GAP_TREND_DAY' || dayType === 'STRONG_TREND') {
        if (confidence >= 78 && liveCandles >= 6) {
          return this.setMode('SHALLOW', 'TREND_SHALLOW_HIGH_CONF',
            '📊 Adaptive RSI: SHALLOW (trend day, confidence: ' + confidence + '%, candles: ' + liveCandles + ')',
            this.config.SHALLOW, usableCandles);
        } else if (confidence >= 64 && liveCandles >= 8) {
          return this.setMode('SHALLOW', 'TREND_SHALLOW_MED_CONF',
            '📊 Adaptive RSI: SHALLOW (trend day, medium confidence: ' + confidence + '%, candles: ' + liveCandles + ')',
            this.config.SHALLOW, usableCandles);
        }
        return this.setMode('STANDARD', 'TREND_STANDARD_BUILDING',
          '📊 Adaptive RSI: STANDARD (trend day building confidence: ' + confidence + '%, candles: ' + liveCandles + ')',
          this.config.STANDARD, usableCandles);
      }

      // Default: Standard reset
      return this.setMode('STANDARD', 'DEFAULT_STANDARD', '📊 Adaptive RSI: STANDARD (default)', this.config.STANDARD, usableCandles);
    },
    
    // ═══════════════════════════════════════════════════════════
    // CHECK IF RSI SIGNAL SHOULD FIRE
    // ═══════════════════════════════════════════════════════════
    
    shouldFireSignal: function(rsiPrev, rsiCurrent, context) {
      var thresholds = this.getThresholds(context);
      
      var shouldFire = rsiPrev < thresholds.prevMax && rsiCurrent >= thresholds.currentMin;
      
      // Issue 3 fix: SHALLOW mode fires when prevMax is 63 — meaning RSI oscillating
      // between 58 and 63 on a trend day can generate repeated crosses with only a
      // 5-point RSI window. Add a 2-candle slope check: RSI must have been RISING
      // across the last two candles (rsiPrev2 → rsiPrev → rsiCurrent all ascending)
      // before the SHALLOW cross is accepted. This filters oscillation within the
      // trend momentum zone while preserving genuine re-acceleration signals.
      // STRICT and STANDARD modes (prevMax 54) already have enough separation — no slope needed.
      // MOMENTUM mode (prevMax 100) is unconditional by design — also excluded.
      if(shouldFire && thresholds.label === 'SHALLOW'){
        var rsiPrev2 = context.rsiPrev2 || rsiPrev;
        var risingSlope = (rsiPrev > rsiPrev2) && (rsiCurrent > rsiPrev);
        if(!risingSlope){
          console.log('📊 Adaptive RSI: SHALLOW cross SUPPRESSED — no 2-candle rising slope' +
                      ' | rsiPrev2:' + rsiPrev2.toFixed(1) +
                      ' rsiPrev:' + rsiPrev.toFixed(1) +
                      ' rsiCurrent:' + rsiCurrent.toFixed(1) +
                      ' (oscillation in 58-63 zone, not genuine re-acceleration)');
          shouldFire = false;
        }
      }
      
      if (shouldFire) {
        console.log('📊 Adaptive RSI: ' + thresholds.label + 
                    ' | Threshold: ' + thresholds.currentMin + 
                    ' | RSI: ' + rsiPrev.toFixed(1) + '→' + rsiCurrent.toFixed(1) +
                    ' | Day: ' + (context.dayType || 'UNKNOWN'));
      }
      
      return {
        shouldFire: shouldFire,
        mode: thresholds.label,
        thresholds: thresholds,
        rsiPrev: rsiPrev,
        rsiCurrent: rsiCurrent
      };
    },
    
    // ═══════════════════════════════════════════════════════════
    // ADAPTIVE POSITION SIZING (MITIGATION 3)
    // Risk-based sizing: reduce size on riskier modes
    // ═══════════════════════════════════════════════════════════
    
    getPositionSize: function(mode, confidence, score, baseLots) {
      baseLots = baseLots || 1;
      
      // Mode-based multiplier
      var modeMultiplier = {
        'STRICT': 1.0,      // Full size (safest)
        'SHALLOW': 0.75,    // 75% size (moderate risk)
        'MOMENTUM': 0.5,    // 50% size (highest risk)
        'STANDARD': 1.0     // Full size
      };
      
      var multiplier = modeMultiplier[mode] || 1.0;

      // Safe late-session choppy relaxation: keep thresholds slightly looser,
      // but reduce size to preserve capital.
      if (this.session.choppySafeActive && mode === 'STANDARD') {
        multiplier *= 0.75;
      }
      
      // Confidence adjustment (optional - can enable for more precision)
      var confAdjustment = 1.0;
      if (confidence < 70) confAdjustment = 0.75;  // Low confidence
      if (confidence > 85) confAdjustment = 1.0;   // High confidence (no bonus, stay conservative)
      
      // Score adjustment (optional)
      var scoreAdjustment = 1.0;
      if (score < 7.0) scoreAdjustment = 0.75;     // Marginal score
      if (score > 8.5) scoreAdjustment = 1.0;      // Excellent score (no bonus)
      
      // Calculate final size
      var finalSize = baseLots * multiplier * confAdjustment * scoreAdjustment;
      
      // Floor at 1 lot minimum (can't trade less than 1 lot)
      finalSize = Math.max(1, Math.round(finalSize));
      
      console.log('📊 Position sizing: Mode=' + mode + ' | Base=' + baseLots + 
                  ' | Multiplier=' + multiplier + ' | Final=' + finalSize + ' lot(s)');
      
      return finalSize;
    },
    
    // ═══════════════════════════════════════════════════════════
    // GET ADAPTIVE STOP-LOSS (For future use)
    // Tighter SL on riskier modes
    // ═══════════════════════════════════════════════════════════
    
    getStopLoss: function(mode, baselineSL) {
      var slMultiplier = {
        'STRICT': 1.0,      // Standard SL
        'SHALLOW': 0.85,    // 15% tighter
        'MOMENTUM': 0.75,   // 25% tighter
        'STANDARD': 1.0
      };
      
      return baselineSL * (slMultiplier[mode] || 1.0);
    },
    
    // ═══════════════════════════════════════════════════════════
    // TRACK ENTRY
    // ═══════════════════════════════════════════════════════════
    
    trackEntry: function(entryData) {
      var mode = entryData.adaptiveMode || this.session.currentMode;
      
      if (!this.session.entriesByMode[mode]) {
        this.session.entriesByMode[mode] = [];
      }
      
      this.session.entriesByMode[mode].push({
        timestamp: new Date().toISOString(),
        entryType: entryData.type,
        phase: entryData.phase,
        dayType: entryData.dayType,
        score: entryData.score,
        rsiPrev: entryData.rsiPrev,
        rsiCurrent: entryData.rsiCurrent,
        thresholds: entryData.thresholds,
        entry: entryData.entry,
        exit: entryData.exit,
        pnl: entryData.pnl,
        winner: entryData.winner
      });
    },
    
    // ═══════════════════════════════════════════════════════════
    // ANALYZE PERFORMANCE BY MODE
    // ═══════════════════════════════════════════════════════════
    
    analyzePerformance: function() {
      var modes = ['STRICT', 'SHALLOW', 'MOMENTUM', 'STANDARD'];
      var analysis = {
        byMode: {},
        total: {
          entries: 0,
          winners: 0,
          losers: 0,
          totalPnl: 0
        },
        insights: []
      };
      
      var bestWinRate = { mode: '', rate: 0 };
      var bestPnl = { mode: '', pnl: 0 };
      var mostActive = { mode: '', count: 0 };
      
      modes.forEach(function(mode) {
        var entries = this.session.entriesByMode[mode] || [];
        var winners = entries.filter(function(e) { return e.winner; });
        var losers = entries.filter(function(e) { return !e.winner; });
        var totalPnl = entries.reduce(function(sum, e) { return sum + (e.pnl || 0); }, 0);
        var winRate = entries.length > 0 ? (winners.length / entries.length) * 100 : 0;
        var avgPnl = entries.length > 0 ? totalPnl / entries.length : 0;
        
        analysis.byMode[mode] = {
          entries: entries.length,
          winners: winners.length,
          losers: losers.length,
          winRate: winRate,
          totalPnl: totalPnl,
          avgPnl: avgPnl
        };
        
        analysis.total.entries += entries.length;
        analysis.total.winners += winners.length;
        analysis.total.losers += losers.length;
        analysis.total.totalPnl += totalPnl;
        
        // Track bests
        if (winRate > bestWinRate.rate) {
          bestWinRate = { mode: mode, rate: winRate };
        }
        if (totalPnl > bestPnl.pnl) {
          bestPnl = { mode: mode, pnl: totalPnl };
        }
        if (entries.length > mostActive.count) {
          mostActive = { mode: mode, count: entries.length };
        }
      }.bind(this));
      
      // Generate insights
      if (bestWinRate.mode) {
        analysis.insights.push('✅ ' + bestWinRate.mode + ' mode has highest win rate (' + 
                                bestWinRate.rate.toFixed(1) + '%)');
      }
      if (bestPnl.mode) {
        analysis.insights.push('✅ ' + bestPnl.mode + ' mode generated most P&L (₹' + 
                                bestPnl.pnl.toFixed(0) + ')');
      }
      if (mostActive.mode) {
        analysis.insights.push('📊 ' + mostActive.mode + ' mode most active (' + 
                                mostActive.count + ' entries)');
      }
      
      if (analysis.byMode.SHALLOW && analysis.byMode.SHALLOW.entries > 0) {
        analysis.insights.push('💡 SHALLOW mode catching trending days - adaptive logic working!');
      }
      if (analysis.byMode.MOMENTUM && analysis.byMode.MOMENTUM.winRate > 75) {
        analysis.insights.push('🚀 MOMENTUM mode performing well - strong move detection accurate!');
      }
      
      return analysis;
    },
    
    // ═══════════════════════════════════════════════════════════
    // EXPORT PERFORMANCE DATA
    // ═══════════════════════════════════════════════════════════
    
    exportPerformance: function() {
      var analysis = this.analyzePerformance();
      var json = JSON.stringify(analysis, null, 2);
      
      var blob = new Blob([json], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'adaptive-rsi-performance-' + new Date().toISOString().split('T')[0] + '.json';
      a.click();
      
      console.log('📊 Adaptive RSI performance exported');
      return analysis;
    },
    
    // ═══════════════════════════════════════════════════════════
    // GENERATE BREAKDOWN REPORT
    // ═══════════════════════════════════════════════════════════
    
    getBreakdownReport: function() {
      var analysis = this.analyzePerformance();
      var report = [];
      
      report.push('═══════════════════════════════════════════════');
      report.push('📊 ADAPTIVE RSI MODE BREAKDOWN');
      report.push('═══════════════════════════════════════════════');
      report.push('');
      
      var modes = ['STRICT', 'SHALLOW', 'MOMENTUM', 'STANDARD'];
      modes.forEach(function(mode) {
        var data = analysis.byMode[mode];
        if (data && data.entries > 0) {
          var configInfo = this.config[mode];
          report.push(mode + ' Mode (' + configInfo.description + '):');
          report.push('├─ Entries: ' + data.entries);
          report.push('├─ Winners: ' + data.winners + ' (' + data.winRate.toFixed(1) + '%)');
          report.push('├─ Avg P&L: ₹' + data.avgPnl.toFixed(0));
          report.push('└─ Total: ₹' + data.totalPnl.toFixed(0));
          report.push('');
        }
      }.bind(this));
      
      report.push('═══════════════════════════════════════════════');
      report.push('TOTAL ACROSS ALL MODES:');
      report.push('├─ Total Entries: ' + analysis.total.entries);
      report.push('├─ Total Winners: ' + analysis.total.winners + 
                  ' (' + ((analysis.total.winners / analysis.total.entries) * 100).toFixed(1) + '%)');
      report.push('└─ Total P&L: ₹' + analysis.total.totalPnl.toFixed(0));
      report.push('═══════════════════════════════════════════════');
      
      if (analysis.insights.length > 0) {
        report.push('');
        report.push('INSIGHTS:');
        analysis.insights.forEach(function(insight) {
          report.push(insight);
        });
        report.push('═══════════════════════════════════════════════');
      }
      
      return report.join('\n');
    },
    
    // ═══════════════════════════════════════════════════════════
    // RESET SESSION
    // ═══════════════════════════════════════════════════════════
    
    resetSession: function() {
      // B7 fix: include ALL fields that the session object declares at line 56.
      // Previously missing choppySafeActive, modeReason, lastModeChangeCandle
      // caused setMode() hysteresis check to evaluate (usableCandles - undefined)
      // = NaN < 2 → false, allowing single-candle mode flips after reset.
      this.session = {
        currentMode: 'STANDARD',
        choppySafeActive: false,
        modeReason: '',
        lastModeChangeCandle: 0,
        modeChanges: [],
        entriesByMode: {
          STRICT: [],
          SHALLOW: [],
          MOMENTUM: [],
          STANDARD: []
        }
      };
      console.log('🔄 Adaptive RSI session reset');
    }
  };
  
  // Export to global scope
  window.AdaptiveRsi = AdaptiveRsi;
  
  console.log('✅ Adaptive RSI module loaded');
  console.log('   - Modes: STRICT, SHALLOW, MOMENTUM, STANDARD');
  console.log('   - Performance tracking enabled');
  console.log('   - Export with: AdaptiveRsi.exportPerformance()');
  
})();
