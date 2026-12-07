import type { LanguagePreference } from './types.js';

export const TRANSLATIONS: Record<
  LanguagePreference,
  {
    tagline: string;
    navHome: string;
    navPlay: string;
    navActivity: string;
    navProfile: string;
    waitingForPartner: string;
    bothRevealed: string;
    dailyDropTitle: string;
    streakLabel: string;
    inviteTitle: string;
    installPrompt: string;
  }
> = {
  en: {
    tagline: 'A quiet space for two.',
    navHome: 'Home',
    navPlay: 'Play',
    navActivity: 'Activity',
    navProfile: 'Profile',
    waitingForPartner: 'Locked in. Waiting for your person...',
    bothRevealed: 'Both answers are in',
    dailyDropTitle: 'Daily Drop',
    streakLabel: 'Day Streak',
    inviteTitle: 'Invite Your Duo',
    installPrompt: 'Add DuoZen to Home Screen',
  },
  hi: {
    tagline: 'दो लोगों के लिए एक निजी, सुकून भरी दुनिया।',
    navHome: 'होम',
    navPlay: 'खेलें',
    navActivity: 'गतिविधि',
    navProfile: 'प्रोफ़ाइल',
    waitingForPartner: 'आपका जवाब सुरक्षित है। साथी के जवाब का इंतज़ार...',
    bothRevealed: 'दोनों के जवाब सामने हैं',
    dailyDropTitle: 'डेली ड्रॉप',
    streakLabel: 'दिन की स्ट्रीक',
    inviteTitle: 'अपने साथी को आमंत्रित करें',
    installPrompt: 'DuoZen को होम स्क्रीन पर जोड़ें',
  },
};
