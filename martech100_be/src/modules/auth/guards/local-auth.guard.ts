import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/** Runs LocalStrategy against the login request body (email/password). */
@Injectable()
export class LocalAuthGuard extends AuthGuard('local') {}
