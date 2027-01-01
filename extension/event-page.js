// Nonpersistent WebExtension background pages have a DOM and workers.
// runtime.sendMessage excludes the sender, so wire the controller directly.
import { bindController } from './background.js';
import { dispatch } from './controller.js';

bindController(dispatch);
