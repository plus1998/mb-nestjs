import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { SessionAccessService } from "../services/session-access.service";

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly sessionAccessService: SessionAccessService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    await this.sessionAccessService.requireActiveUser(request);
    return true;
  }
}
