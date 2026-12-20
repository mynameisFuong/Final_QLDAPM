import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { firstValueFrom, isObservable } from 'rxjs';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { MCP_SCOPE } from '../../../common/decorators/mcp-scope.decorator';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';

/**
 * Registered as the global APP_GUARD in AuthModule, so every route is
 * protected by default. Routes decorated with @Public() (e.g. login) skip
 * JWT verification.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    const allowed = await super.canActivate(context);
    const request = context.switchToHttp().getRequest();
    const delegated = request.user?.delegated;
    const scope = this.reflector.get<string>(MCP_SCOPE, context.getHandler());
    if (delegated && (!scope || !delegated.scopes.includes(scope)))
      throw new ForbiddenException();
    if (scope && request.headers['x-mcp-via'] === 'mcp' && !delegated)
      throw new ForbiddenException();
    if (delegated && request.headers['x-mcp-org-id'] !== delegated.orgId)
      throw new ForbiddenException();
    return isObservable(allowed) ? firstValueFrom(allowed) : allowed;
  }
}
