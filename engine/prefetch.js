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

export function looksLikeAction(label, examples) {
  function valid(vector) {
    if (vector?.length !== 384) return false;
    const squared = vector.reduce((sum, n) => sum + n * n, 0);
    return Math.abs(squared - 1) < 0.01;
  }
  if (!valid(label) || examples?.length !== actionExamples.length) return true;
  return examples.some(vector => !valid(vector) ||
    vector.reduce((sum, n, i) => sum + n * label[i], 0) >= 0.50);
}
