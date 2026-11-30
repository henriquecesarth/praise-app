/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  /** Overrides where the local separation downloads its ONNX model (the pinned SHA-256 still applies). */
  readonly VITE_DEMUCS_MODEL_URL?: string;
}
