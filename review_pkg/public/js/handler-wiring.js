// v67: handler-wiring.js — replaces inline onclick/onchange handlers from index.html
// All handlers are wired here via data-action attributes so 'unsafe-inline' can
// be removed from script-src CSP. Runs after DOMContentLoaded to ensure target
// functions (defined in ui.js / engine.js) are available.
(function(){
  'use strict';

  function $(s, root){ return (root||document).querySelector(s); }
  function $$(s, root){ return Array.prototype.slice.call((root||document).querySelectorAll(s)); }

  // Lookup table: action name → handler. All handlers receive (event, element).
  var clickActions = {
    fetchPrice:           function(){ if (typeof fetchPrice==='function') fetchPrice(); },
    doLogout:             function(){ if (typeof doLogout==='function') doLogout(); },
    toggleEng:            function(){ if (typeof toggleEng==='function') toggleEng(); },
    panelAction:          function(){ if (typeof panelAction==='function') panelAction(); },
    panelExport:          function(){ if (typeof panelExport==='function') panelExport(); },
    clearJournal:         function(){ if (typeof clearJournal==='function') clearJournal(); },
    toggleAutoIdx:        function(){ if (typeof toggleAutoIdx==='function') toggleAutoIdx(); },
    startTestingLab:      function(){ if (typeof startTestingLab==='function') startTestingLab(); },
    resetTestingLab:      function(){ if (typeof resetTestingLab==='function') resetTestingLab(); },
    applyTestingLabOptimizer: function(){ if (typeof applyTestingLabOptimizer==='function') applyTestingLabOptimizer(); },
    btRunBacktest:        function(){ if (typeof btRunBacktest==='function') btRunBacktest(); },
    btRunBatch:           function(){ if (typeof btRunBatch==='function') btRunBatch(); },
    btPauseResume:        function(){ if (typeof btPauseResume==='function') btPauseResume(); },
    btExportCSV:          function(){ if (typeof btExportCSV==='function') btExportCSV(); },
    btClearAllCache:      function(){
      if (typeof btClearCache !== 'function') return;
      var sel = document.getElementById('bt-index-sel');
      btClearCache(sel ? sel.value : undefined);
    },
    btSelectCachedDate:   function(e, el){ if (typeof btSelectDate==='function') btSelectDate(el.getAttribute('data-arg')); },
    btClearCachedDate:    function(e, el){ if (typeof btClearCache==='function') btClearCache(el.getAttribute('data-idx'), el.getAttribute('data-arg')); },

    // arg-bearing
    switchMode:           function(e, el){ if (typeof switchMode==='function') switchMode(el.getAttribute('data-arg')); },
    pickStock:            function(e, el){ if (typeof pickStock==='function') pickStock(el, el.getAttribute('data-sym')); },
    pickIndex:            function(e, el){ if (typeof pickIndex==='function') pickIndex(el, el.getAttribute('data-idx')); },
    togS:                 function(e, el){ if (typeof togS==='function') togS(el, el.getAttribute('data-key')); },
    toggleSection:        function(e, el){ if (typeof toggleSection==='function') toggleSection(el.getAttribute('data-target') || el.getAttribute('data-arg')); },
    setSLType:            function(e, el){ if (typeof setSLType==='function') setSLType(el.getAttribute('data-arg')); },
    setVwapMode:          function(e, el){ if (typeof setVwapMode==='function') setVwapMode(el.getAttribute('data-arg')); },
    switchBTab:           function(e, el){ if (typeof switchBTab==='function') switchBTab(el.getAttribute('data-arg')); },
    switchJTab:           function(e, el){ if (typeof switchJTab==='function') switchJTab(el.getAttribute('data-arg')); },
    manOrd:               function(e, el){ if (typeof manOrd==='function') manOrd(el.getAttribute('data-arg')); },

    // The complex async inline from line 292 (force-refresh option symbols)
    refreshSymbols:       async function(){
      try {
        if (typeof S === 'undefined' || !S.index || !S.fnoStrike) return;
        if (typeof resolveOptionTradingSymbols !== 'function') return;
        await resolveOptionTradingSymbols(S.index, S.fnoStrike, true);
        if (typeof addLog === 'function') addLog('fno', '🔄 Symbols force-refreshed');
      } catch(e) {
        if (typeof addLog === 'function') addLog('warn', '⚠ Symbol refresh failed: ' + (e && e.message));
      }
    }
  };

  var changeActions = {
    manPickStock:         function(e, el){ if (typeof manPickStock==='function') manPickStock(el.value); },
    btOnIndexChange:      function(e, el){ if (typeof btOnIndexChange==='function') btOnIndexChange(); },
    motToggleLimit:       function(e, el){
      var mpg = document.getElementById('mpg');
      if (mpg) mpg.style.display = el.value === 'LIMIT' ? 'block' : 'none';
    }
  };

  var inputActions = {
    btSpeedChange:        function(e, el){ if (typeof btSpeedChange==='function') btSpeedChange(el.value); }
  };

  function wire(){
    var missing = [];
    $$('[data-action]').forEach(function(el){
      var name = el.getAttribute('data-action');
      var fn = clickActions[name];
      if (fn) el.addEventListener('click', function(ev){ fn(ev, el); });
      else missing.push('action:' + name);
    });
    $$('[data-change]').forEach(function(el){
      var name = el.getAttribute('data-change');
      var fn = changeActions[name];
      if (fn) el.addEventListener('change', function(ev){ fn(ev, el); });
      else missing.push('change:' + name);
    });
    $$('[data-input]').forEach(function(el){
      var name = el.getAttribute('data-input');
      var fn = inputActions[name];
      if (fn) el.addEventListener('input', function(ev){ fn(ev, el); });
      else missing.push('input:' + name);
    });
    if (missing.length) {
      console.warn('[WIRING] Unregistered handlers:', missing.join(', '));
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wire);
  } else {
    wire();
  }
})();
