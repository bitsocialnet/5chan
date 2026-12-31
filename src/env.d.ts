/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare interface ImportMetaEnv {
  readonly VITE_COMMIT_REF: string;
  readonly VITE_APP_VERSION?: string;
  readonly VITE_APP_DISTRIBUTION?: string;
  readonly VITE_FORGE_IMAGES_API_ORIGIN?: string;
  readonly VITE_FORGE_IMAGES_MEDIA_ORIGIN?: string;
  readonly VITE_FORGE_IMAGES_TURNSTILE_SITEKEY?: string;
  readonly VITE_FORGE_RPC_URL?: string;
  readonly VITE_FORGE_RPC_TURNSTILE_SITEKEY?: string;
  /** `<chainId>:<address>` of a 5chan Pass contract, to develop against a local or test deployment. */
  readonly VITE_PASS_DEPLOYMENT?: string;
  /** RPC for `VITE_PASS_DEPLOYMENT`; required for a local chain. */
  readonly VITE_PASS_RPC_URL?: string;
}

declare interface ImportMeta {
  readonly env: ImportMetaEnv;
}
