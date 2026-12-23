/* Shared live-map honesty helpers. The page also defines these on window so
   existing inline code and the extract-from-index tests keep working if this
   file has not loaded yet. */
(function (w) {
  w._positionTs = w._positionTs || function (data) {
    if (!data) return 0;
    if (typeof data.fixTs === 'number' && data.fixTs > 0) return data.fixTs;
    return data.ts || 0;
  };
})(typeof window !== 'undefined' ? window : globalThis);
