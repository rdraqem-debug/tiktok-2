import { SetMetadata } from '@nestjs/common';
import type { ActionName } from '@raqeem/shared';

export const PERMISSION_KEY = 'raqeem:permission';

export interface PermissionMetadata {
  action: ActionName;
  /** Where the ad account id lives on the request: params or body. */
  adAccountFrom: 'params' | 'body';
  adAccountField: string;
}

/** Declares the permission a route needs; the guard enforces it in one place. */
export const RequirePermission = (metadata: PermissionMetadata): MethodDecorator =>
  SetMetadata(PERMISSION_KEY, metadata);
