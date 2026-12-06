import { describe, expect, it } from 'vitest';
import { isForgeImagesHostname } from '../forge-images-config';

describe('isForgeImagesHostname', () => {
  it.each(['5chan.app', 'www.5chan.app', '5chan.cc', '5channel.org', '5chan.eth.limo', '5chan.bso.limo', 'localhost', '5chan.localhost', '5CHAN.APP', '5chan.app.'])(
    'accepts %s, on the Forge Images widget',
    (hostname) => {
      expect(isForgeImagesHostname(hostname)).toBe(true);
    },
  );

  it.each(['my-5chan-fork.example', 'fork.eth.limo', 'evil5chan.app', '5chan.app.evil.example', '5chan.eth.link', '127.0.0.1', ''])(
    'rejects %s, which Turnstile refuses',
    (hostname) => {
      expect(isForgeImagesHostname(hostname)).toBe(false);
    },
  );
});
