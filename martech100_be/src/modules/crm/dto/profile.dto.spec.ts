import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AssignProfileDto,
  ProfileListDto,
  ProfileTagsDto,
  SyncProfilesDto,
  UpdateProfileDto,
} from './profile.dto';

const options = { whitelist: true, forbidNonWhitelisted: true };
describe('CRM request validation', () => {
  it('bounds pagination and transforms numeric query parameters', async () => {
    const valid = plainToInstance(ProfileListDto, {
      page: '2',
      limit: '50',
      channel: 'ZALO',
    });
    expect(await validate(valid, options)).toHaveLength(0);
    expect(valid.limit).toBe(50);
    expect(
      await validate(
        plainToInstance(ProfileListDto, { limit: '101' }),
        options,
      ),
    ).not.toHaveLength(0);
  });
  it('rejects scope overrides and provider calls through import', async () => {
    expect(
      await validate(
        plainToInstance(SyncProfilesDto, {
          dataset: 'ZALO_FRIENDS',
          scopeKey: 'org:other',
        }),
        options,
      ),
    ).not.toHaveLength(0);
    expect(
      await validate(
        plainToInstance(SyncProfilesDto, { dataset: 'LIVE_PROVIDER' }),
        options,
      ),
    ).not.toHaveLength(0);
  });
  it('requires optimistic versions and validates nullable assignment/contact fields', async () => {
    expect(
      await validate(
        plainToInstance(UpdateProfileDto, { name: 'Name' }),
        options,
      ),
    ).not.toHaveLength(0);
    expect(
      await validate(
        plainToInstance(UpdateProfileDto, {
          phone: null,
          email: null,
          version: 0,
        }),
        options,
      ),
    ).toHaveLength(0);
    expect(
      await validate(
        plainToInstance(AssignProfileDto, { assignedTo: null, version: 0 }),
        options,
      ),
    ).toHaveLength(0);
    expect(
      await validate(
        plainToInstance(AssignProfileDto, { version: 0 }),
        options,
      ),
    ).not.toHaveLength(0);
  });
  it('rejects duplicate and excessive tag sets', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(
      await validate(
        plainToInstance(ProfileTagsDto, { tags: [id, id], version: 0 }),
        options,
      ),
    ).not.toHaveLength(0);
    expect(
      await validate(
        plainToInstance(ProfileTagsDto, {
          tags: Array(51).fill(id),
          version: 0,
        }),
        options,
      ),
    ).not.toHaveLength(0);
  });
});
