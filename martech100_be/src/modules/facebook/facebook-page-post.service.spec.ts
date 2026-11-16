import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { FacebookGraphApiException } from '../fb-graph/fb-graph.exceptions';
import { FbGraphService } from '../fb-graph/fb-graph.service';
import {
  FacebookPagePostService,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
} from './facebook-page-post.service';
import { FacebookTokenService } from './facebook-token.service';
import { PageAction, PagePermissionService } from './page-permission.service';
import { FacebookPostPublishedWebhookEvent } from '../webhook-apps/events/facebook-post-published.webhook-event';

// The service formats its refusals through nestjs-i18n, which has no request
// context in a plain unit test.
jest.mock('nestjs-i18n', () => ({
  I18nContext: { current: () => ({ t: (key: string) => key }) },
}));

describe('FacebookPagePostService', () => {
  const prisma = {
    facebookPageResource: { findUnique: jest.fn() },
  };
  const permissions = { assertAllowed: jest.fn() };
  const tokens = { resolvePageTokenForAction: jest.fn() };
  const graph = {
    createPagePost: jest.fn(),
    createPagePhoto: jest.fn(),
    createPageVideo: jest.fn(),
  };
  const postPublishedWebhook = { emit: jest.fn() };
  const service = new FacebookPagePostService(
    prisma as unknown as PrismaService,
    permissions as unknown as PagePermissionService,
    tokens as unknown as FacebookTokenService,
    graph as unknown as FbGraphService,
    postPublishedWebhook as unknown as FacebookPostPublishedWebhookEvent,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    permissions.assertAllowed.mockResolvedValue(undefined);
    tokens.resolvePageTokenForAction.mockResolvedValue('secret-page-token');
    prisma.facebookPageResource.findUnique.mockResolvedValue({
      facebookPageId: 'facebook-page-a',
    });
    graph.createPagePost.mockResolvedValue({ id: 'facebook-post-a' });
    postPublishedWebhook.emit.mockResolvedValue(undefined);
  });

  it('denies posting when canCreatePost is not allowed', async () => {
    permissions.assertAllowed.mockRejectedValueOnce(new ForbiddenException());

    await expect(
      service.createPost('user-a', 'page-a', 'Hello'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(permissions.assertAllowed).toHaveBeenCalledWith(
      'user-a',
      'page-a',
      PageAction.CREATE_POST,
    );
    expect(tokens.resolvePageTokenForAction).not.toHaveBeenCalled();
    expect(graph.createPagePost).not.toHaveBeenCalled();
  });

  it('uses the Page token and Facebook Page ID to create a post', async () => {
    await expect(
      service.createPost('user-a', 'page-a', 'Hello Facebook'),
    ).resolves.toEqual({ id: 'facebook-post-a' });

    expect(permissions.assertAllowed).toHaveBeenCalledWith(
      'user-a',
      'page-a',
      PageAction.CREATE_POST,
    );
    expect(tokens.resolvePageTokenForAction).toHaveBeenCalledWith(
      'user-a',
      'page-a',
      PageAction.CREATE_POST,
    );
    expect(prisma.facebookPageResource.findUnique).toHaveBeenCalledWith({
      where: { id: 'page-a' },
      select: { facebookPageId: true },
    });
    expect(graph.createPagePost).toHaveBeenCalledWith(
      'facebook-page-a',
      'Hello Facebook',
      'secret-page-token',
      'user-a',
    );
    expect(postPublishedWebhook.emit).toHaveBeenCalledWith('user-a', {
      pageId: 'page-a',
      facebookPageId: 'facebook-page-a',
      postId: 'facebook-post-a',
      message: 'Hello Facebook',
    });
  });

  it('does not expose the Page token when Meta rejects the post', async () => {
    graph.createPagePost.mockRejectedValueOnce(
      new FacebookGraphApiException(100, 'Facebook Graph API request failed'),
    );

    let thrown: unknown;
    try {
      await service.createPost('user-a', 'page-a', 'Hello');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(FacebookGraphApiException);
    expect(JSON.stringify(thrown)).not.toContain('secret-page-token');
  });

  it('rejects a post with neither a message nor a file', async () => {
    await expect(service.createPost('user-a', 'page-a')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(permissions.assertAllowed).not.toHaveBeenCalled();
  });

  it('rejects an unsupported file type', async () => {
    await expect(
      service.createPost('user-a', 'page-a', undefined, {
        buffer: Buffer.from('x'),
        size: 1,
        originalname: 'file.pdf',
        mimetype: 'application/pdf',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an image over the size limit', async () => {
    await expect(
      service.createPost('user-a', 'page-a', undefined, {
        buffer: Buffer.from('x'),
        size: MAX_IMAGE_BYTES + 1,
        originalname: 'photo.jpg',
        mimetype: 'image/jpeg',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a video over the size limit', async () => {
    await expect(
      service.createPost('user-a', 'page-a', undefined, {
        buffer: Buffer.from('x'),
        size: MAX_VIDEO_BYTES + 1,
        originalname: 'clip.mp4',
        mimetype: 'video/mp4',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('publishes an image via the Page photos endpoint', async () => {
    graph.createPagePhoto.mockResolvedValue({
      id: 'photo-a',
      post_id: 'facebook-page-a_photo-a',
    });

    await expect(
      service.createPost('user-a', 'page-a', 'Caption', {
        buffer: Buffer.from('fake-image'),
        size: 10,
        originalname: 'photo.jpg',
        mimetype: 'image/jpeg',
      }),
    ).resolves.toEqual({ id: 'facebook-page-a_photo-a' });

    expect(graph.createPagePhoto).toHaveBeenCalledWith(
      'facebook-page-a',
      'secret-page-token',
      {
        buffer: Buffer.from('fake-image'),
        filename: 'photo.jpg',
        contentType: 'image/jpeg',
      },
      'Caption',
      'user-a',
    );
    expect(graph.createPagePost).not.toHaveBeenCalled();
  });

  it('publishes a video via the Page videos endpoint', async () => {
    graph.createPageVideo.mockResolvedValue({ id: 'video-a' });

    await expect(
      service.createPost('user-a', 'page-a', undefined, {
        buffer: Buffer.from('fake-video'),
        size: 10,
        originalname: 'clip.mp4',
        mimetype: 'video/mp4',
      }),
    ).resolves.toEqual({ id: 'video-a' });

    expect(graph.createPageVideo).toHaveBeenCalledWith(
      'facebook-page-a',
      'secret-page-token',
      {
        buffer: Buffer.from('fake-video'),
        filename: 'clip.mp4',
        contentType: 'video/mp4',
      },
      undefined,
      'user-a',
    );
  });
});
