(function(){
  function nowMs(){ return Date.now(); }

  function getExitSetupProfile(pos){
    pos = pos || {};
    var fam = String(pos.setupFamily || (typeof getSetupFamilyName === 'function' ? getSetupFamilyName(pos.setupType || '') : '') || '').toUpperCase();
    if(fam === 'TREND_CONT'){
      return {
        family:'TREND_CONT',
        graceMs:15000,
        earlyValidationMs:45000,
        proofPremiumR:0.55,
        proofIndexR:0.40,
        monetizableProofR:0.45,
        monetizableProtectR:0.60,
        monetizableCostMult:0.85,
        protectCostMult:1.00,
        protectAfterProofMs:12000,
        protectMinHoldMs:30000,
        earlyPersistence:2,
        invalidationPersistence:2,
        fadeMinAgeMs:25000,
        fadeRetracePct:0.45,
        requireStructureForProof:true
      };
    }
    if(fam === 'BB_BREAKOUT'){
      return {
        family:'BB_BREAKOUT',
        graceMs:12000,
        earlyValidationMs:35000,
        proofPremiumR:0.45,
        proofIndexR:0.35,
        monetizableProofR:0.55,
        monetizableProtectR:0.70,
        monetizableCostMult:1.05,
        protectCostMult:1.20,
        protectAfterProofMs:10000,
        protectMinHoldMs:24000,
        earlyPersistence:2,
        invalidationPersistence:2,
        fadeMinAgeMs:18000,
        fadeRetracePct:0.40,
        requireStructureForProof:true
      };
    }
    return {
      family:'RSI_REVERSAL',
      graceMs:10000,
      earlyValidationMs:30000,
      proofPremiumR:0.40,
      proofIndexR:0.30,
      monetizableProofR:0.60,
      monetizableProtectR:0.75,
      monetizableCostMult:1.15,
      protectCostMult:1.35,
      protectAfterProofMs:8000,
      protectMinHoldMs:18000,
      earlyPersistence:2,
      invalidationPersistence:2,
      fadeMinAgeMs:15000,
      fadeRetracePct:0.35,
      requireStructureForProof:false
    };
  }

  function initializeExitEngineState(pos){
    if(!pos) return;
    var created = nowMs();
    var profile = getExitSetupProfile(pos);
    pos.exitState = 'ENTRY_GRACE';
    pos.exitStateSince = created;
    pos.exitProfile = profile;
    pos.exitEngine = {
      createdAt: created,
      graceEndsAt: created + profile.graceMs,
      earlyValidationEndsAt: created + profile.graceMs + profile.earlyValidationMs,
      directionalProofAt: 0,
      monetizableProofAt: 0,
      proofAt: 0,
      protectedAt: 0,
      runnerAt: 0,
      counters: {
        earlyAdverse: 0,
        structureBroken: 0,
        noRepair: 0,
        invalidation: 0,
        fade: 0
      },
      lastReason: '',
      lastDecisionAt: 0
    };
  }

  function getOpenPositionPremiumSafe(pos){
    if(typeof getOpenPositionPremium === 'function') return +getOpenPositionPremium();
    if(!pos) return 0;
    return +(pos.type === 'CALL' ? (S.fnoCeLtp || 0) : (S.fnoPeLtp || 0));
  }

  function getSpreadPctSafe(pos, premium){
    if(!pos) return 0;
    var bid = pos.type === 'CALL' ? (S.fnoCeBid || 0) : (S.fnoPeBid || 0);
    var ask = pos.type === 'CALL' ? (S.fnoCeAsk || 0) : (S.fnoPeAsk || 0);
    if(typeof getSpreadPct === 'function') return +(getSpreadPct(bid, ask, premium) || 0);
    var mid = (bid > 0 && ask > 0) ? ((bid + ask) / 2) : premium;
    return (bid > 0 && ask > 0 && mid > 0) ? +(((ask - bid) / mid) * 100).toFixed(2) : 0;
  }

  function buildExitContext(pos){
    if(!pos) return null;
    var premium = getOpenPositionPremiumSafe(pos);
    var entryPrem = +(pos.entryPrice || 0);
    var riskPrem = +(pos.riskPremiumPts || 0);
    var riskIdx = +(pos.riskIndexPts || 0);
    var heldMs = nowMs() - +(pos.entryTimestamp || pos.entryTime || nowMs());
    var closes = S.candles ? S.candles.map(function(c){ return c.c; }) : [];
    var ema9v = closes.length >= 9 && typeof ema === 'function' ? ema(closes, 9) : null;
    var ema20v = closes.length >= 20 && typeof ema === 'function' ? ema(closes, 20) : null;
    var vwapV = typeof getIntradayVwap === 'function' ? getIntradayVwap() : null;
    if(vwapV == null && typeof rebuildIntradayVwap === 'function') vwapV = rebuildIntradayVwap(S.candles);
    var side = pos.type || '';
    var idxMove = 0;
    if(pos.entryIndex > 0 && S.ltp > 0){
      idxMove = side === 'CALL' ? (S.ltp - pos.entryIndex) : (pos.entryIndex - S.ltp);
    }
    var premiumMove = premium - entryPrem;
    var premiumR = riskPrem > 0 ? (premiumMove / riskPrem) : 0;
    var indexR = riskIdx > 0 ? (idxMove / riskIdx) : 0;
    var peakPremium = Math.max(+(pos._proofPeakPremium || 0), premium, entryPrem);
    var retracePct = peakPremium > entryPrem ? ((peakPremium - premium) / Math.max(peakPremium - entryPrem, 0.0001)) : 0;
    var structure = getExitStructureState(pos, { ema9: ema9v, ema20: ema20v, vwap: vwapV });
    var ctx = {
      pos: pos,
      state: pos.exitState || 'ENTRY_GRACE',
      profile: pos.exitProfile || getExitSetupProfile(pos),
      now: nowMs(),
      heldMs: heldMs,
      premium: premium,
      entryPrem: entryPrem,
      premiumMove: premiumMove,
      premiumR: premiumR,
      indexR: indexR,
      riskPrem: riskPrem,
      riskIdx: riskIdx,
      spreadPct: getSpreadPctSafe(pos, premium),
      ema9: ema9v,
      ema20: ema20v,
      vwap: vwapV,
      structure: structure,
      peakPremium: peakPremium,
      proofAgeMs: pos._provedAt ? (nowMs() - pos._provedAt) : 0,
      directionalProofAgeMs: pos._directionalProvedAt ? (nowMs() - pos._directionalProvedAt) : 0,
      retracePct: retracePct,
      currentIndex: +(S.ltp || 0),
      entryIndex: +(pos.entryIndex || 0)
    };
    ctx.proofMaturity = {
      directional: evaluateDirectionalProof(pos, ctx, ctx.profile),
      monetizable: null
    };
    ctx.proofMaturity.monetizable = evaluateMonetizableProof(pos, ctx, ctx.profile, ctx.proofMaturity.directional);
    return ctx;
  }

  function getExitStructureState(pos, raw){
    var fam = String(pos.setupFamily || '').toUpperCase();
    var side = pos.type || '';
    var aboveVwap = raw.vwap != null ? (S.ltp > raw.vwap) : null;
    var belowVwap = raw.vwap != null ? (S.ltp < raw.vwap) : null;
    var emaAligned = (raw.ema9 != null && raw.ema20 != null)
      ? (side === 'CALL' ? raw.ema9 > raw.ema20 : raw.ema9 < raw.ema20)
      : null;
    var structureHeld = false;
    var structureBroken = false;
    var repair = false;

    if(fam === 'TREND_CONT'){
      structureHeld = side === 'CALL'
        ? ((aboveVwap !== false) && (emaAligned !== false))
        : ((belowVwap !== false) && (emaAligned !== false));
      structureBroken = side === 'CALL'
        ? ((aboveVwap === false) || (emaAligned === false))
        : ((belowVwap === false) || (emaAligned === false));
      repair = side === 'CALL'
        ? ((aboveVwap === true) || (emaAligned === true))
        : ((belowVwap === true) || (emaAligned === true));
    } else if(fam === 'BB_BREAKOUT'){
      var bbMid = (typeof S.bbBasis === 'number' && S.bbBasis > 0) ? S.bbBasis : raw.vwap;
      var outside = bbMid != null
        ? (side === 'CALL' ? S.ltp >= bbMid : S.ltp <= bbMid)
        : (emaAligned !== false);
      structureHeld = !!outside && (emaAligned !== false);
      structureBroken = !outside || (emaAligned === false);
      repair = !!outside;
    } else {
      var reversalHeld = side === 'CALL'
        ? ((aboveVwap !== false) || (emaAligned === true))
        : ((belowVwap !== false) || (emaAligned === true));
      structureHeld = reversalHeld;
      structureBroken = !reversalHeld;
      repair = reversalHeld;
    }

    return {
      held: !!structureHeld,
      broken: !!structureBroken,
      repair: !!repair,
      emaAligned: emaAligned,
      aboveVwap: aboveVwap,
      belowVwap: belowVwap
    };
  }

  function setExitState(pos, nextState, logText){
    if(!pos) return;
    if(pos.exitState === nextState) return;
    pos.exitState = nextState;
    pos.exitStateSince = nowMs();
    pos._exitState = nextState;
    if(logText && typeof addLog === 'function') addLog('profit', logText);
  }

  function emitProofMaturityLog(label, pos, detail, bucket){
    if(typeof addLog !== 'function' || !pos) return;
    var candleKey = S && S.candles ? S.candles.length : 0;
    var key = [label, String(pos.setupType || ''), String(pos.type || ''), candleKey].join('|');
    if(pos._proofMaturityLogKey === key) return;
    pos._proofMaturityLogKey = key;
    addLog(bucket || 'profit', label + ' [' + (pos.type || '?') + '] ' + (pos.setupType || 'UNKNOWN') + ' | ' + detail);
  }


  function estimateOpenTradeCost(pos, ctx){
    if(!pos || !ctx) return 0;
    try{
      if(typeof getFnoCfg !== 'function' || typeof estimateTradeCost !== 'function') return 0;
      var cfg = getFnoCfg();
      var premium = +(pos.entryPrice || ctx.entryPrem || 0);
      var qty = +(pos.qty || pos.remainQty || 0);
      var lotSize = +(cfg.lotSize || (typeof getFnoLotUnit === 'function' ? getFnoLotUnit() : qty) || qty || 1);
      var lots = Math.max(1, Math.round(qty / Math.max(lotSize, 1)));
      var volRatio = (S && S._rsiSnapshot && S._rsiSnapshot.volRatio != null) ? +(S._rsiSnapshot.volRatio || 0) : null;
      var slipPct = typeof estimateSlippagePct === 'function' ? estimateSlippagePct(ctx.spreadPct || 0, premium, volRatio, cfg) : 0;
      var costObj = estimateTradeCost({ lots:lots, lotSize:lotSize, premium:premium, spreadPct:(ctx.spreadPct||0), slippagePct:(slipPct||0) }, cfg);
      return +(costObj && costObj.roundTripCost || 0);
    }catch(_e){
      return 0;
    }
  }

  function evaluateDirectionalProof(pos, ctx, profile){
    if(!pos || !ctx || !profile) return { pass:false, proofBy:'', reason:'missing context' };
    var proofBy = '';
    if(ctx.premiumR >= profile.proofPremiumR) proofBy = 'PREMIUM_R';
    else if(ctx.indexR >= profile.proofIndexR) proofBy = 'INDEX_R';
    var structureOk = !profile.requireStructureForProof || (ctx.structure && ctx.structure.held);
    return {
      pass: !!(proofBy && structureOk),
      proofBy: proofBy,
      structureOk: structureOk,
      reason: !proofBy ? 'directional thresholds not met' : (!structureOk ? 'structure not held for directional proof' : '')
    };
  }

  function evaluateMonetizableProof(pos, ctx, profile, directionalProof){
    directionalProof = directionalProof || evaluateDirectionalProof(pos, ctx, profile);
    var grossPnl = ((ctx.premium - (pos.entryPrice || 0)) * (pos.remainQty || pos.qty || 0));
    var cost = estimateOpenTradeCost(pos, ctx);
    var costFloor = cost <= 0 ? 0 : (cost * (profile.monetizableCostMult || 1));
    var protectFloor = cost <= 0 ? 0 : (cost * (profile.protectCostMult || 1.1));
    var proofROk = Math.max(ctx.premiumR || 0, ctx.indexR || 0) >= (profile.monetizableProofR || profile.proofPremiumR || 0);
    var protectROk = Math.max(ctx.premiumR || 0, ctx.indexR || 0) >= (profile.monetizableProtectR || profile.monetizableProofR || 0);
    var costOk = cost <= 0 ? grossPnl > 0 : grossPnl >= costFloor;
    var protectCostOk = cost <= 0 ? grossPnl > 0 : grossPnl >= protectFloor;
    return {
      pass: !!(directionalProof.pass && proofROk && costOk && ctx.structure && ctx.structure.held),
      protectReady: !!(directionalProof.pass && protectROk && protectCostOk && ctx.structure && ctx.structure.held),
      grossPnl: grossPnl,
      cost: cost,
      requiredGross: costFloor,
      requiredProtectGross: protectFloor,
      proofROk: proofROk,
      protectROk: protectROk,
      costOk: costOk,
      protectCostOk: protectCostOk
    };
  }

  function canTransitionToProved(pos, ctx, profile){
    var directional = (ctx && ctx.proofMaturity && ctx.proofMaturity.directional) || evaluateDirectionalProof(pos, ctx, profile);
    var monetizable = (ctx && ctx.proofMaturity && ctx.proofMaturity.monetizable) || evaluateMonetizableProof(pos, ctx, profile, directional);
    return {
      pass: !!(directional.pass && monetizable.pass),
      directional: directional,
      monetizable: monetizable
    };
  }

  function canTransitionToProtected(pos, ctx, profile){
    var maturity = canTransitionToProved(pos, ctx, profile);
    var protectAgeOk = pos._provedAt && (ctx.now - pos._provedAt >= profile.protectAfterProofMs);
    var holdAgeOk = ctx.heldMs >= profile.protectMinHoldMs;
    return {
      pass: !!(maturity.pass && maturity.monetizable.protectReady && (protectAgeOk || holdAgeOk)),
      directional: maturity.directional,
      monetizable: maturity.monetizable,
      protectAgeOk: protectAgeOk,
      holdAgeOk: holdAgeOk
    };
  }

  function syncCompatFlags(pos, ctx){
    if(!pos) return;
    pos._provedTrade = ['PROVED','PROTECTED','RUNNER'].indexOf(pos.exitState) >= 0;
    pos._protectedTrade = ['PROTECTED','RUNNER'].indexOf(pos.exitState) >= 0;
    pos._runnerMode = pos.exitState === 'RUNNER' || !!pos._runnerMode;
    if(pos._provedTrade && !pos._provedAt) pos._provedAt = ctx.now;
    if(pos._protectedTrade && !pos._protectedAt) pos._protectedAt = ctx.now;
  }

  function syncExitEngineLifecycle(pos){
    if(!pos || !pos.exitEngine) initializeExitEngineState(pos);
    var ctx = buildExitContext(pos);
    if(!ctx) return null;
    var profile = ctx.profile;

    if(ctx.premium > 0){
      if(!pos._proofPeakPremium || ctx.premium > pos._proofPeakPremium) pos._proofPeakPremium = ctx.premium;
      if(!pos._proofPeakIndex || (pos.type === 'CALL' ? (S.ltp > pos._proofPeakIndex) : (S.ltp < pos._proofPeakIndex))) {
        pos._proofPeakIndex = S.ltp;
      }
    }

    if(pos.exitState === 'ENTRY_GRACE' && ctx.now >= pos.exitEngine.graceEndsAt){
      setExitState(pos, 'EARLY_VALIDATION', '🧭 EXIT STATE → EARLY_VALIDATION');
    }

    var proofTransition = canTransitionToProved(pos, ctx, profile);
    if(proofTransition.directional.pass){
      pos._directionalProvedBy = proofTransition.directional.proofBy;
      pos._directionalProvedAt = pos._directionalProvedAt || ctx.now;
      pos.exitEngine.directionalProofAt = pos._directionalProvedAt;
      if(!proofTransition.pass){
        emitProofMaturityLog(
          'DIRECTIONAL_PROOF_ONLY',
          pos,
          (proofTransition.directional.proofBy || 'STRUCTURE') + ' | gross ' + proofTransition.monetizable.grossPnl.toFixed(0) +
            ' vs required ' + proofTransition.monetizable.requiredGross.toFixed(0),
          'warn'
        );
      }
    }
    if(proofTransition.pass && ['ENTRY_GRACE','EARLY_VALIDATION','LIVE_THESIS'].indexOf(pos.exitState) >= 0){
      pos._provedBy = proofTransition.directional.proofBy || 'MONETIZABLE';
      pos._provedAt = pos._provedAt || ctx.now;
      pos.exitEngine.monetizableProofAt = pos._provedAt;
      pos.exitEngine.proofAt = pos._provedAt;
      emitProofMaturityLog(
        'MONETIZABLE_PROOF_CONFIRMED',
        pos,
        (pos._provedBy || 'MONETIZABLE') + ' | gross ' + proofTransition.monetizable.grossPnl.toFixed(0) +
          ' | cost ' + proofTransition.monetizable.cost.toFixed(0),
        'profit'
      );
      setExitState(pos, 'PROVED', 'PROVED | ' + pos._provedBy);
    }

    if(pos.exitState === 'EARLY_VALIDATION' && ctx.now >= pos.exitEngine.earlyValidationEndsAt && !pos._provedTrade){
      setExitState(pos, 'LIVE_THESIS', '🧭 EXIT STATE → LIVE_THESIS');
    }

    var protectedTransition = canTransitionToProtected(pos, ctx, profile);
    if(pos.exitState === 'PROVED' && !protectedTransition.pass){
      emitProofMaturityLog(
        'PROTECTION_BLOCKED_NO_MONETIZABLE_PROOF',
        pos,
        'protectReady=' + (protectedTransition.monetizable.protectReady ? 'Y' : 'N') +
          ' | ageOk=' + (protectedTransition.protectAgeOk ? 'Y' : 'N') +
          ' | holdOk=' + (protectedTransition.holdAgeOk ? 'Y' : 'N'),
        'warn'
      );
    }
    if(pos.exitState === 'PROVED' && protectedTransition.pass){
      pos._protectedBy = pos._provedBy || 'STRUCTURE_HOLD';
      pos._protectedAt = pos._protectedAt || ctx.now;
      pos.exitEngine.protectedAt = pos._protectedAt;
      setExitState(pos, 'PROTECTED', '🛡 EXIT STATE → PROTECTED');
    }

    if(pos.exitState === 'PROTECTED' && (pos.partialDone || pos.trailingActive || pos._runnerMode)){
      pos.exitEngine.runnerAt = pos.exitEngine.runnerAt || ctx.now;
      setExitState(pos, 'RUNNER', '🏃 EXIT STATE → RUNNER');
    }

    syncCompatFlags(pos, ctx);
    return ctx;
  }

  function bumpCounter(pos, key, pass){
    if(!pos || !pos.exitEngine) return 0;
    var c = pos.exitEngine.counters;
    c[key] = pass ? ((c[key] || 0) + 1) : 0;
    return c[key] || 0;
  }

  function evaluateCatastrophicExit(pos, ctx){
    if(!ctx || !ctx.premium || ctx.premium <= 0) return { shouldExit:true, family:'CATASTROPHIC', reason:'CATASTROPHIC — premium feed invalid' };
    var cfg = (typeof getFnoCfg === 'function') ? getFnoCfg() : { maxSpreadPct: 1.5 };
    var catastrophicSpread = ctx.spreadPct >= Math.max(4.0, (cfg.maxSpreadPct || 1.5) * 3.0);
    var deepLoss = ctx.premiumR <= -1.20;
    if(catastrophicSpread && deepLoss){
      return { shouldExit:true, family:'CATASTROPHIC', reason:'CATASTROPHIC — spread shock + deep loss' };
    }
    return null;
  }

  function evaluateEarlyFailure(pos, ctx){
    if(!ctx || ctx.state !== 'EARLY_VALIDATION') return null;
    var profile = ctx.profile;
    var adverse = ctx.premiumR <= -0.45 || ctx.indexR <= -0.35;
    var structureBroken = ctx.structure.broken;
    var noRepair = !ctx.structure.repair && ctx.premium <= ctx.entryPrem;
    var adverseTicks = bumpCounter(pos, 'earlyAdverse', adverse);
    var brokenTicks = bumpCounter(pos, 'structureBroken', structureBroken);
    var noRepairTicks = bumpCounter(pos, 'noRepair', noRepair);
    if(adverseTicks >= profile.earlyPersistence && brokenTicks >= profile.earlyPersistence && noRepairTicks >= profile.earlyPersistence){
      return {
        shouldExit:true,
        family:'EARLY_FAILURE',
        reason:'EARLY_FAILURE — no acceptance after entry grace'
      };
    }
    return null;
  }

  function evaluateThesisInvalidation(pos, ctx){
    if(!ctx || ['LIVE_THESIS','PROVED','PROTECTED'].indexOf(ctx.state) < 0) return null;
    var invalid = ctx.structure.broken && ctx.premiumR <= -0.10;
    var ticks = bumpCounter(pos, 'invalidation', invalid);
    if(ticks >= ctx.profile.invalidationPersistence){
      return {
        shouldExit:true,
        family:'THESIS_INVALIDATION',
        reason:'THESIS_INVALIDATION — structure lost and no repair'
      };
    }
    return null;
  }

  function evaluateProtectionExit(pos, ctx){
    if(!ctx || ['PROVED','PROTECTED'].indexOf(ctx.state) < 0) return null;
    if(!pos._provedAt) return null;
    var fadeReady = ctx.proofAgeMs >= ctx.profile.fadeMinAgeMs &&
      ctx.peakPremium > ctx.entryPrem &&
      ctx.retracePct >= ctx.profile.fadeRetracePct &&
      (ctx.structure.broken || ctx.premiumR <= 0.25);
    var ticks = bumpCounter(pos, 'fade', fadeReady);
    if(ticks < 2) return null;
    var lotUnit = (typeof getFnoLotUnit === 'function') ? getFnoLotUnit() : 1;
    var qty = (!pos.partialDone && (pos.remainQty || 0) > lotUnit)
      ? Math.max(lotUnit, Math.floor((pos.remainQty || 0) / 2))
      : 0;
    return {
      shouldExit:true,
      family:'PROTECTION',
      reason:'PROTECTION — post-proof fade and structure weakness',
      qty: qty > 0 ? qty : undefined
    };
  }

  function evaluateRunnerExit(pos, ctx){
    if(!ctx || ctx.state !== 'RUNNER') return null;
    return null;
  }

  function runExitStateMachine(pos){
    if(!pos) return null;
    if(!pos.exitEngine) initializeExitEngineState(pos);
    var ctx = syncExitEngineLifecycle(pos);
    if(!ctx) return null;
    var decision = evaluateCatastrophicExit(pos, ctx);
    if(!decision) decision = evaluateEarlyFailure(pos, ctx);
    if(!decision) decision = evaluateThesisInvalidation(pos, ctx);
    if(!decision) decision = evaluateProtectionExit(pos, ctx);
    if(!decision) decision = evaluateRunnerExit(pos, ctx);
    if(decision){
      pos.exitEngine.lastDecisionAt = ctx.now;
      pos.exitEngine.lastReason = decision.reason;
      decision.state = pos.exitState;
    }
    return decision;
  }

  async function executeExitStateMachineDecision(pos, decision){
    if(!decision || !decision.shouldExit) return false;
    if(typeof addLog === 'function'){
      var bucket = decision.family === 'PROTECTION' ? 'profit' : (decision.family === 'CATASTROPHIC' ? 'err' : 'warn');
      addLog(bucket, '🧠 EXIT ENGINE [' + (decision.state || (pos && pos.exitState) || '--') + '] ' + decision.reason);
    }
    if(typeof exitFnoPosition === 'function'){
      await exitFnoPosition(decision.reason, decision.qty);
      return true;
    }
    return false;
  }

  window.getExitSetupProfile = getExitSetupProfile;
  window.initializeExitEngineState = initializeExitEngineState;
  window.buildExitContext = buildExitContext;
  window.evaluateDirectionalProof = evaluateDirectionalProof;
  window.evaluateMonetizableProof = evaluateMonetizableProof;
  window.canTransitionToProved = canTransitionToProved;
  window.canTransitionToProtected = canTransitionToProtected;
  window.syncExitEngineLifecycle = syncExitEngineLifecycle;
  window.runExitStateMachine = runExitStateMachine;
  window.executeExitStateMachineDecision = executeExitStateMachineDecision;
})();
