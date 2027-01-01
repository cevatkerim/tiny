import { AutoModel, AutoTokenizer, mean_pooling } from '@huggingface/transformers';

export async function loadEncoder(model) {
  const [tokenize, encode] = await Promise.all([
    AutoTokenizer.from_pretrained(model),
    AutoModel.from_pretrained(model, { device: 'wasm', dtype: 'q8' }),
  ]);
  return async texts => {
    const inputs = tokenize(texts, { padding: true, truncation: true, max_length: 256 });
    const output = await encode(inputs);
    return mean_pooling(output.last_hidden_state, inputs.attention_mask).normalize(2, -1).tolist();
  };
}
