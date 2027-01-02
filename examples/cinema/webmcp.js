// The cinema is a provider only. Discovery and execution belong to the
// visitor's browser client (e.g. Tiny), never a page-to-extension bridge.
export async function registerTools(tools, { signal, context = document.modelContext } = {}) {
  if (typeof context?.registerTool !== 'function') return false;
  const rollback = new AbortController();
  const lifetime = signal ? AbortSignal.any([signal, rollback.signal]) : rollback.signal;
  try {
    for (const tool of tools) {
      lifetime.throwIfAborted();
      await context.registerTool(tool, { signal: lifetime });
    }
    lifetime.throwIfAborted();
    return true;
  } catch (error) {
    rollback.abort();
    throw error;
  }
}
