import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import bcrypt from "bcrypt";
import { Model, Types } from "mongoose";
import type { SessionUser } from "../common/types/session";
import { objectId, pagination } from "../common/types/api";
import { User, UserDocument, UserRole, UserStatus } from "./schemas/user.schema";
import { CreateUserDto, ListUsersQuery, UpdateProfileDto } from "./dto";

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private readonly userModel: Model<UserDocument>) {}

  async list(current: SessionUser, query: ListUsersQuery) {
    const { page, limit, skip } = pagination(query);
    const filter: Record<string, unknown> = { tenantId: objectId(current.tenantId) };

    if (query.keyword?.trim()) {
      filter.username = { $regex: query.keyword.trim(), $options: "i" };
    }

    const [items, total] = await Promise.all([
      this.userModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      this.userModel.countDocuments(filter),
    ]);

    return { page, limit, total, items: items.map((item) => this.toPayload(item)) };
  }

  async listActiveForTenant(tenantId: string) {
    const users = await this.userModel
      .find({ tenantId: objectId(tenantId), status: "active" })
      .sort({ username: 1 });
    return users.map((item) => this.toPayload(item));
  }

  async create(current: SessionUser, dto: CreateUserDto) {
    try {
      const passwordHash = await bcrypt.hash(dto.password, 12);
      const user = await this.userModel.create({
        tenantId: objectId(current.tenantId),
        username: dto.username.toLowerCase(),
        passwordHash,
        role: dto.role,
        status: "active",
        profile: { nickname: dto.nickname || dto.username, avatar: "" },
      });
      return this.toPayload(user);
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        throw new ConflictException("该租户下用户名已存在");
      }
      throw error;
    }
  }

  async updateRole(current: SessionUser, userId: string, role: UserRole) {
    const user = await this.findTenantUser(current.tenantId, userId);
    user.role = role;
    await user.save();
    return this.toPayload(user);
  }

  async updateStatus(current: SessionUser, userId: string, status: UserStatus) {
    if (current.id === userId && status === "disabled") {
      throw new ForbiddenException("不能禁用当前登录账号");
    }

    const user = await this.findTenantUser(current.tenantId, userId);
    user.status = status;
    await user.save();
    return this.toPayload(user);
  }

  async resetPassword(current: SessionUser, userId: string, password: string) {
    const user = await this.findTenantUser(current.tenantId, userId);
    user.passwordHash = await bcrypt.hash(password, 12);
    await user.save();
    return { ok: true };
  }

  async profile(current: SessionUser) {
    const user = await this.findTenantUser(current.tenantId, current.id);
    return this.toPayload(user);
  }

  async updateProfile(current: SessionUser, dto: UpdateProfileDto) {
    const user = await this.findTenantUser(current.tenantId, current.id);
    user.profile = {
      nickname: dto.nickname,
      avatar: dto.avatar || "",
    };
    await user.save();
    return this.toPayload(user);
  }

  async countActive(tenantId: string) {
    return this.userModel.countDocuments({ tenantId: objectId(tenantId), status: "active" });
  }

  private async findTenantUser(tenantId: string, userId: string) {
    if (!Types.ObjectId.isValid(userId)) {
      throw new NotFoundException("用户不存在");
    }
    const user = await this.userModel.findOne({ _id: objectId(userId), tenantId: objectId(tenantId) });
    if (!user) {
      throw new NotFoundException("用户不存在");
    }
    return user;
  }

  private toPayload(user: UserDocument) {
    return {
      id: user._id.toString(),
      username: user.username,
      role: user.role,
      status: user.status,
      profile: user.profile || {},
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private isDuplicateKey(error: unknown) {
    return Boolean(error && typeof error === "object" && "code" in error && error.code === 11000);
  }
}
