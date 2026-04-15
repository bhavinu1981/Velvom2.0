(function(global){
  'use strict';

  function nowMs(){
    try{
      if(typeof btNowMs === 'function') return btNowMs();
    }catch(_e){}
    return Date.now();
  }

  function getSessionMinutesFromOpen(ts){
    var d;
    if(typeof getIST === 'function') d = new Date((ts || nowMs()) + 19800000);
    else d = new Date((ts || nowMs()) + 19800000);
    var mins = d.getUTCHours() * 60 + d.getUTCMinutes();
    return mins - (9 * 60 + 15);
  }

  function isTrendContinuationSetup(setupType){
    return String(setupType || '').toUpperCase().indexOf('TREND_CONT_') === 0;
  }

  function getOptionPremiumForSide(side){
    if(typeof S === 'undefined' || !S) return 0;
    return +(side === 'CALL' ? (S.fnoCeLtp || 0) : (S.fnoPeLtp || 0));
  }

  function emitOpeningProbationLog(label, side, setupType, detail, bucket){
    if(typeof addLog !== 'function' || typeof S === 'undefined' || !S) return;
    var candleKey = S.candles && S.candles.length ? S.candles.length : 0;
    var key = [label, side || '', String(setupType || '').toUpperCase(), candleKey].join('|');
    if(S._openingContinuationProbationLogKey === key) return;
    S._openingContinuationProbationLogKey = key;
    addLog(bucket || 'fno', label + ' [' + (side || '?') + '] ' + (setupType || 'UNKNOWN') + ' | ' + detail);
  }

  function getEarlySessionContinuationProfile(setupType, sessionMins){
    var st = String(setupType || '').toUpperCase();
    var isPremium = st.indexOf('_PREMIUM') > -1;
    var isResume = st.indexOf('_RESUME') > -1;

    if(sessionMins < 0 || sessionMins > 35){
      return { active:false, phase:'INACTIVE' };
    }
    if(sessionMins <= 10){
      return {
        active:true,
        phase:'OPEN_DRIVE',
        minDayConf: 62,
        minScore: isPremium ? 8.4 : (isResume ? 9.3 : 8.8),
        requireTrendDay:true,
        requireFreshBreak:true,
        requireStrictAlignment:true,
        reentryLockMs: 180000
      };
    }
    if(sessionMins <= 20){
      return {
        active:true,
        phase:'EARLY_SESSION',
        minDayConf: 56,
        minScore: isPremium ? 8.0 : (isResume ? 8.9 : 8.4),
        requireTrendDay:true,
        requireFreshBreak:false,
        requireStrictAlignment:true,
        reentryLockMs: 150000
      };
    }
    return {
      active:true,
      phase:'EARLY_TRANSITION',
      minDayConf: 52,
      minScore: isPremium ? 7.8 : (isResume ? 8.5 : 8.1),
      requireTrendDay:false,
      requireFreshBreak:false,
      requireStrictAlignment:false,
      reentryLockMs: 120000
    };
  }

  function computeReentryRenewal(side, signal){
    var renewedBreak = false;
    var recentExit = typeof getRecentSameSideExit === 'function' ? getRecentSameSideExit(side) : null;
    if(!recentExit || !recentExit.ts) return { recentExit:null, renewedBreak:true, ageMs:999999 };

    var ageMs = nowMs() - recentExit.ts;
    var cur = signal && signal.curCdl ? signal.curCdl : (typeof S !== 'undefined' && S && S.candleCur ? S.candleCur : null);
    var allCandles = signal && signal.allCandles ? signal.allCandles : (typeof S !== 'undefined' && S ? S.candles : []);
    var atrVal = 0;
    try{ atrVal = typeof atr === 'function' ? +(atr(allCandles || [], 14) || 0) : 0; }catch(_e){ atrVal = 0; }
    var px = +(typeof S !== 'undefined' && S ? (S.ltp || 0) : 0);
    var buffer = Math.max(10, atrVal * 0.12, px * 0.00018);

    if(cur && recentExit.index > 0){
      if(side === 'CALL' && cur.h > recentExit.index + buffer) renewedBreak = true;
      if(side === 'PUT'  && cur.l < recentExit.index - buffer) renewedBreak = true;
    }

    return {
      recentExit: recentExit,
      renewedBreak: !!renewedBreak,
      ageMs: ageMs,
      buffer: +buffer.toFixed(2)
    };
  }

  function getOpeningContinuationProbationState(side, signal, setupType, setupQuality){
    var st = String(setupType || '').toUpperCase();
    var sessionMinutes = getSessionMinutesFromOpen();
    var liveCandles = (typeof S !== 'undefined' && S && typeof S.liveCandleCount === 'number')
      ? +S.liveCandleCount
      : (((typeof S !== 'undefined' && S ? S.candles : []) || []).filter(function(c){ return c && !c.historical; }).length);
    var dayType = typeof S !== 'undefined' && S ? String(S.dayType || 'UNKNOWN') : 'UNKNOWN';
    var dayConf = +(typeof S !== 'undefined' && S ? (S.dayConf || 0) : 0);
    var prevDayConf = +(typeof S !== 'undefined' && S ? (S.dayTypeConfPrev || 0) : 0);
    var dayTypeSince = +(typeof S !== 'undefined' && S ? (S.dayTypeSince || 0) : 0);
    var trendDay = dayType === 'TREND_DAY' || dayType === 'GAP_TREND_DAY';
    var isResume = st.indexOf('_RESUME') > -1;
    var isAggressive = st.indexOf('_AGGRESSIVE') > -1;
    var allCandles = (signal && signal.allCandles) || (typeof S !== 'undefined' && S ? S.candles : []) || [];
    var recent = allCandles.slice(-5);
    var probationWindowBars = trendDay ? 3 : 4;
    var probationWindowMs = trendDay ? 90000 : 120000;
    var confidenceFloor = isAggressive ? 60 : 56;
    var confidenceDecayLimit = isAggressive ? 10 : 12;
    var scoreFloor = isAggressive ? 8.7 : (isResume ? 8.4 : 8.1);
    var price = +(signal && (signal.ltp || signal.price) || (typeof S !== 'undefined' && S ? (S.ltp || 0) : 0));
    var ema9 = +(signal && (signal.e9 || signal.ema9) || 0);
    var ema20 = +(signal && (signal.e20 || signal.ema20) || 0);
    var vwap = +(signal && (signal.vw || signal.vwap) || (typeof getIntradayVwap === 'function' ? (getIntradayVwap() || 0) : 0));
    var dayTypeAgeMs = dayTypeSince > 0 ? (nowMs() - dayTypeSince) : 0;
    var unlockAgeMs = sessionMinutes >= 0 ? Math.max(0, sessionMinutes * 60000) : 0;
    var minPersistMs = isAggressive ? 150000 : 120000;
    var active = isTrendContinuationSetup(st) && sessionMinutes >= 0 && sessionMinutes <= 35;
    var alignmentPasses = 0;

    recent.forEach(function(c){
      if(!c) return;
      var close = +(c.c || 0);
      if(!(close > 0)) return;
      var emaAligned = side === 'CALL' ? (ema9 > ema20) : (ema9 < ema20);
      var vwapAligned = vwap > 0 ? (side === 'CALL' ? close >= vwap : close <= vwap) : true;
      if(emaAligned && vwapAligned) alignmentPasses++;
    });

    return {
      active: !!active,
      side: side,
      setupType: st,
      sessionMinutes: sessionMinutes,
      liveCandles: liveCandles,
      trendDay: trendDay,
      dayType: dayType,
      dayConf: dayConf,
      prevDayConf: prevDayConf,
      dayTypeAgeMs: dayTypeAgeMs,
      unlockAgeMs: unlockAgeMs,
      minPersistMs: minPersistMs,
      probationWindowBars: probationWindowBars,
      probationWindowMs: probationWindowMs,
      confidenceFloor: confidenceFloor,
      confidenceDecayLimit: confidenceDecayLimit,
      scoreFloor: scoreFloor,
      setupQuality: +setupQuality || 0,
      emaAlignedNow: side === 'CALL' ? (ema9 > ema20) : (ema9 < ema20),
      vwapAlignedNow: vwap > 0 ? (side === 'CALL' ? price >= vwap : price <= vwap) : true,
      alignmentPasses: alignmentPasses,
      optionPremium: getOptionPremiumForSide(side)
    };
  }

  function evaluateOpeningContinuationProbation(side, signal, setupType, setupQuality){
    var state = getOpeningContinuationProbationState(side, signal, setupType, setupQuality);
    if(!state.active){
      return { pass:true, category:'OPENING_CONTINUATION_PROBATION', reason:'', state:state };
    }

    var reasons = [];
    if(!state.trendDay){
      reasons.push('opening continuation requires confirmed trend-day routing');
    }
    if(state.unlockAgeMs < state.minPersistMs){
      reasons.push('unlock persistence ' + Math.round(state.unlockAgeMs / 1000) + 's < ' + Math.round(state.minPersistMs / 1000) + 's');
    }
    if(state.dayTypeAgeMs > 0 && state.dayTypeAgeMs < state.probationWindowMs){
      reasons.push('trend recognition age ' + Math.round(state.dayTypeAgeMs / 1000) + 's < ' + Math.round(state.probationWindowMs / 1000) + 's');
    }
    if(state.liveCandles < state.probationWindowBars){
      reasons.push('live trend persistence ' + state.liveCandles + ' bars < ' + state.probationWindowBars);
    }
    if(state.dayConf < state.confidenceFloor){
      reasons.push('day confidence ' + state.dayConf.toFixed(0) + '% < ' + state.confidenceFloor + '%');
    }
    if(state.prevDayConf > 0 && (state.prevDayConf - state.dayConf) > state.confidenceDecayLimit){
      reasons.push('day confidence decayed ' + (state.prevDayConf - state.dayConf).toFixed(0) + 'pts');
    }
    if(state.setupQuality < state.scoreFloor){
      reasons.push('entry score ' + state.setupQuality.toFixed(1) + ' < ' + state.scoreFloor.toFixed(1));
    }
    if(!state.emaAlignedNow || !state.vwapAlignedNow){
      reasons.push('current EMA/VWAP structure not aligned');
    }
    if(state.alignmentPasses < state.probationWindowBars){
      reasons.push('EMA/VWAP coherence only ' + state.alignmentPasses + '/' + state.probationWindowBars + ' bars');
    }

    var pass = reasons.length === 0;
    var detail = pass
      ? ('persist ' + Math.round(Math.max(state.unlockAgeMs, state.dayTypeAgeMs) / 1000) + 's | conf ' + state.dayConf.toFixed(0) + '% | alignment ' + state.alignmentPasses + '/' + state.probationWindowBars)
      : reasons.join(' | ');
    emitOpeningProbationLog(pass ? 'OPENING_PROBATION_PASS' : 'OPENING_PROBATION_BLOCK', side, setupType, detail, pass ? 'fno' : 'warn');

    return {
      pass: pass,
      category: 'OPENING_CONTINUATION_PROBATION',
      reason: detail,
      state: state
    };
  }

  function passesOpeningContinuationProbation(side, signal, setupType, setupQuality){
    return evaluateOpeningContinuationProbation(side, signal, setupType, setupQuality).pass;
  }

  function evaluateEarlySessionContinuationDiscipline(side, signal, setupType, setupQuality){
    var st = String(setupType || '').toUpperCase();
    if(!isTrendContinuationSetup(st)){
      return { pass:true, category:'EARLY_SESSION_CONTINUATION', phase:'INACTIVE', reason:'' };
    }

    var sessionMins = getSessionMinutesFromOpen();
    var profile = getEarlySessionContinuationProfile(st, sessionMins);
    if(!profile.active){
      return { pass:true, category:'EARLY_SESSION_CONTINUATION', phase:profile.phase, reason:'', sessionMinutes:sessionMins, profile:profile };
    }

    var reasons = [];
    var trendDay = typeof S !== 'undefined' && S && (S.dayType === 'TREND_DAY' || S.dayType === 'GAP_TREND_DAY');
    var dayConf = +(typeof S !== 'undefined' && S ? (S.dayConf || 0) : 0);
    var ema9 = +(signal && signal.e9 || 0);
    var ema20 = +(signal && signal.e20 || 0);
    var vwap = +(signal && signal.vw || signal && signal.vwap || (typeof getIntradayVwap === 'function' ? (getIntradayVwap() || 0) : 0));
    var ltp = +(typeof S !== 'undefined' && S ? (S.ltp || 0) : 0);
    var emaAligned = side === 'CALL' ? (ema9 > ema20) : (ema9 < ema20);
    var vwapAligned = vwap > 0 ? (side === 'CALL' ? ltp >= vwap : ltp <= vwap) : true;
    var renewal = computeReentryRenewal(side, signal || {});
    var recentExit = renewal.recentExit;

    if(profile.requireTrendDay && !trendDay){
      reasons.push('requires trend-day routing in ' + profile.phase);
    }
    if(dayConf < profile.minDayConf){
      reasons.push('day confidence ' + dayConf.toFixed(0) + '% < ' + profile.minDayConf + '%');
    }
    if((+setupQuality || 0) < profile.minScore){
      reasons.push('entry score ' + (+setupQuality || 0).toFixed(1) + ' < ' + profile.minScore.toFixed(1));
    }
    if(profile.requireStrictAlignment && (!emaAligned || !vwapAligned)){
      reasons.push('trend structure not fully aligned with EMA/VWAP');
    }
    if(profile.requireFreshBreak && !renewal.renewedBreak){
      reasons.push('opening continuation requires renewed break beyond recent structure');
    }
    if(recentExit && recentExit.ts && renewal.ageMs < profile.reentryLockMs && !renewal.renewedBreak){
      reasons.push('same-side recent exit without structural renewal');
    }

    return {
      pass: reasons.length === 0,
      category: 'EARLY_SESSION_CONTINUATION',
      phase: profile.phase,
      profile: profile,
      sessionMinutes: sessionMins,
      renewedBreak: renewal.renewedBreak,
      recentExitAgeMs: renewal.ageMs,
      reason: reasons.join(' | ')
    };
  }

  function evaluateEntryViability(side, signal, setupType, setupQuality, optionPremium, cfg){
    var openingProbation = evaluateOpeningContinuationProbation(side, signal, setupType, setupQuality);
    if(!openingProbation.pass){
      return {
        pass:false,
        category:openingProbation.category,
        blockStage:'strategy',
        reason:'Opening continuation probation BLOCKED - ' + openingProbation.reason,
        openingProbation:openingProbation,
        coherence:null,
        discipline:null,
        economic:null
      };
    }

    var coherence = (typeof evaluateSetupFamilyCoherence === 'function')
      ? evaluateSetupFamilyCoherence(side, signal, setupType, setupQuality, optionPremium)
      : { pass:true, category:'SETUP_FAMILY_COHERENCE', reason:'', archetype:'UNKNOWN' };
    if(!coherence.pass){
      return {
        pass:false,
        category:coherence.category,
        blockStage:'strategy',
        reason:'Setup-family coherence BLOCKED — ' + coherence.reason + ' [' + (coherence.archetype || 'UNKNOWN') + ']',
        coherence:coherence,
        discipline:null,
        economic:null
      };
    }

    var discipline = evaluateEarlySessionContinuationDiscipline(side, signal, setupType, setupQuality);
    if(!discipline.pass){
      return {
        pass:false,
        category:discipline.category,
        blockStage:'strategy',
        reason:'Early-session continuation BLOCKED — ' + discipline.reason + ' [' + discipline.phase + ']',
        openingProbation:openingProbation,
        discipline:discipline,
        coherence:coherence,
        economic:null
      };
    }

    if(typeof passesEconomicFilter !== 'function'){
      return {
        pass:false,
        category:'ECONOMIC',
        blockStage:'strategy',
        reason:'Economic filter unavailable',
        openingProbation:openingProbation,
        coherence:coherence,
        discipline:discipline,
        economic:null
      };
    }

    var economic = passesEconomicFilter(side, optionPremium, setupQuality, setupType, cfg);
    if(!economic.pass){
      return {
        pass:false,
        category:'ECONOMIC',
        blockStage:'strategy',
        reason:economic.reason,
        coherence:coherence,
        discipline:discipline,
        economic:economic
      };
    }

    return {
      pass:true,
      category:'OK',
      blockStage:'strategy',
      reason:'',
      openingProbation:openingProbation,
      coherence:coherence,
      discipline:discipline,
      economic:economic,
      effLotsScaled:economic.effLotsScaled,
      atrNote:economic.atrNote
    };
  }

  global.getSessionMinutesFromOpen = getSessionMinutesFromOpen;
  global.getEarlySessionContinuationProfile = getEarlySessionContinuationProfile;
  global.getOpeningContinuationProbationState = getOpeningContinuationProbationState;
  global.evaluateOpeningContinuationProbation = evaluateOpeningContinuationProbation;
  global.passesOpeningContinuationProbation = passesOpeningContinuationProbation;
  global.evaluateEarlySessionContinuationDiscipline = evaluateEarlySessionContinuationDiscipline;
  global.evaluateEntryViability = evaluateEntryViability;
})(window);
