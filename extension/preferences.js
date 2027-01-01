export const defaults = { reveal: 'hover', dim: true, suggestions: true };
export function preferences(data) {
  return {
    reveal: ['always','manual','hover'].includes(data?.reveal) ? data.reveal : defaults.reveal,
    dim: data?.dim !== false,
    suggestions: data?.suggestions !== false,
  };
}
