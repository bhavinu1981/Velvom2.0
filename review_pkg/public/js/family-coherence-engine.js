(function(global){
  'use strict';

  function getSetupArchetype(setupType){
    var st = String(setupType || '').toUpperCase();
    if(st.indexOf('TREND_CONT_') === 0) return 'TREND_CONT';
    if(st.indexOf('BB_') === 0 || st.indexOf('BB_SQ') === 0 || st.indexOf('BBSQ') === 0 || st.indexOf('SQUEEZE_') === 0) return 'BB_BREAKOUT';
    if(st.indexOf('RSI_REV') === 0 || st.indexOf('RSI_REVERSAL') === 0) return 'RSI_REVERSAL';
    if(st.indexOf('RSI_P2') === 0) return 'RSI_P2';
    if(st.indexOf('RSI_P1') === 0 || st.indexOf('RSI_PULLBACK') === 0 || st.indexOf('RSI_BOUNCE') === 0) return 'RSI_P1';
    return st || 'UNKNOWN';
  }

  function buildCoherenceContext(side, signal){
    signal = signal || {};
    var ema9 = +(signal.e9 || signal.ema9 || 0);
    var ema20 = +(signal.e20 || signal.ema20 || 0);
    var vwap = +(signal.vw || signal.vwap || (typeof getIntradayVwap === 'function' ? (getIntradayVwap() || 0) : 0));
    var price = +(signal.ltp || (typeof S !== 'undefined' && S ? (S.ltp || 0) : 0));
    var r9 = +(signal.r9 || 0);
    var emaBull = ema9 > 0 && ema20 > 0 ? ema9 > ema20 : false;
    var emaBear = ema9 > 0 && ema20 > 0 ? ema9 < ema20 : false;
    var aboveVwap = vwap > 0 && price > 0 ? price >= vwap : false;
    var belowVwap = vwap > 0 && price > 0 ? price <= vwap : false;
    var hardOppose = side === 'CALL' ? (emaBear && belowVwap) : (emaBull && aboveVwap);
    var emaAligned = side === 'CALL' ? emaBull : emaBear;
    var vwapAligned = side === 'CALL' ? aboveVwap : belowVwap;
    var momentumOppose = side === 'CALL' ? (r9 > 0 && r9 <= 43) : (r9 >= 57);
    return {
      side: side,
      ema9: ema9,
      ema20: ema20,
      vwap: vwap,
      price: price,
      r9: r9,
      emaBull: emaBull,
      emaBear: emaBear,
      emaAligned: emaAligned,
      vwapAligned: vwapAligned,
      hardOppose: hardOppose,
      softOppose: (!hardOppose && ((!emaAligned && !vwapAligned) || momentumOppose))
    };
  }

  function getCurrentOptionPremium(side, optionPremium){
    if(optionPremium > 0) return +optionPremium;
    if(typeof S === 'undefined' || !S) return 0;
    return +(side === 'CALL' ? (S.fnoCeLtp || 0) : (S.fnoPeLtp || 0));
  }

  function getRecentBlockedCandidates(side, matcher, lookbackMs){
    var items = (typeof S !== 'undefined' && S && S.setupCandidates) ? S.setupCandidates : [];
    var now = Date.now();
    var out = [];
    for(var i = items.length - 1; i >= 0; i--){
      var item = items[i];
      if(!item || item.side !== side || item.status !== 'BLOCKED') continue;
      if((now - +(item.tms || 0)) > lookbackMs) break;
      if(matcher(item)) out.push(item);
    }
    return out;
  }

  function getWickPct(candle, side){
    if(!candle) return 0;
    var range = Math.max(0.0001, +(candle.h || 0) - +(candle.l || 0));
    if(side === 'CALL') return +(((Math.min(candle.o, candle.c) - candle.l) / range) || 0).toFixed(3);
    return +(((candle.h - Math.max(candle.o, candle.c)) / range) || 0).toFixed(3);
  }

  function getCloseLocation(candle){
    if(!candle) return 0.5;
    var range = Math.max(0.0001, +(candle.h || 0) - +(candle.l || 0));
    return +((((candle.c || 0) - (candle.l || 0)) / range) || 0.5).toFixed(3);
  }

  function isOpeningReversalRegime(){
    return typeof getSessionMinutesFromOpen === 'function' && getSessionMinutesFromOpen() >= 0 && getSessionMinutesFromOpen() <= 35;
  }

  function emitReversalSubstitutionLog(label, side, setupType, detail, bucket){
    if(typeof addLog !== 'function' || typeof S === 'undefined' || !S) return;
    var candleKey = S.candles && S.candles.length ? S.candles.length : 0;
    var key = [label, side || '', String(setupType || '').toUpperCase(), candleKey].join('|');
    if(S._reversalSubstitutionLogKey === key) return;
    S._reversalSubstitutionLogKey = key;
    addLog(bucket || 'fno', label + ' [' + (side || '?') + '] ' + (setupType || 'UNKNOWN') + ' | ' + detail);
  }

  function evaluateSetupSubstitutionRisk(side, signal, setupType, setupQuality, optionPremium){
    signal = signal || {};
    var st = String(setupType || '').toUpperCase();
    var ctx = buildCoherenceContext(side, signal);
    var cur = signal.curCdl || null;
    var prev = signal.prevCdl || null;
    var ctxMeta = signal.ctxMeta || {};
    var opening = isOpeningReversalRegime();
    var lookbackMs = opening ? 420000 : 240000;
    var continuationRejects = getRecentBlockedCandidates(side, function(item){
      return String(item.source || '').toUpperCase().indexOf('TREND_CONT_') === 0 && String(item.source || '').toUpperCase().indexOf('_RESUME') === -1;
    }, lookbackMs);
    var resumeRejects = getRecentBlockedCandidates(side, function(item){
      return String(item.source || '').toUpperCase().indexOf('TREND_CONT_') === 0 && String(item.source || '').toUpperCase().indexOf('_RESUME') > -1;
    }, lookbackMs);
    var premium = getCurrentOptionPremium(side, optionPremium);
    var wickPct = getWickPct(cur, side);
    var closeLoc = getCloseLocation(cur);
    var anchorGap = Math.min(
      ctx.ema9 > 0 ? Math.abs(ctx.price - ctx.ema9) : Infinity,
      ctx.vwap > 0 ? Math.abs(ctx.price - ctx.vwap) : Infinity
    );
    var priceBase = Math.max(1, ctx.price || 1);
    var anchorDistancePct = +(anchorGap / priceBase * 100).toFixed(3);
    var reclaimed = side === 'CALL'
      ? (!!cur && !!prev && cur.c >= prev.h && ctx.price >= Math.max(ctx.ema9 || 0, ctx.vwap || 0))
      : (!!cur && !!prev && cur.c <= prev.l && (ctx.vwap > 0 ? ctx.price <= Math.min(ctx.ema9 || ctx.price, ctx.vwap) : ctx.price <= (ctx.ema9 || ctx.price)));
    var rejectionStructured = side === 'CALL'
      ? (wickPct >= 0.22 && closeLoc >= 0.58)
      : (wickPct >= 0.22 && closeLoc <= 0.42);
    var continuationOverlap = ctx.emaAligned && ctx.vwapAligned && anchorDistancePct > 0.22;
    var exhaustionScore = +(ctxMeta.exhaustion && ctxMeta.exhaustion.score || 0);
    var timingState = String(ctxMeta.timing && ctxMeta.timing.state || '').toUpperCase();
    var strongerOpeningScore = opening ? 7.4 : 6.9;
    var premiumReady = premium >= (opening ? 95 : 80);
    var scoreOk = (+setupQuality || 0) >= strongerOpeningScore;
    var separationOk = !continuationOverlap || rejectionStructured;
    var reasons = [];

    if(continuationRejects.length) reasons.push('continuation rejected x' + continuationRejects.length);
    if(resumeRejects.length) reasons.push('resume rejected x' + resumeRejects.length);
    if(!rejectionStructured) reasons.push('no independent rejection structure');
    if(!reclaimed) reasons.push('reversal anchor not reclaimed');
    if(!separationOk) reasons.push('reversal still overlaps continuation structure');
    if(!premiumReady) reasons.push('premium not ready for independent reversal');
    if(!scoreOk) reasons.push('opening reversal score below independence floor');
    if(opening && exhaustionScore > -0.10) reasons.push('opening reversal lacks exhaustion separation');
    if(opening && timingState === 'LATE') reasons.push('reversal timing already late');

    return {
      setupType: st,
      archetype: getSetupArchetype(st),
      opening: opening,
      ctx: ctx,
      continuationRejects: continuationRejects,
      resumeRejects: resumeRejects,
      continuationRejected: continuationRejects.length > 0,
      resumeRejected: resumeRejects.length > 0,
      rejectionStructured: rejectionStructured,
      reclaimed: reclaimed,
      separationOk: separationOk,
      premiumReady: premiumReady,
      scoreOk: scoreOk,
      premium: premium,
      anchorDistancePct: anchorDistancePct,
      exhaustionScore: exhaustionScore,
      timingState: timingState,
      reasons: reasons
    };
  }

  function passesReversalIndependenceCheck(risk){
    if(!risk) return true;
    return !!(risk.rejectionStructured && risk.reclaimed && risk.separationOk && risk.premiumReady && risk.scoreOk &&
      (!risk.opening || risk.exhaustionScore <= -0.10) &&
      (!risk.opening || risk.timingState !== 'LATE'));
  }

  function shouldVetoReversalAfterContinuationReject(risk){
    if(!risk) return false;
    if(!(risk.continuationRejected && risk.resumeRejected)) return false;
    return !passesReversalIndependenceCheck(risk);
  }

  function evaluateSetupFamilyCoherence(side, signal, setupType, setupQuality, optionPremium){
    var archetype = getSetupArchetype(setupType);
    if(archetype === 'TREND_CONT' || archetype === 'UNKNOWN'){
      return { pass:true, category:'SETUP_FAMILY_COHERENCE', archetype:archetype, reason:'', coherence:null };
    }
    var ctx = buildCoherenceContext(side, signal);
    var reasons = [];

    if(archetype === 'BB_BREAKOUT'){
      if(ctx.hardOppose) reasons.push('breakout blocked by hard opposite EMA/VWAP structure');
      if(!(ctx.emaAligned || ctx.vwapAligned)) reasons.push('breakout lacks directional support from EMA/VWAP');
      if(side === 'CALL' && ctx.r9 > 0 && ctx.r9 < 48) reasons.push('breakout lacks bullish momentum confirmation');
      if(side === 'PUT' && ctx.r9 > 52) reasons.push('breakout lacks bearish momentum confirmation');
    } else if(archetype === 'RSI_REVERSAL'){
      if(ctx.hardOppose) reasons.push('reversal blocked by hard opposite EMA/VWAP structure');
      if(side === 'CALL' && ctx.r9 > 0 && ctx.r9 < 46) reasons.push('reversal has not recovered enough momentum');
      if(side === 'PUT' && ctx.r9 > 54) reasons.push('reversal has not rolled over enough momentum');
    } else if(archetype === 'RSI_P1' || archetype === 'RSI_P2'){
      if(ctx.hardOppose) reasons.push('RSI setup blocked by hard opposite EMA/VWAP structure');
      if(ctx.softOppose && !(ctx.emaAligned || ctx.vwapAligned)) reasons.push('RSI setup lacks directional structure support');
    }

    var substitutionRisk = null;
    if(archetype === 'RSI_REVERSAL' || archetype === 'RSI_P1' || archetype === 'RSI_P2'){
      substitutionRisk = evaluateSetupSubstitutionRisk(side, signal, setupType, setupQuality, optionPremium);
      if(shouldVetoReversalAfterContinuationReject(substitutionRisk)){
        reasons.push('reversal substitution veto - ' + substitutionRisk.reasons.join(' | '));
        emitReversalSubstitutionLog('REVERSAL_SUBSTITUTION_VETO', side, setupType, substitutionRisk.reasons.join(' | '), 'warn');
      } else if(substitutionRisk.continuationRejected && substitutionRisk.resumeRejected && passesReversalIndependenceCheck(substitutionRisk)){
        emitReversalSubstitutionLog('REVERSAL_INDEPENDENCE_PASS', side, setupType,
          'reclaimed anchor | premium ' + substitutionRisk.premium.toFixed(0) + ' | gap ' + substitutionRisk.anchorDistancePct.toFixed(3) + '%', 'fno');
      }
    }

    return {
      pass: reasons.length === 0,
      category:'SETUP_FAMILY_COHERENCE',
      archetype:archetype,
      reason: reasons.join(' | '),
      coherence: ctx,
      substitutionRisk: substitutionRisk
    };
  }

  global.getSetupArchetype = getSetupArchetype;
  global.evaluateSetupSubstitutionRisk = evaluateSetupSubstitutionRisk;
  global.passesReversalIndependenceCheck = passesReversalIndependenceCheck;
  global.shouldVetoReversalAfterContinuationReject = shouldVetoReversalAfterContinuationReject;
  global.evaluateSetupFamilyCoherence = evaluateSetupFamilyCoherence;
})(window);
