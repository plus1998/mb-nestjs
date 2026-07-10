import { Transform } from "class-transformer";
import {
  IsByteLength,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { PaginationQueryDto } from "../common/dto/pagination-query.dto";

const usernamePattern = /^[a-zA-Z0-9_]{3,32}$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;
const trimOptional = ({ value }: { value: unknown }) => {
  const trimmed = typeof value === "string" ? value.trim() : value;
  return trimmed === "" ? undefined : trimmed;
};

export class ListUsersQuery extends PaginationQueryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(64)
  keyword?: string;
}

export class CreateUserDto {
  @IsString()
  @Matches(usernamePattern, {
    message: "用户名只能包含 3-32 位字母、数字和下划线",
  })
  username: string;

  @IsString()
  @MinLength(8)
  @IsByteLength(1, 72, { message: "密码的 UTF-8 编码不能超过 72 字节" })
  password: string;

  @IsIn(["admin", "user"])
  role: "admin" | "user";

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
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
  @MinLength(8)
  @IsByteLength(1, 72, { message: "密码的 UTF-8 编码不能超过 72 字节" })
  password: string;
}

export class UpdateProfileDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  nickname: string;

  @IsOptional()
  @Transform(trimOptional)
  @IsUrl({ require_tld: false })
  @MaxLength(400)
  avatar?: string;
}
