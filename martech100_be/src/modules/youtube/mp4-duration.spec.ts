import { mp4DurationSeconds, mp4VideoDimensions } from './mp4-duration';

function box(type: string, payload: Buffer) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + 8, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, payload]);
}

function mp4(seconds: number) {
  const header = Buffer.alloc(20);
  header.writeUInt32BE(1000, 12);
  header.writeUInt32BE(seconds * 1000, 16);
  return Buffer.concat([
    box('ftyp', Buffer.from('isom')),
    box('moov', box('mvhd', header)),
  ]);
}

describe('mp4DurationSeconds', () => {
  it('reads a normal MP4 movie header', () => {
    expect(mp4DurationSeconds(mp4(300))).toBe(300);
    expect(mp4DurationSeconds(mp4(301))).toBe(301);
  });

  it('rejects files without MP4 metadata', () => {
    expect(() => mp4DurationSeconds(Buffer.from('not video'))).toThrow();
  });
});

describe('mp4VideoDimensions', () => {
  it('reads dimensions from a video track', () => {
    const tkhd = Buffer.alloc(84);
    tkhd.writeUInt32BE(1080 * 65536, 76);
    tkhd.writeUInt32BE(1920 * 65536, 80);
    const hdlr = Buffer.alloc(12);
    hdlr.write('vide', 8, 4, 'ascii');
    const file = Buffer.concat([box('ftyp', Buffer.from('isom')), box('moov', box('trak', Buffer.concat([box('tkhd', tkhd), box('mdia', box('hdlr', hdlr))])))]);
    expect(mp4VideoDimensions(file)).toEqual({ width: 1080, height: 1920 });
  });

  it('uses display orientation for a phone video rotated 90 degrees', () => {
    const tkhd = Buffer.alloc(84);
    tkhd.writeInt32BE(65536, 44);
    tkhd.writeInt32BE(-65536, 52);
    tkhd.writeUInt32BE(1920 * 65536, 76);
    tkhd.writeUInt32BE(1080 * 65536, 80);
    const hdlr = Buffer.alloc(12);
    hdlr.write('vide', 8, 4, 'ascii');
    const file = Buffer.concat([box('ftyp', Buffer.from('isom')), box('moov', box('trak', Buffer.concat([box('tkhd', tkhd), box('mdia', box('hdlr', hdlr))])))]);
    expect(mp4VideoDimensions(file)).toEqual({ width: 1080, height: 1920 });
  });
});
