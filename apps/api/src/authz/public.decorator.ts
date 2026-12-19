import { SetMetadata, type CustomDecorator } from '@nestjs/common';

export const PUBLIC_KEY = 'raqeem:public';

/** Health and readiness probes must answer without a user identity. */
export const Public = (): CustomDecorator => SetMetadata(PUBLIC_KEY, true);
