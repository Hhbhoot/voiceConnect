const STORAGE_KEY = "voiceconnect-settings";

export interface Settings {
  notifications: boolean;
  micVolume: number; // 0-100
  speakerVolume: number; // 0-100
  autoAnswer: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  notifications: true,
  micVolume: 100,
  speakerVolume: 100,
  autoAnswer: false,
};

// Settings are kept per browser, because volumes depend on the device
export const getSettings = (): Settings => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const saveSettings = (settings: Settings) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
};
