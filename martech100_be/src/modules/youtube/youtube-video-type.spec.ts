import { videoTypeFromDuration } from './youtube-video-type';

describe('videoTypeFromDuration', () => {
  it('marks videos over three minutes as regular videos', () => {
    expect(videoTypeFromDuration('PT3M1S')).toBe('VIDEO');
    expect(videoTypeFromDuration('PT181S')).toBe('VIDEO');
    expect(videoTypeFromDuration('PT1H')).toBe('VIDEO');
  });

  it('does not infer Shorts from duration alone', () => {
    expect(videoTypeFromDuration('PT3M')).toBe('UNKNOWN');
    expect(videoTypeFromDuration('PT45S')).toBe('UNKNOWN');
    expect(videoTypeFromDuration(null)).toBe('UNKNOWN');
  });
});
