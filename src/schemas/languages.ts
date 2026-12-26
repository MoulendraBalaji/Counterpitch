import type { LanguageCode } from "./api";

export interface LanguageOption {
  value: LanguageCode;
  label: string;
  native: string;
}

export const LANGUAGES: ReadonlyArray<LanguageOption> = [
  { value: "en-IN", label: "English", native: "English" },
  { value: "hi-IN", label: "Hindi", native: "हिन्दी" },
  { value: "bn-IN", label: "Bengali", native: "বাংলা" },
  { value: "kn-IN", label: "Kannada", native: "ಕನ್ನಡ" },
  { value: "ml-IN", label: "Malayalam", native: "മലയാളം" },
  { value: "mr-IN", label: "Marathi", native: "मराठी" },
  { value: "od-IN", label: "Odia", native: "ଓଡ଼ିଆ" },
  { value: "pa-IN", label: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { value: "ta-IN", label: "Tamil", native: "தமிழ்" },
  { value: "te-IN", label: "Telugu", native: "తెలుగు" },
  { value: "gu-IN", label: "Gujarati", native: "ગુજરાતી" },
];

