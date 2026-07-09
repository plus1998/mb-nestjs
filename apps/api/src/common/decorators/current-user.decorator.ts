import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { Request } from "express";
import type { SessionUser } from "../types/session";

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const request = ctx.switchToHttp().getRequest<Request>();
  return request.session.user as SessionUser;
});
