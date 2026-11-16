import { firstValueFrom } from 'rxjs';
import { ZaloInboxEventsService } from './zalo-inbox-events.service';

describe('ZaloInboxEventsService', () => {
  it('only publishes personal inbox events to their owning user', async () => {
    const service = new ZaloInboxEventsService();
    const received = firstValueFrom(service.streamFor('user-a'));

    service.emit('user-b', 'message:new', { messageId: 'wrong-user' });
    service.emit('user-a', 'message:new', { messageId: 'msg-1' });

    await expect(received).resolves.toEqual({
      userId: 'user-a',
      type: 'message:new',
      data: { messageId: 'msg-1' },
    });
  });
});
