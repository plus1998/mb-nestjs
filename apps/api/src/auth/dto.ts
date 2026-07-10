import { Transform } from "class-transformer";
import {
  IsByteLength,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

const slugPattern = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const usernamePattern = /^[a-zA-Z0-9_]{3,32}$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class RegisterDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  tenantName: string;

  @IsString()
  @Matches(slugPattern, { message: "租户标识只能包含小写字母、数字和短横线" })
  tenantSlug: string;

  @IsString()
  @Matches(usernamePattern, {
    message: "用户名只能包含 3-32 位字母、数字和下划线",
  })
  username: string;

  @IsString()
  @MinLength(8)
  @IsByteLength(1, 72, { message: "密码的 UTF-8 编码不能超过 72 字节" })
  password: string;
}

export class LoginDto {
  @IsString()
  @Matches(slugPattern, { message: "租户标识格式不正确" })
  tenantSlug: string;

  @IsString()
  @Matches(usernamePattern, { message: "用户名格式不正确" })
  username: string;

  // 登录必须兼容历史上已接受的 6-7 位密码，以及曾被 bcrypt 截断的多字节密码。
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password: string;
}
