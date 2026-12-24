import { Body, Controller, Post, UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { safeEqual } from './admin-session';

@Controller('admin/auth')
export class AdminAuthController {
  @Post('login')
  login(@Body() body: { email: string; password: string }) {
    const email = String(body?.email || '').trim();
    const password = String(body?.password || '');
    const expectedEmail = process.env.ADMIN_EMAIL || '';
    const expectedPassword = process.env.ADMIN_PASSWORD || '';
    if (!expectedEmail || !expectedPassword) {
      throw new UnauthorizedException('Admin login is not configured');
    }
    const emailOk = safeEqual(email.toLowerCase(), expectedEmail.trim().toLowerCase());
    const passwordOk = safeEqual(password, expectedPassword);
    if (!emailOk || !passwordOk) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const secret = process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_API_KEY;
    if (!secret) {
      throw new UnauthorizedException('Admin session secret is not configured');
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const payloadB64 = Buffer.from(JSON.stringify({ sub: email, iat: nowSec, exp: nowSec + 12 * 60 * 60 })).toString('base64url');
    const sig = createHmac('sha256', secret).update(payloadB64).digest('base64url');
    return {
      success: true,
      token: `dcp1.${payloadB64}.${sig}`,
    };
  }
}
