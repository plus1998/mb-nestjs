import { Body, Controller, Get, Post, Req, UseGuards } from "@nestjs/common";
import { Request } from "express";
import { RateLimit } from "../common/decorators/rate-limit.decorator";
import { RateLimitGuard } from "../common/guards/rate-limit.guard";
import { AuthService } from "./auth.service";
import { LoginDto, RegisterDto } from "./dto";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("register")
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: "auth-register",
    limit: 5,
    windowSeconds: 60 * 60,
    account: { fields: ["tenantSlug"], limit: 3 },
  })
  register(@Body() dto: RegisterDto, @Req() request: Request) {
    return this.authService.register(dto, request);
  }

  @Post("login")
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: "auth-login",
    limit: 10,
    windowSeconds: 60,
    account: { fields: ["tenantSlug", "username"], limit: 10 },
  })
  login(@Body() dto: LoginDto, @Req() request: Request) {
    return this.authService.login(dto, request);
  }

  @Get("me")
  me(@Req() request: Request) {
    return this.authService.me(request);
  }

  @Post("logout")
  logout(@Req() request: Request) {
    return this.authService.logout(request);
  }
}
