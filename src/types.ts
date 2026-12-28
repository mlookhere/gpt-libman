export interface LibraryItem {
  id: string;
  kind: "file" | "folder" | string;
  name: string;
  modified?: string;
  sizeBytes?: number | null;
  remoteToken?: string;
  fileId?: string;
  parentDirectoryId?: string;
  extension?: string;
  mimeType?: string;
  state?: string;
  libraryFileCategory?: string;
  previewUrl?: string;
  hideFromSearch?: boolean;
  recordCreationTime?: string;
  fileUploadTime?: string;
  fileProcessedTime?: string;
  expiresAt?: string;
  appId?: string;
  originationMessageId?: string;
  originationThreadId?: string;
  libraryArtifactType?: string;
  trashedAt?: string;
  indexedAt?: number;
  cachedAt?: number;
  [key: string]: unknown;
}

export interface IndexMeta {
  key?: "index" | string;
  updatedAt?: number;
  itemCount?: number;
  totalBytes?: number;
  statsUpdatedAt?: number;
  lastSyncAt?: number;
  lastFullSyncAt?: number;
  syncMode?: "quick" | "full" | string;
  pages?: number;
  newCount?: number;
  totalCached?: number;
  hasFullBaseline?: boolean;
  [key: string]: unknown;
}

export interface ManagerSettings {
  deleteConcurrency: number;
  deleteMaxRetries: number;
  rowsPerPage: 50 | 100 | 250;
  autoIndexOnOpen: boolean;
}

export interface SupportPreferences {
  autoPromptDisabled: boolean;
  lastAutoPromptAt: number;
}
