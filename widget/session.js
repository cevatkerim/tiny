const maxAge = 30 * 60 * 1000;
const maxMessages = 16;

export function createSession(scope, destinations) {
  const key = 'tiny-guide:v1:' + scope;
  const empty = () => ({ open: false, messages: [], current: '', highlight: '', arrived: false });
  const known = id => destinations.some(item => item.id === id);
  function read() {
    try {
      const data = JSON.parse(sessionStorage.getItem(key));
      if (!data) return empty();
      if (!(data.expires > Date.now()) || !Array.isArray(data.messages)) {
        sessionStorage.removeItem(key);
        return empty();
      }
      return {
        open: data.open === true,
        messages: data.messages.slice(-maxMessages).filter(m =>
          m && ['user','guide'].includes(m.role) && typeof m.text === 'string' && m.text.length <= 500
        ).map(m => ({ role: m.role, text: m.text })),
        current: known(data.current) ? data.current : '',
        highlight: known(data.highlight) ? data.highlight : '',
        arrived: data.arrived === true,
      };
    } catch { return empty(); }
  }
  function save(state) {
    state.messages = state.messages.slice(-maxMessages);
    try {
      sessionStorage.setItem(key, JSON.stringify({ ...state, expires: Date.now() + maxAge }));
      return true;
    } catch { return false; }
  }
  function clear() {
    try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
    return empty();
  }
  return { read, save, clear };
}

export function matchDestination(text, destinations, current) {
  const normalized = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (current && /^(yes|yes please|show me|show me again|where is it|take me there|again|show it|how do i do that)$/.test(normalized)) {
    return destinations.find(d => d.id === current) ?? null;
  }
  const matches = destinations.filter(d => d.terms.some(term =>
    (' ' + normalized + ' ').includes(' ' + term.toLowerCase() + ' ')
  ));
  // No side effects on ambiguous requests. Offer the approved choices.
  return matches.length === 1 ? matches[0] : null;
}
