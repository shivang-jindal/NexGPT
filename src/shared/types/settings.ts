export interface AppSettings {
  appName: string;
  shopName: string;
  operatorName: string;
  operatorEmail?: string;
  region?: string;
  theme: 'light' | 'dark' | 'system';
  onboardingDone: boolean;
  localStorageOnly: boolean;
  exportPath?: string;
  enableSounds: boolean;
  confirmDestructive: boolean;
  whatsapp: {
    throttleMs: number;
    maxRetries: number;
    dryRunDefault: boolean;
    autoMarkRead: boolean;
    ignoreGroups: boolean;
    onlyContacts: boolean;
  };
  inventory: {
    negativeStockAllowed: boolean;
    outOfStockIsZero: boolean;
    logAllChanges: boolean;
    autoDeductOnSale?: boolean;
    lowStockAlert: boolean;
  };
  ai: {
    defaultProviderId?: string;
    preferFreeModels: boolean;
    hideKeysInUI: boolean;
    useWebViewDefault: boolean;
  };
  automation: {
    enabled: boolean;
    globalCooldownMs: number;
  };
  privacy: {
    neverSendInventoryToAI: boolean;
  };
}

export interface LocalAuditLog {
  id: string;
  entity: 'stock' | 'campaign' | 'automation' | 'audience' | 'settings' | 'whatsapp';
  entityId?: string;
  action: string;
  payload?: any;
  user: string;
  createdAt: string;
}
