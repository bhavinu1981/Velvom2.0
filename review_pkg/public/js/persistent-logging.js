// ═══════════════════════════════════════════════════════════════
// PERSISTENT LOGGING & ANALYSIS
function getISTDateKey(){
  var ist = new Date(Date.now() + 19800000);
  return ist.getUTCFullYear() + '-' + String(ist.getUTCMonth()+1).padStart(2,'0') + '-' + String(ist.getUTCDate()).padStart(2,'0');
}
// Add this to ui.js to save logs and analysis to localStorage
// ═══════════════════════════════════════════════════════════════

(function() {
  'use strict';
  
  // Save logs to localStorage
  var LogPersistence = {
    maxLogs: 1000, // Keep last 1000 logs
    
    saveLog: function(type, message) {
      try {
        // v66: redact anything that looks like a JWT, bearer, or long hex/base64 token
        var safe = String(message == null ? '' : message)
          .replace(/eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}/g, '[JWT_REDACTED]')
          .replace(/Bearer\s+[A-Za-z0-9._\-]{10,}/gi, 'Bearer [REDACTED]')
          .replace(/\b[A-Fa-f0-9]{32,}\b/g, '[HEX_REDACTED]');
        var logs = this.getLogs();
        logs.push({ timestamp: new Date().toISOString(), type: type, message: safe });
        
        // Keep only last maxLogs
        if (logs.length > this.maxLogs) {
          logs = logs.slice(-this.maxLogs);
        }
        
        localStorage.setItem('groww_logs', JSON.stringify(logs));
      } catch (e) {
        console.error('Failed to save log:', e);
      }
    },
    
    getLogs: function() {
      try {
        var saved = localStorage.getItem('groww_logs');
        return saved ? JSON.parse(saved) : [];
      } catch (e) {
        return [];
      }
    },
    
    clearLogs: function() {
      localStorage.removeItem('groww_logs');
    },
    
    exportLogs: function() {
      var logs = this.getLogs();
      var text = logs.map(function(l) {
        return l.timestamp + ' [' + l.type + '] ' + l.message;
      }).join('\n');
      
      var blob = new Blob([text], { type: 'text/plain' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'groww-logs-' + getISTDateKey() + '.txt';
      a.click();
    }
  };
  
  // Save blocked signal analysis daily
  var AnalysisPersistence = {
    saveDailyAnalysis: function(date, analysis) {
      try {
        var key = 'analysis_' + date;
        localStorage.setItem(key, JSON.stringify({
          date: date,
          analysis: analysis,
          saved: new Date().toISOString()
        }));
      } catch (e) {
        console.error('Failed to save analysis:', e);
      }
    },
    
    getDailyAnalysis: function(date) {
      try {
        var key = 'analysis_' + date;
        var saved = localStorage.getItem(key);
        return saved ? JSON.parse(saved) : null;
      } catch (e) {
        return null;
      }
    },
    
    getAllAnalysis: function() {
      var results = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key.startsWith('analysis_')) {
          try {
            var data = JSON.parse(localStorage.getItem(key));
            results.push(data);
          } catch (e) {
            // Skip invalid entries
          }
        }
      }
      return results.sort(function(a, b) {
        return new Date(b.date) - new Date(a.date);
      });
    },
    
    exportAnalysis: function() {
      var all = this.getAllAnalysis();
      var text = JSON.stringify(all, null, 2);
      
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'groww-analysis-history.json';
      a.click();
    }
  };
  
  // Shared redaction function — strips JWTs, bearers, long hex tokens from any string
  function redactSensitive(str) {
    return String(str == null ? '' : str)
      .replace(/eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}/g, '[JWT_REDACTED]')
      .replace(/Bearer\s+[A-Za-z0-9._\-]{10,}/gi, 'Bearer [REDACTED]')
      .replace(/\b[A-Fa-f0-9]{32,}\b/g, '[HEX_REDACTED]');
  }

  // Override addLog to also save to localStorage
  if (typeof window.addLog === 'function') {
    var originalAddLog = window.addLog;
    window.addLog = function(type, message) {
      originalAddLog(type, message);
      LogPersistence.saveLog(type, message);
    };
  }

  // Wrap console.log/warn/error so tokens are never visible in DevTools
  ['log', 'warn', 'error'].forEach(function(level) {
    var orig = console[level];
    console[level] = function() {
      var args = Array.prototype.slice.call(arguments);
      for (var i = 0; i < args.length; i++) {
        if (typeof args[i] === 'string') args[i] = redactSensitive(args[i]);
      }
      return orig.apply(console, args);
    };
  });
  
  // Auto-save analysis at end of day
  if (typeof FourPhaseWarmup !== 'undefined') {
    var originalStopEng = window.stopEng;
    window.stopEng = function() {
      // Save today's analysis
      var today = getISTDateKey();
      var analysis = (typeof FourPhaseWarmup !== 'undefined' && typeof FourPhaseWarmup.analyzeBlockedSignals === 'function') ? FourPhaseWarmup.analyzeBlockedSignals() : { totalBlocked: 0, byType: {} };
      AnalysisPersistence.saveDailyAnalysis(today, analysis);
      
      // Call original
      if (originalStopEng) originalStopEng();
    };
  }
  
  // Export to global scope
  window.LogPersistence = LogPersistence;
  window.AnalysisPersistence = AnalysisPersistence;
  
  console.log('✅ Persistent logging enabled');
  console.log('   - Logs saved to localStorage (last 1000)');
  console.log('   - Analysis saved daily');
  console.log('   - Export with: LogPersistence.exportLogs()');
  console.log('   - Export with: AnalysisPersistence.exportAnalysis()');
  
})();
