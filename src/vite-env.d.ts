/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** When set, this PDF URL is shown and upload is hidden (same link for all signees). */
  readonly VITE_SIGNING_PDF_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
