// Meridian provides sample commands, never selectors or expected answers.
import { mountGuide } from '/tiny-guide.js';

const prompts = {
  '/': ['Find an article about electric cars', 'Find dental insurance', 'Where is the search button?'],
  '/help': ['Show me version history', 'Find print proofs', 'Where are roles and permissions?'],
};
const debug = new URLSearchParams(location.search).get('debug') === '1';
mountGuide({
  name: 'Tiny',
  scope: 'meridian',
  theme: 'gold',
  prompts: prompts[location.pathname],
  debug: debug && { open: true },
});
