import { IsIn, IsOptional, IsString, IsUrl, Matches, MaxLength, MinLength } from "class-validator";

const usernamePattern = /^[a-zA-Z0-9_]{3,32}$/;

export class ListUsersQuery {
  @IsOptional()
  page?: number;

  @IsOptional()
  limit?: number;

  @IsOptional()
  @IsString()
  keyword?: string;
}

export class CreateUserDto {
  @IsString()
  @Matches(usernamePattern, { message: "用户名只能包含 3-32 位字母、数字和下划线" })
  username: string;

  @IsString()
  @MinLength(6)
  @MaxLength(72)
  password: string;

  @IsIn(["admin", "user"])
  role: "admin" | "user";

  @IsOptional()
  @IsString()
  @MaxLength(60)
  nickname?: string;
}

export class UpdateRoleDto {
  @IsIn(["admin", "user"])
  role: "admin" | "user";
}

export class UpdateStatusDto {
  @IsIn(["active", "disabled"])
  status: "active" | "disabled";
}

export class ResetPasswordDto {
  @IsString()
  @MinLength(6)
  @MaxLength(72)
  password: string;
}

export class UpdateProfileDto {
  @IsString()
  @MaxLength(60)
  nickname: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  @MaxLength(400)
  avatar?: string;
}
