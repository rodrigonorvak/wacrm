export interface FbLoginResponse {
  authResponse?: { code?: string } | null;
}

export interface FbSdk {
  init: (opts: Record<string, unknown>) => void;
  login: (cb: (res: FbLoginResponse) => void, opts: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

export function loadFacebookSdk(appId: string, version: string): Promise<FbSdk> {
  return new Promise((resolve, reject) => {
    const init = () => {
      window.FB!.init({ appId, autoLogAppEvents: true, xfbml: true, version });
      resolve(window.FB!);
    };
    if (window.FB) {
      init();
      return;
    }
    window.fbAsyncInit = init;
    const script = document.createElement('script');
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    script.async = true;
    script.defer = true;
    script.crossOrigin = 'anonymous';
    script.onerror = () => reject(new Error('Não foi possível carregar o SDK do Facebook.'));
    document.body.appendChild(script);
  });
}
