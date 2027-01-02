// Adapt a local OpenJev instance to the same constrained menu of page labels
// as our hosted matcher. Never return navigation instructions or selectors.
export async function decideTarget(kev, text, labels) {
  const names = labels.map(label => label.replace(/^[^·]+ · /, ''));
  // Avoid repeating every candidate in the context. Keep roles when a
  // heading and a button share a name, or the name is a reserved option.
  const elements = new Set(names).size !== names.length || names.some(name => /^(?:none|__proto__)$/i.test(name))
    ? labels : names;
  // TinyASR may end the same phrase with a period or an ellipsis. Keep
  // the transcript and labels intact, but give Kev consistent input.
  const prompt = text.replace(/[.…]+$/, '').trimEnd() || text;
  const { destination } = await kev.decide(prompt, {
    destination: {
      type: 'choice',
      instructions: labels.every(label => label.startsWith('Article · '))
        ? 'Which article headline best matches the topic? Choose none if unrelated.'
        : 'Which control matches this request?',
      options: [...elements, 'none'],
    },
  });
  const confidence = destination.confidence;
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error('Invalid decision');
  // Experimental, deliberately limited to highlighting. The top score
  // is relative to the offered alternatives and is not an accuracy estimate.
  return { index: confidence >= 0.6 ? elements.indexOf(destination.choice) : -1, confidence };
}
