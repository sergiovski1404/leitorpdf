
export interface PdfSection {
  id: string;
  title: string;
  content: string;
  originalText: string;
}

export type VoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export interface AppState {
  isProcessing: boolean;
  error: string | null;
  sections: PdfSection[];
  currentReadingIndex: number | null;
  isAudioPlaying: boolean;
  selectedVoice: VoiceName;
}
