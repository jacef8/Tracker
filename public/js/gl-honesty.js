/* Shared live-map honesty helpers. The page also defines these on window so
   existing inline code and the extract-from-index tests keep working if this
   file has not loaded yet. */
(function (w) {
  w._positionTs = w._positionTs || function (data) {
    if (!data) return 0;
    if (typeof data.fixTs === 'number' && data.fixTs > 0) return data.fixTs;
    return data.ts || 0;
  };
  w._STALE_CUTOFFS = w._STALE_CUTOFFS || [
    { k: '6h', ms: 6 * 3600 * 1000, label: '6 hours', short: '6h' },
    { k: '12h', ms: 12 * 3600 * 1000, label: '12 hours', short: '12h' },
    { k: '24h', ms: 24 * 3600 * 1000, label: '24 hours', short: '24h' },
    { k: '72h', ms: 72 * 3600 * 1000, label: '72 hours', short: '72h' },
    { k: '7d', ms: 7 * 86400 * 1000, label: '7 days', short: '7d' },
    { k: 'never', ms: 0, label: 'Never (show all)', short: 'all' }
  ];
  w._staleCutoffKey = w._staleCutoffKey || function () {
    try {
      var k = localStorage.getItem('gl_stale_cutoff');
      if (k === '3d') k = '72h';
      if (k && w._STALE_CUTOFFS.some(function (c) { return c.k === k; })) return k;
    } catch (e) {}
    return '72h';
  };
  w._staleCutoffChoice = w._staleCutoffChoice || function () {
    var k = w._staleCutoffKey();
    for (var i = 0; i < w._STALE_CUTOFFS.length; i++) if (w._STALE_CUTOFFS[i].k === k) return w._STALE_CUTOFFS[i];
    return w._STALE_CUTOFFS[3];
  };
  w._staleCutoffMs = w._staleCutoffMs || function () { return w._staleCutoffChoice().ms; };
  w._staleCutoffLabel = w._staleCutoffLabel || function () { return w._staleCutoffChoice().label; };
  w._isStaleDisregarded = w._isStaleDisregarded || function (uid, data) {
    try {
      if (typeof userId !== 'undefined' && uid && uid === userId) return false;
      try { if (uid && w._isMyOwnUid && w._isMyOwnUid(uid)) return false; } catch (e) {}
      var cut = w._staleCutoffMs();
      if (!cut) return false;
      var ts = w._positionTs(data || {});
      if (!ts) return false;
      return (Date.now() - ts) > cut;
    } catch (e) { return false; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
