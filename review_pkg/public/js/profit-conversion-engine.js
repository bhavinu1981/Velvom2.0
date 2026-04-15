(function(){
  function nowMs(){ return Date.now(); }

  function getConversionProfile(pos){
    pos = pos || {};
    var fam = String(pos.setupFamily || '').toUpperCase();
    if(fam === 'TREND_CONT'){
      return {
        family:'TREND_CONT',
        lockR:0.35,
        protectLockR:0.15,
        conversionPartialR:0.70,
        partialRetracePct:0.38,
        fullExitRetracePct:0.62,
        minProofAgeMs:9000,
        minProtectedAgeMs:6000,
        needBrokenForPartial:false,
        needBrokenForFull:true,
        runnerTightenRetracePct:0.42
      };
    }
    if(fam === 'BB_BREAKOUT'){
      return {
        family:'BB_BREAKOUT',
        lockR:0.30,
        protectLockR:0.12,
        conversionPartialR:0.60,
        partialRetracePct:0.34,
        fullExitRetracePct:0.56,
        minProofAgeMs:7000,
        minProtectedAgeMs:5000,
        needBrokenForPartial:false,
        needBrokenForFull:true,
        runnerTightenRetracePct:0.38
      };
    }
    return {
      family:'RSI_REVERSAL',
      lockR:0.25,
      protectLockR:0.10,
      conversionPartialR:0.50,
      partialRetracePct:0.30,
      fullExitRetracePct:0.50,
      minProofAgeMs:5000,
      minProtectedAgeMs:4000,
      needBrokenForPartial:false,
      needBrokenForFull:false,
      runnerTightenRetracePct:0.34
    };
  }

  function initializeProfitConversionState(pos){
    if(!pos) return;
    pos.profitConversion = {
      createdAt: nowMs(),
      profile: getConversionProfile(pos),
      lastActionAt: 0,
      partialFired: false,
      lockArmed: false,
      lockMoved: false,
      runnerTightened: false,
      lockIndex: 0,
      proofPeakPremium: +(pos.entryPrice || 0),
      proofPeakR: 0,
      proofPeakIndex: +(pos.entryIndex || 0)
    };
  }

  function getLotUnit(){
    return (typeof getFnoLotUnit === 'function') ? getFnoLotUnit() : 1;
  }

  function getScaleQty(pos){
    if(!pos) return 0;
    if(typeof getSafeScaleOutQty === 'function'){
      return getSafeScaleOutQty(pos.remainQty || 0, (pos.positionIntel && pos.positionIntel.profile) || 'BALANCED');
    }
    var lotUnit = getLotUnit();
    var remain = pos.remainQty || 0;
    if(remain < lotUnit * 2) return 0;
    return Math.max(lotUnit, Math.floor(remain / 2));
  }

  function buildProfitConversionContext(pos){
    if(!pos) return null;
    if(!pos.profitConversion) initializeProfitConversionState(pos);
    var exitCtx = (typeof buildExitContext === 'function') ? buildExitContext(pos) : null;
    if(!exitCtx) return null;
    var pc = pos.profitConversion;
    var profile = pc.profile || getConversionProfile(pos);
    if(exitCtx.premium > pc.proofPeakPremium){
      pc.proofPeakPremium = exitCtx.premium;
    }
    if(exitCtx.premiumR > pc.proofPeakR){
      pc.proofPeakR = exitCtx.premiumR;
    }
    if(pos.type === 'CALL'){
      if((exitCtx.currentIndex || 0) > (pc.proofPeakIndex || pos.entryIndex || 0)) pc.proofPeakIndex = exitCtx.currentIndex || 0;
    } else {
      if((pc.proofPeakIndex || pos.entryIndex || 0) === 0 || ((exitCtx.currentIndex || 0) < (pc.proofPeakIndex || pos.entryIndex || 0))) pc.proofPeakIndex = exitCtx.currentIndex || 0;
    }

    var grossPnl = ((exitCtx.premium - (pos.entryPrice || 0)) * (pos.remainQty || 0));
    var hasPositiveOpen = grossPnl > 0;
    var proofMaturity = exitCtx.proofMaturity || { directional:null, monetizable:null };
    return {
      pos: pos,
      pc: pc,
      profile: profile,
      state: pos.exitState || '',
      premium: exitCtx.premium,
      premiumR: exitCtx.premiumR,
      peakR: pc.proofPeakR || Math.max(exitCtx.premiumR, 0),
      retracePct: exitCtx.retracePct || 0,
      proofAgeMs: exitCtx.proofAgeMs || 0,
      heldMs: exitCtx.heldMs || 0,
      structure: exitCtx.structure,
      entryIndex: pos.entryIndex || 0,
      currentIndex: exitCtx.currentIndex || 0,
      riskIdx: pos.riskIndexPts || 0,
      lotUnit: getLotUnit(),
      scaleQty: getScaleQty(pos),
      hasPositiveOpen: hasPositiveOpen,
      grossPnl: grossPnl,
      proofMaturity: proofMaturity,
      hasDirectionalProof: !!(proofMaturity.directional && proofMaturity.directional.pass),
      hasMonetizableProof: !!(proofMaturity.monetizable && proofMaturity.monetizable.pass),
      protectReady: !!(proofMaturity.monetizable && proofMaturity.monetizable.protectReady),
      isProved: ['PROVED','PROTECTED','RUNNER'].indexOf(pos.exitState) >= 0,
      isProtected: ['PROTECTED','RUNNER'].indexOf(pos.exitState) >= 0,
      isRunner: pos.exitState === 'RUNNER' || !!pos._runnerMode
    };
  }

  function getNoLossIndex(pos){
    if(!pos || !(pos.entryIndex > 0)) return 0;
    var buffer = +(pos.entryIndex * 0.0002).toFixed(2);
    return pos.type === 'CALL'
      ? +(pos.entryIndex - buffer).toFixed(2)
      : +(pos.entryIndex + buffer).toFixed(2);
  }

  function getProfitLockIndex(pos, ctx){
    if(!pos || !(pos.entryIndex > 0) || !(pos.riskIndexPts > 0)) return 0;
    var lockR = ctx.isProtected ? ctx.profile.protectLockR : 0;
    if(ctx.peakR >= ctx.profile.lockR){
      lockR = Math.max(lockR, ctx.profile.protectLockR);
    }
    if(lockR <= 0) return getNoLossIndex(pos);
    var pts = +(pos.riskIndexPts * lockR).toFixed(2);
    return pos.type === 'CALL'
      ? +(pos.entryIndex + pts).toFixed(2)
      : +(pos.entryIndex - pts).toFixed(2);
  }

  function canImproveIndexSL(pos, newSL){
    if(!pos || !(newSL > 0) || !(S && S.fnoIndexSL > 0)) return false;
    return pos.type === 'CALL' ? (newSL > S.fnoIndexSL) : (newSL < S.fnoIndexSL);
  }

  function maybeArmProfitLock(pos, ctx){
    if(!ctx || !ctx.isProved || !ctx.hasPositiveOpen || !ctx.hasMonetizableProof) return null;
    var trigger = ctx.isProtected || ctx.peakR >= ctx.profile.lockR || ctx.premiumR >= ctx.profile.lockR;
    if(!trigger) return null;
    var targetSL = ctx.isProtected ? getProfitLockIndex(pos, ctx) : getNoLossIndex(pos);
    if(!(targetSL > 0) || !canImproveIndexSL(pos, targetSL)) return null;
    return {
      shouldAct:true,
      family:'LOCK',
      action:'MOVE_SL',
      newIndexSL: targetSL,
      reason: ctx.isProtected
        ? 'PROFIT CONVERSION — protected trade lock armed'
        : 'PROFIT CONVERSION — no-loss lock armed after proof'
    };
  }

  function evaluateProofPartial(pos, ctx){
    if(!ctx || !ctx.isProved || ctx.isRunner || !ctx.hasMonetizableProof) return null;
    if(ctx.pc.partialFired || pos.partialDone) return null;
    if(ctx.scaleQty < ctx.lotUnit) return null;
    if(ctx.proofAgeMs < ctx.profile.minProofAgeMs) return null;
    if(ctx.peakR < ctx.profile.conversionPartialR) return null;
    if(ctx.retracePct < ctx.profile.partialRetracePct) return null;
    if(ctx.profile.needBrokenForPartial && !ctx.structure.broken) return null;
    if(!ctx.hasPositiveOpen && ctx.premiumR < 0.15) return null;
    return {
      shouldAct:true,
      family:'PARTIAL_CONVERSION',
      action:'PARTIAL_EXIT',
      qty: ctx.scaleQty,
      reason:'PROFIT CONVERSION — proof retrace monetization'
    };
  }

  function evaluateProtectedFullExit(pos, ctx){
    if(!ctx || !ctx.isProtected || !ctx.protectReady) return null;
    if(ctx.proofAgeMs < (ctx.profile.minProofAgeMs + ctx.profile.minProtectedAgeMs)) return null;
    if(ctx.peakR < Math.max(ctx.profile.conversionPartialR, 0.55)) return null;
    if(ctx.retracePct < ctx.profile.fullExitRetracePct) return null;
    if(ctx.profile.needBrokenForFull && !ctx.structure.broken) return null;
    if(!ctx.hasPositiveOpen && ctx.premiumR < 0.05) return null;
    return {
      shouldAct:true,
      family:'FULL_CONVERSION',
      action:'FULL_EXIT',
      reason:'PROFIT CONVERSION — protected winner lost follow-through'
    };
  }

  function evaluateRunnerTighten(pos, ctx){
    if(!ctx || !ctx.isRunner || !pos.trailingActive || ctx.pc.runnerTightened) return null;
    if(ctx.retracePct < ctx.profile.runnerTightenRetracePct) return null;
    var targetSL = getProfitLockIndex(pos, ctx);
    if(!(targetSL > 0) || !canImproveIndexSL(pos, targetSL)) return null;
    return {
      shouldAct:true,
      family:'RUNNER_TIGHTEN',
      action:'MOVE_SL',
      newIndexSL: targetSL,
      reason:'PROFIT CONVERSION — runner trail tightened after retrace'
    };
  }

  function runProfitConversionEngine(pos){
    if(!pos) return null;
    if(!pos.profitConversion) initializeProfitConversionState(pos);
    var ctx = buildProfitConversionContext(pos);
    if(!ctx) return null;
    var decision = maybeArmProfitLock(pos, ctx)
      || evaluateProofPartial(pos, ctx)
      || evaluateProtectedFullExit(pos, ctx)
      || evaluateRunnerTighten(pos, ctx);
    if(decision){
      decision.state = pos.exitState || '';
      decision.ctx = ctx;
    }
    return decision;
  }

  async function executeProfitConversionDecision(pos, decision){
    if(!pos || !decision || !decision.shouldAct) return false;
    if(!pos.profitConversion) initializeProfitConversionState(pos);
    var pc = pos.profitConversion;
    pc.lastActionAt = nowMs();

    if(decision.action === 'MOVE_SL'){
      S.fnoIndexSL = +decision.newIndexSL.toFixed(2);
      pos.beSLShifted = true;
      pc.lockArmed = true;
      pc.lockMoved = true;
      pc.lockIndex = S.fnoIndexSL;
      if(decision.family === 'RUNNER_TIGHTEN') pc.runnerTightened = true;
      if(typeof addLog === 'function') addLog('profit', '🔒 ' + decision.reason + ' | Index SL → ₹' + S.fnoIndexSL.toFixed(0));
      return false;
    }

    if(decision.action === 'PARTIAL_EXIT'){
      pc.partialFired = true;
      if(typeof addLog === 'function') addLog('profit', '💰 ' + decision.reason + ' | Qty ' + decision.qty);
      if(typeof exitFnoPosition === 'function'){
        await exitFnoPosition(decision.reason, decision.qty);
        return true;
      }
      return false;
    }

    if(decision.action === 'FULL_EXIT'){
      if(typeof addLog === 'function') addLog('profit', '🏁 ' + decision.reason);
      if(typeof exitFnoPosition === 'function'){
        await exitFnoPosition(decision.reason);
        return true;
      }
      return false;
    }

    return false;
  }

  window.getProfitConversionProfile = getConversionProfile;
  window.initializeProfitConversionState = initializeProfitConversionState;
  window.buildProfitConversionContext = buildProfitConversionContext;
  window.runProfitConversionEngine = runProfitConversionEngine;
  window.executeProfitConversionDecision = executeProfitConversionDecision;
})();
