// Meridian provides sample commands, never selectors or expected answers.
import { mountGuide } from '/tiny-guide.js';

const prompts = {
  '/': ['Find an article about electric cars', 'Find dental insurance', 'Where is the search button?'],
  '/help': ['Show me version history', 'Find print proofs', 'Where are roles and permissions?'],
};
const debug = new URLSearchParams(location.search).get('debug') === '1';
const examples = {
  '/': { mini: 'Paying for teeth treatment', kev: 'I want to look up a keyword' },
  '/help': { mini: 'Working without internet', kev: 'I want to change who has access' },
};
const assistant = mountGuide({
  name: 'Tiny',
  scope: 'meridian',
  theme: 'gold',
  localModels: { examples: examples[location.pathname] },
  prompts: prompts[location.pathname],
  debug: debug && { open: true },
});
document.querySelector('#show-models').onclick = () => {
  document.querySelector('#about-tiny').hidePopover();
  assistant.showModels();
};
