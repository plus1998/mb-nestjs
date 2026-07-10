import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/mongoose";
import bcrypt from "bcrypt";
import { Request } from "express";
import { ClientSession, Connection, Model, Types } from "mongoose";
import { Tenant, TenantDocument } from "../tenants/schemas/tenant.schema";
import {
  TenantSetting,
  TenantSettingDocument,
} from "../settings/schemas/tenant-setting.schema";
import { User, UserDocument } from "../users/schemas/user.schema";
import { RegisterDto, LoginDto } from "./dto";

@Injectable()
export class AuthService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(Tenant.name)
    private readonly tenantModel: Model<TenantDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(TenantSetting.name)
    private readonly tenantSettingModel: Model<TenantSettingDocument>,
  ) {}

  async register(dto: RegisterDto, request: Request) {
    const slug = dto.tenantSlug.toLowerCase();
    const username = dto.username.toLowerCase();

    if (await this.tenantModel.exists({ slug })) {
      throw new ConflictException("租户标识已存在");
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    let result: { tenant: TenantDocument; user: UserDocument };
    try {
      result = await this.connection.transaction(async (session) => {
        const exists = await this.tenantModel.exists({ slug }).session(session);
        if (exists) {
          throw new ConflictException("租户标识已存在");
        }

        const [tenant] = await this.tenantModel.create(
          [{ name: dto.tenantName, slug, status: "active" }],
          { session },
        );

        const [user] = await this.userModel.create(
          [
            {
              tenantId: tenant._id,
              username,
              passwordHash,
              role: "admin",
              status: "active",
              profile: { nickname: username, avatar: "" },
            },
          ],
          { session },
        );

        await this.ensureTenantSetting(tenant._id, dto.tenantName, session);
        return { tenant, user };
      });
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        throw new ConflictException("租户标识已存在");
      }
      throw error;
    }

    await this.attachSession(request, result.user, result.tenant);
    return this.mePayload(result.user, result.tenant);
  }

  async login(dto: LoginDto, request: Request) {
    const tenant = await this.tenantModel.findOne({
      slug: dto.tenantSlug.toLowerCase(),
    });
    if (!tenant || tenant.status !== "active") {
      throw new UnauthorizedException("租户或账号不存在");
    }

    const user = await this.userModel
      .findOne({ tenantId: tenant._id, username: dto.username.toLowerCase() })
      .select("+passwordHash");

    if (!user) {
      throw new UnauthorizedException("租户或账号不存在");
    }
    if (user.status !== "active") {
      throw new ForbiddenException("账号已被禁用");
    }

    const matched = await bcrypt.compare(dto.password, user.passwordHash);
    if (!matched) {
      throw new UnauthorizedException("租户或账号不存在");
    }

    await this.attachSession(request, user, tenant);
    return this.mePayload(user, tenant);
  }

  async me(request: Request) {
    const sessionUser = request.session.user;
    if (
      !sessionUser ||
      !Types.ObjectId.isValid(sessionUser.tenantId) ||
      !Types.ObjectId.isValid(sessionUser.id)
    ) {
      if (sessionUser) await this.destroySession(request);
      return null;
    }

    const tenantId = new Types.ObjectId(sessionUser.tenantId);
    const userId = new Types.ObjectId(sessionUser.id);
    const [tenant, user] = await Promise.all([
      this.tenantModel.findOne({ _id: tenantId, status: "active" }),
      this.userModel.findOne({
        _id: userId,
        tenantId,
        status: "active",
      }),
    ]);

    if (
      !tenant ||
      !user ||
      sessionUser.authVersion !== (user.authVersion ?? 0)
    ) {
      await this.destroySession(request);
      return null;
    }

    request.session.user = {
      id: user._id.toString(),
      tenantId: tenant._id.toString(),
      tenantSlug: tenant.slug,
      username: user.username,
      role: user.role,
      authVersion: user.authVersion ?? 0,
    };

    return this.mePayload(user, tenant);
  }

  async logout(request: Request) {
    await this.destroySession(request);
    return { ok: true };
  }

  private async ensureTenantSetting(
    tenantId: Types.ObjectId,
    displayName: string,
    session?: ClientSession,
  ) {
    await this.tenantSettingModel.updateOne(
      { tenantId },
      {
        $setOnInsert: {
          tenantId,
          displayName,
          primaryColor: "#0f766e",
          allowUserSelfProfile: true,
          feishuNotifyEnabled: false,
        },
      },
      { upsert: true, session },
    );
  }

  private async attachSession(
    request: Request,
    user: UserDocument,
    tenant: TenantDocument,
  ) {
    await new Promise<void>((resolve, reject) => {
      request.session.regenerate((error) =>
        error ? reject(error) : resolve(),
      );
    });

    request.session.user = {
      id: user._id.toString(),
      tenantId: tenant._id.toString(),
      tenantSlug: tenant.slug,
      username: user.username,
      role: user.role,
      authVersion: user.authVersion ?? 0,
    };

    await new Promise<void>((resolve, reject) => {
      request.session.save((error) => (error ? reject(error) : resolve()));
    });
  }

  private async destroySession(request: Request) {
    await new Promise<void>((resolve, reject) => {
      request.session.destroy((error) => (error ? reject(error) : resolve()));
    });
  }

  private isDuplicateKey(error: unknown) {
    return Boolean(
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === 11000,
    );
  }

  private mePayload(user: UserDocument, tenant: TenantDocument) {
    return {
      user: {
        id: user._id.toString(),
        username: user.username,
        role: user.role,
        status: user.status,
        profile: user.profile || {},
      },
      tenant: {
        id: tenant._id.toString(),
        name: tenant.name,
        slug: tenant.slug,
      },
    };
  }
}
