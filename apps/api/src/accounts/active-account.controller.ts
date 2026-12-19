import { Controller, Get, Inject } from '@nestjs/common';
import { ActiveAccountService } from './active-account.service';

/**
 * The web app asks this who it is reading, and every screen follows the answer.
 * No permission decorator: the guard still resolves the session, and the answer
 * is only an id and a name, not account data.
 */
@Controller('accounts')
export class ActiveAccountController {
  constructor(@Inject(ActiveAccountService) private readonly accounts: ActiveAccountService) {}

  @Get('active')
  active() {
    return this.accounts.active();
  }
}
