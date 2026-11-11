import { Injectable } from '@nestjs/common';
import { API, Credentials, LoginQRCallback, Zalo } from 'zca-js';
import { checkedZaloFetch } from './zalo-http-transport';

export interface ZcaJsClient {
  loginQR(
    options?: { userAgent?: string; language?: string },
    callback?: LoginQRCallback,
  ): Promise<API>;
  login(credentials: Credentials): Promise<API>;
}

export interface ZcaJsClientFactory {
  create(): ZcaJsClient;
}

@Injectable()
export class DefaultZcaJsClientFactory implements ZcaJsClientFactory {
  create(): ZcaJsClient {
    // selfListen: zca-js drops events the logged-in account itself caused
    // unless this is on. Without it a message or a recall the user performs on
    // their phone never reaches us, and our own sends are never echoed back —
    // which is what lets an uploaded file pick up Zalo's CDN url.
    return new Zalo({
      logging: false,
      checkUpdate: false,
      selfListen: true,
      polyfill: checkedZaloFetch((input, init) =>
        globalThis.fetch(input, init),
      ),
    });
  }
}
