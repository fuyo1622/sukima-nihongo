import { create } from 'zustand';

/**
 * Whether Japanese can be heard right now. Not saved: it is checked again on every launch.
 * 'missing': something had no recording to play and the phone has no usable Japanese voice either, so sound
 * mode swaps listening questions for silent ones until a recording plays again.
 */
export type VoiceStatus = 'unknown' | 'ready' | 'missing';

export const useVoice = create<{ status: VoiceStatus }>()(() => ({ status: 'unknown' }));

export function setVoiceStatus(status: VoiceStatus): void {
  if (useVoice.getState().status !== status) useVoice.setState({ status });
}
