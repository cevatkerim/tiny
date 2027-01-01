// A supplementary veto for calls to action whose wording varies. Compare
// normalized MiniLM vectors locally. A low score never grants permission.
export const actionExamples = [
  'Add to basket', 'Reserve my spot', 'I am in', 'Get a free trial',
  'Unpublish this page', 'Take my payment', 'Sign me up for free', 'Hide this post',
  'Book a table', 'Join the waitlist', 'I agree', 'Go premium',
  'Discard changes', 'RSVP now', 'Move to trash', 'Start my membership',
  'Place an order', 'Buy now', 'Make a donation', 'Delete this item',
  'Share this with everyone', 'Submit application', 'Enroll me now', 'Claim my reward',
];

export const actionThreshold = 0.50;

// Keep only the best comparison for the current page. Invalid input vetoes
// the whole read, even if an earlier example produced a plausible score.
export function actionEvidence(label, examples) {
  function norm(vector) {
    if (vector?.length !== 384 || typeof vector.reduce !== 'function') return;
    const squared = vector.reduce((sum, n) => Number.isFinite(n) ? sum + n * n : NaN, 0);
    if (Math.abs(squared - 1) < 0.01) return Math.sqrt(squared);
  }
  const length = norm(label);
  if (!length || examples?.length !== actionExamples.length) return null;
  let best;
  for (let i = 0; i < examples.length; i++) {
    const vector = examples[i];
    const other = norm(vector);
    if (!other) return null;
    const dot = vector.reduce((sum, n, j) => sum + n * label[j], 0);
    const score = Math.max(-1, Math.min(1, dot / (length * other)));
    if (!Number.isFinite(score)) return null;
    if (!best || score > best.score) best = { score, example: actionExamples[i] };
  }
  return best;
}

export function looksLikeAction(label, examples) {
  const best = actionEvidence(label, examples);
  return !best || best.score >= actionThreshold;
}
