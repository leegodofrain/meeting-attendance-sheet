/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_READ_FLOW_URL?: string;
  readonly VITE_WRITE_FLOW_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
