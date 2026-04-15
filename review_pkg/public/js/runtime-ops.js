
(function(){
  async function safeFetch(url, init){
    try {
      const res = await fetch(url, Object.assign({ credentials: 'same-origin' }, init || {}));
      return res;
    } catch (_) {
      return null;
    }
  }

  async function postEvent(evt){
    return safeFetch('/ops/events', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify(evt || {})
    });
  }

  async function heartbeat(){
    if (!window.S) return;
    const s = window.S || {};
    return postEvent({
      type:'HEARTBEAT',
      source:'ui',
      mode: s.isDemo ? 'SIM' : 'LIVE',
      payload:{
        index: s.index || '',
        ltp: s.ltp || 0,
        dayType: s.dayType || '',
        positionOpen: !!s.fnoPos,
        entrySide: s.fnoPos && s.fnoPos.type || '',
        feedHealthy: !!(s.ltp && s.ltp > 0),
      }
    });
  }

  window.RuntimeOps = { postEvent, heartbeat };
  setInterval(function(){ heartbeat(); }, 15000);
})();
