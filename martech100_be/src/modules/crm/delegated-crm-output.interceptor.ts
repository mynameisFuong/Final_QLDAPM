import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { map } from 'rxjs';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';

function maskContactFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskContactFields);
  if (!value || typeof value !== 'object' || value instanceof Date)
    return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === 'phone' || key === 'email' ? null : maskContactFields(item),
    ]),
  );
}

@Injectable()
export class DelegatedCrmOutputInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const user = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>().user;
    if (!user?.delegated || user.delegated.scopes.includes('contacts:pii'))
      return next.handle();
    return next.handle().pipe(map(maskContactFields));
  }
}
