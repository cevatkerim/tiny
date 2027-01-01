// The browser picker and the workers use the same pinned weights and byte
// counts as the packaged extension. No model file is imported by this module.
const miniLM = 'Xenova/all-MiniLM-L6-v2';
const miniLMRevision = '751bff37182d3f1213fa05d7196b954e230abad9';
const miniLMFiles = {
  'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
};
const kevModel = 'arbazsiddiqui/kev-0.6b-browser-use-ONNX';
const kevRevision = 'e5a27a360cc42c8bebce3bfd62a8c15edf48c324';
const kevFiles = {
  'config.json': '76f35a3b18e04bff28098fced79a6df29cc0eb24672ea32d612c9c6861c37887',
  'tokenizer.json': 'be75606093db2094d7cd20f3c2f385c212750648bd6ea4fb2bf507a6a4c55506',
  'tokenizer_config.json': 'ddb9f850ca6559a928bb25d511f72e3c6eff81395334a4e0eeec670448333d09',
  'onnx/model_q4f16.onnx': 'ec2ff56e44ecea408b7f9bcba37638927463eb4db9afbd3d04f85538d90551ce',
  'onnx/model_q4f16.onnx_data': '853d0679b0be332a68bc1f6d9623b50e17351dc560ff4ceda7f43c0a6ac9ad40',
};

export const models = {
  mini: { model: miniLM, revision: miniLMRevision, files: miniLMFiles },
  kev: { model: kevModel, revision: kevRevision, files: kevFiles },
};
export const sizes = {
  mini: {
    'config.json': 650, 'tokenizer.json': 711661, 'tokenizer_config.json': 366,
    'onnx/model_quantized.onnx': 22972370,
  },
  kev: {
    'config.json': 3244, 'tokenizer.json': 11422650, 'tokenizer_config.json': 697,
    'onnx/model_q4f16.onnx': 877323, 'onnx/model_q4f16.onnx_data': 346769408,
  },
};
export const runtime = {
  version: '1.31.0-dev.20260914-8d85527a0', size: 14264838,
  digest: '06ba057753da3847e4c24f02d91ab133455b0817c69a44993a9a53a2146df9e3',
};
