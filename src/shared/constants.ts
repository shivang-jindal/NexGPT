export const APP_NAME = 'WORKOS - Textile Wholesaler Edition';
export const APP_VERSION = '0.1.0';
export const DEFAULT_THROTTLE_MS = 1200;
export const MIN_THROTTLE_MS = 500;
export const MAX_THROTTLE_MS = 3000;
export const MAX_RETRIES = 3;
export const TEXTILE_CATEGORIES = [
  'Saree Sets',
  'Kurta Sets',
  'Suit Sets',
  'Salwar Suit Sets',
  'Lehenga Sets',
  'Dress Material Sets',
  'Bed Sets (Bedsheet+Pillow)',
  'Curtain Sets',
  'Custom Sets',
  'Other',
];
export const INVENTORY_UNITS = ['pcs', 'meters', 'rolls', 'kg', 'dozen', 'set', 'box'];
export const SUPPORTED_AI_WEB_URLS = {
  GEMINI: 'https://gemini.google.com/',
  CHATGPT: 'https://chatgpt.com/',
};
export const WHATSAPP_WEB_URL = 'https://web.whatsapp.com/';
export const E164_REGEX = /^\+[1-9]\d{7,14}$/;
export const STORAGE_KEYS = {
  WORKOS: 'workos::v1',
  WHOLESALER: 'workos-wholesaler::v1',
};
export const SECURITY = {
  APP_SIGNATURE: 'WORKOS-TEXTILE-WHOLESALER-v1',
};
