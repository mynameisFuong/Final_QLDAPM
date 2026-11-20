import { PrismaClient } from '@prisma/client';
import { videoTypeFromDuration } from '../modules/youtube/youtube-video-type';

async function main() {
  const prisma = new PrismaClient();
  try {
    let cursor: string | undefined;
    let updated = 0;
    for (;;) {
      const batch = await prisma.youTubeVideo.findMany({
        where: { contentType: 'UNKNOWN' },
        select: { id: true, duration: true },
        orderBy: { id: 'asc' },
        take: 200,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (!batch.length) break;
      cursor = batch[batch.length - 1].id;
      for (const video of batch) {
        if (videoTypeFromDuration(video.duration) !== 'VIDEO') continue;
        await prisma.youTubeVideo.updateMany({ where: { id: video.id, contentType: 'UNKNOWN' }, data: { contentType: 'VIDEO' } });
        updated += 1;
      }
      if (batch.length < 200) break;
    }
    console.log(`Đã xác nhận ${updated} video dài hơn 3 phút là Video thường. Video ngắn vẫn ở Chưa xác định.`);
  } finally { await prisma.$disconnect(); }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
