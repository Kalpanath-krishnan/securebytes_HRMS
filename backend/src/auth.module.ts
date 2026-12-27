import { CanActivate, Controller, ExecutionContext, Get, Body, HttpCode, Injectable,
  Module, Post, Req, SetMetadata } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthService, LoginDto, sessionSeconds } from './auth.service';
import { PrismaService } from './prisma.service';
import { settings } from './config';

export type SessionRequest = {
  headers: { authorization?: string };
  user: Awaited<ReturnType<AuthService['identity']>>;
};

@Injectable()
class SessionGuard implements CanActivate {
  constructor(private auth: AuthService, private reflector: Reflector) {}
  async canActivate(context: ExecutionContext) {
    const access = this.reflector.getAllAndOverride<string>('access', [
      context.getHandler(), context.getClass(),
    ]);
    if (access === 'public') return true;
    if (access !== 'self' && access !== 'directory') return false;
    const request = context.switchToHttp().getRequest<SessionRequest>();
    request.user = await this.auth.identity(request.headers.authorization);
    return true;
  }
}

@Controller('auth')
class AuthController {
  constructor(private auth: AuthService) {}

  @Post('login') @HttpCode(200) @SetMetadata('access', 'public')
  login(@Body() body: LoginDto) { return this.auth.login(body); }

  @Get('me') @SetMetadata('access', 'self')
  me(@Req() request: SessionRequest) { return request.user; }

  @Post('logout') @HttpCode(204) @SetMetadata('access', 'self')
  logout(@Req() request: SessionRequest) { return this.auth.logout(request.headers.authorization); }
}

@Controller()
class HealthController {
  @Get('health') @SetMetadata('access', 'public')
  health() { return { status: 'ok' }; }
}

@Module({
  imports: [JwtModule.registerAsync({ useFactory: () => ({
    secret: settings().secret,
    signOptions: { algorithm: 'HS256' as const, expiresIn: sessionSeconds, issuer: 'securebytes', audience: 'hrms' },
    verifyOptions: { algorithms: ['HS256' as const], issuer: 'securebytes', audience: 'hrms' }
  }) })],
  controllers: [AuthController, HealthController],
  providers: [PrismaService, AuthService, { provide: APP_GUARD, useClass: SessionGuard }],
  exports: [PrismaService]
})
export class AuthModule {}
