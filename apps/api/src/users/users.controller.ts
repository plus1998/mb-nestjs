import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AdminGuard } from "../common/guards/admin.guard";
import { SessionGuard } from "../common/guards/session.guard";
import { ParseMongoIdPipe } from "../common/pipes/parse-mongo-id.pipe";
import type { SessionUser } from "../common/types/session";
import {
  CreateUserDto,
  ListUsersQuery,
  ResetPasswordDto,
  UpdateProfileDto,
  UpdateRoleDto,
  UpdateStatusDto,
} from "./dto";
import { UsersService } from "./users.service";

@UseGuards(SessionGuard)
@Controller()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get("users")
  @UseGuards(AdminGuard)
  list(@CurrentUser() current: SessionUser, @Query() query: ListUsersQuery) {
    return this.usersService.list(current, query);
  }

  @Post("users")
  @UseGuards(AdminGuard)
  create(@CurrentUser() current: SessionUser, @Body() dto: CreateUserDto) {
    return this.usersService.create(current, dto);
  }

  @Patch("users/:id/role")
  @UseGuards(AdminGuard)
  updateRole(
    @CurrentUser() current: SessionUser,
    @Param("id", ParseMongoIdPipe) id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.usersService.updateRole(current, id, dto.role);
  }

  @Patch("users/:id/status")
  @UseGuards(AdminGuard)
  updateStatus(
    @CurrentUser() current: SessionUser,
    @Param("id", ParseMongoIdPipe) id: string,
    @Body() dto: UpdateStatusDto,
  ) {
    return this.usersService.updateStatus(current, id, dto.status);
  }

  @Patch("users/:id/password")
  @UseGuards(AdminGuard)
  resetPassword(
    @CurrentUser() current: SessionUser,
    @Param("id", ParseMongoIdPipe) id: string,
    @Body() dto: ResetPasswordDto,
  ) {
    return this.usersService.resetPassword(current, id, dto.password);
  }

  @Get("profile")
  profile(@CurrentUser() current: SessionUser) {
    return this.usersService.profile(current);
  }

  @Patch("profile")
  updateProfile(
    @CurrentUser() current: SessionUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(current, dto);
  }
}
