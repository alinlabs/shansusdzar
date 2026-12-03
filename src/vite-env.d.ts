/// <reference types="vite/client" />

declare const __APP_BUILD_ID__: string;

interface ImportMetaEnv {
  readonly VITE_CDN_IMAGE_PROVIDER?: string;
  readonly VITE_CDN_UPLOAD_ENDPOINT?: string;
  readonly VITE_IMAGEKIT_FOLDER?: string;
  readonly VITE_IMAGEKIT_URL_ENDPOINT?: string;
  readonly VITE_IMAGEKIT_PUBLIC_KEY?: string;
  readonly VITE_IMAGEKIT_AUTH_ENDPOINT?: string;
  readonly VITE_EMAILJS_ENDPOINT?: string;
  readonly VITE_EMAILJS_SERVICE_ID?: string;
  readonly VITE_EMAILJS_TEMPLATE_ID?: string;
  readonly VITE_EMAILJS_PUBLIC_KEY?: string;
  readonly VITE_DATA_API_MODE?: string;
  readonly VITE_DATA_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  __SHANSUSDZAR_URL_THEME_OVERRIDE__?: 'light' | 'dark';
}
