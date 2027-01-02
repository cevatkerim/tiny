import { speechSettings } from '../engine/languages.js';

export const defaults = { reveal: 'hover', dim: true, suggestions: true, voiceFollowUp: true, handsFreeTools: false, ...speechSettings() };
export const toolTrustHint = 'Only enable on trusted sites. Tiny runs spoken searches the site labels read-only. Cart additions need confirmation.';
export function preferences(data) {
  return {
    reveal: ['always','manual','hover'].includes(data?.reveal) ? data.reveal : defaults.reveal,
    dim: data?.dim !== false,
    suggestions: data?.suggestions !== false,
    voiceFollowUp: data?.voiceFollowUp !== false,
    handsFreeTools: data?.handsFreeTools === true,
    ...speechSettings(data),
  };
}
