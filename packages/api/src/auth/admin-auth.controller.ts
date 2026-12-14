import { Body, Controller, Post, UnauthorizedException } from '@nestjs/common';

@Controller('admin/auth')
export class AdminAuthController {
  @Post('login')
  login(@Body() body: { email: string; password: string }) {
    // Temporary login — change password immediately after first use
    if (
      body.email === 'Cortlandblackstone@gmail.com' &&
      body.password === '1234567'
    ) {
      return {
        success: true,
        token: 'temp-admin-token',
        message: 'Logged in. Change this password after first login.',
      };
    }
    throw new UnauthorizedException('Invalid credentials');
  }
}
