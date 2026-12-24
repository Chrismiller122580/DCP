import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { matchesAdminApiKey, verifyAdminSession } from './admin-session';

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const auth = String(request.headers.authorization || '');
    const adminKey = request.headers['x-admin-key'];
    const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';

    if (matchesAdminApiKey(typeof adminKey === 'string' ? adminKey : Array.isArray(adminKey) ? adminKey[0] : '')) {
      return true;
    }
    if (bearer && verifyAdminSession(bearer)) return true;
    if (matchesAdminApiKey(bearer)) return true;

    throw new UnauthorizedException();
  }
}
