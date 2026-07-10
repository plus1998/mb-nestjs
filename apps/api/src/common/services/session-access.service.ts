import { Injectable, UnauthorizedException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { Request } from "express";
import { Model, Types } from "mongoose";
import { Tenant, TenantDocument } from "../../tenants/schemas/tenant.schema";
import { User, UserDocument } from "../../users/schemas/user.schema";
import type { SessionUser } from "../types/session";

@Injectable()
export class SessionAccessService {
  constructor(
    @InjectModel(Tenant.name)
    private readonly tenantModel: Model<TenantDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  async requireActiveUser(request: Request): Promise<SessionUser> {
    const current = request.session.user;
    if (
      !current ||
      !Types.ObjectId.isValid(current.id) ||
      !Types.ObjectId.isValid(current.tenantId)
    ) {
      await this.destroySession(request);
      throw new UnauthorizedException("请先登录");
    }

    const tenantId = new Types.ObjectId(current.tenantId);
    const userId = new Types.ObjectId(current.id);
    const [tenant, user] = await Promise.all([
      this.tenantModel
        .findOne({ _id: tenantId, status: "active" })
        .lean(),
      this.userModel
        .findOne({
          _id: userId,
          tenantId,
          status: "active",
        })
        .lean(),
    ]);

    const authVersion = user?.authVersion ?? 0;
    if (!tenant || !user || current.authVersion !== authVersion) {
      await this.destroySession(request);
      throw new UnauthorizedException("登录状态已失效");
    }

    const refreshed: SessionUser = {
      id: user._id.toString(),
      tenantId: tenant._id.toString(),
      tenantSlug: tenant.slug,
      username: user.username,
      role: user.role,
      authVersion,
    };
    request.session.user = refreshed;
    return refreshed;
  }

  private async destroySession(request: Request) {
    if (!request.session) return;
    await new Promise<void>((resolve) => {
      request.session.destroy(() => resolve());
    });
  }
}
