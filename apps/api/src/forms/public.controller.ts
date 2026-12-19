import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import { Public } from '../authz/public.decorator';
import { FormsService } from './forms.service';
import { PagesService } from './pages.service';

interface RawRequest {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
}

function header(request: RawRequest, name: string): string | null {
  const value = request.headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** No session, no cookie: everything here is protected by the six layers instead. */
@Controller()
export class PublicFormsController {
  constructor(
    @Inject(FormsService) private readonly forms: FormsService,
    @Inject(PagesService) private readonly pages: PagesService,
  ) {}

  @Public()
  @Get('p/:slug')
  page(@Param('slug') slug: string) {
    return this.pages.publicPage(slug);
  }

  @Public()
  @Get('f/:publicKey')
  form(@Param('publicKey') publicKey: string) {
    return this.forms.publicForm(publicKey);
  }

  @Public()
  @Post('f/:publicKey/submit')
  submit(@Param('publicKey') publicKey: string, @Body() body: Record<string, unknown>, @Req() request: RawRequest) {
    const host = header(request, 'x-forwarded-host') ?? header(request, 'host');
    return this.forms.submit(publicKey, body ?? {}, {
      origin: header(request, 'origin') ?? header(request, 'referer'),
      ip: header(request, 'x-forwarded-for')?.split(',')[0]?.trim() ?? request.ip ?? null,
      userAgent: header(request, 'user-agent'),
      host,
    });
  }
}
