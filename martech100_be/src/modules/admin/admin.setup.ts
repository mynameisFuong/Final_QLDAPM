import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * adminjs, @adminjs/prisma and @adminjs/express are ESM-only, while this
 * project compiles to CommonJS. A plain `import` would be downleveled by
 * TypeScript into a `require()` call and crash at runtime (ERR_REQUIRE_ESM),
 * so we load them with a genuine dynamic `import()` that TS cannot rewrite.
 */
const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<any>;

const SALT_ROUNDS = 10;

/** Mounts the AdminJS dashboard (login + User management) at /admin. */
export async function setupAdminJS(app: INestApplication): Promise<void> {
  const { default: AdminJS } = await dynamicImport('adminjs');
  const { Database, Resource, getModelByName } =
    await dynamicImport('@adminjs/prisma');
  const { buildAuthenticatedRouter } = await dynamicImport('@adminjs/express');

  AdminJS.registerAdapter({ Database, Resource });

  const prisma = app.get(PrismaService);
  const authService = app.get(AuthService);
  const configService = app.get(ConfigService);
  const cookieSecret = configService.get<string>('admin.cookieSecret')!;

  const admin = new AdminJS({
    rootPath: '/admin',
    resources: [
      {
        resource: { model: getModelByName('User'), client: prisma },
        options: {
          properties: {
            passwordHash: { isVisible: false },
            password: {
              type: 'password',
              isVisible: {
                list: false,
                show: false,
                edit: true,
                filter: false,
              },
            },
            role: {
              availableValues: [
                { value: 'admin', label: 'Admin' },
                { value: 'member', label: 'Member' },
              ],
            },
          },
          actions: {
            list: { after: [stripPasswordHash] },
            show: { after: [stripPasswordHash] },
            new: { before: [hashPasswordHook], after: [stripPasswordHash] },
            edit: { before: [hashPasswordHook], after: [stripPasswordHash] },
            delete: { isAccessible: false },
            bulkDelete: { isAccessible: false },
          },
        },
      },
      {
        // Append-only: nothing should edit or delete a log row by hand.
        resource: { model: getModelByName('ActivityLog'), client: prisma },
        options: {
          sort: { sortBy: 'createdAt', direction: 'desc' },
          actions: {
            new: { isAccessible: false },
            edit: { isAccessible: false },
            delete: { isAccessible: false },
            bulkDelete: { isAccessible: false },
          },
        },
      },
      {
        resource: { model: getModelByName('Notification'), client: prisma },
        options: {
          sort: { sortBy: 'createdAt', direction: 'desc' },
          actions: {
            new: { isAccessible: false },
            edit: { isAccessible: false },
          },
        },
      },
    ],
  });

  const router = buildAuthenticatedRouter(
    admin,
    {
      cookieName: 'martech_admin',
      cookiePassword: cookieSecret,
      // Reuses AuthService.validateUser (the same check the JWT login route
      // uses) so there is a single source of truth for credential checks.
      authenticate: async (email: string, password: string) => {
        const user = await authService.validateUser(email, password);
        return user && user.role === 'admin' ? user : null;
      },
    },
    null,
    {
      resave: true,
      saveUninitialized: true,
      secret: cookieSecret,
    },
  );

  app.use(admin.options.rootPath, router);
}

async function hashPasswordHook(request: any) {
  if (request.payload?.password) {
    request.payload = {
      ...request.payload,
      passwordHash: await bcrypt.hash(request.payload.password, SALT_ROUNDS),
      password: undefined,
    };
  } else if (request.payload) {
    delete request.payload.password;
  }
  return request;
}

/**
 * `isVisible: false` only hides a property in the AdminJS UI — the raw
 * Prisma record (bcrypt hash included) still comes back in the JSON API
 * response, so it must be stripped explicitly here.
 */
function stripPasswordHash(response: any) {
  if (response?.record?.params) {
    delete response.record.params.passwordHash;
  }
  if (Array.isArray(response?.records)) {
    for (const record of response.records) {
      delete record.params?.passwordHash;
    }
  }
  return response;
}
