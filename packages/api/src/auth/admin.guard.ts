import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const auth = request.headers.authorization;
    // Temporary check — replace with real JWT validation
    if (auth === 'Bearer temp-admin-token') {
      return true;
    }
    throw new UnauthorizedException();
  }
}
