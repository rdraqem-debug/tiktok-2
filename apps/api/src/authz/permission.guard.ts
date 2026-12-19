import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionEngine, ValidationError } from '@raqeem/shared';
import { PERMISSION_KEY, type PermissionMetadata } from './permissions.decorator';
import { PUBLIC_KEY } from './public.decorator';
import { IdentityService, type Principal } from './identity.service';
import { PERMISSIONS } from '../common/tokens';

interface GuardedRequest {
  headers: Record<string, string | string[] | undefined>;
  params: Record<string, string>;
  body: Record<string, unknown>;
  principal?: Principal;
}

/** The single enforcement point for the API surface. The worker calls the engine directly. */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly identity: IdentityService,
    @Inject(PERMISSIONS) private readonly permissions: PermissionEngine,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const metadata = this.reflector.getAllAndOverride<PermissionMetadata | undefined>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<GuardedRequest>();
    const principal = await this.identity.resolve(request);
    request.principal = principal;

    if (!metadata) return true;

    const source = metadata.adAccountFrom === 'params' ? request.params : request.body;
    const adAccount = source?.[metadata.adAccountField];
    if (typeof adAccount !== 'string' || adAccount.length === 0) {
      throw new ValidationError(`Missing ${metadata.adAccountField} for a permission check`);
    }

    await this.permissions.assertCan({
      user: principal.id,
      adAccount,
      action: metadata.action,
      client: 'api',
    });
    return true;
  }
}
