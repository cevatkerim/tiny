// Only languages in our packaged en-ru-uk.tzf can be passed to TinyASR.
// TinyLID knows others, but cannot transcribe them.
export const speechLanguages = Object.freeze({ en: 'English', ru: 'Russian', uk: 'Ukrainian' });

export function speechSettings(data) {
  const code = data?.language;
  return {
    language: typeof code === 'string' && Object.hasOwn(speechLanguages, code) ? code : 'en',
    autoDetect: data?.autoDetect === true,
  };
}
