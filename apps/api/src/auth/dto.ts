import { IsNotEmpty, IsString, Matches, MaxLength, MinLength } from "class-validator";

const slugPattern = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const usernamePattern = /^[a-zA-Z0-9_]{3,32}$/;

export class RegisterDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  tenantName: string;

  @IsString()
  @Matches(slugPattern, { message: "租户标识只能包含小写字母、数字和短横线" })
  tenantSlug: string;

  @IsString()
  @Matches(usernamePattern, { message: "用户名只能包含 3-32 位字母、数字和下划线" })
  username: string;

  @IsString()
  @MinLength(6)
  @MaxLength(72)
  password: string;
}

export class LoginDto {
  @IsString()
  @Matches(slugPattern, { message: "租户标识格式不正确" })
  tenantSlug: string;

  @IsString()
  @Matches(usernamePattern, { message: "用户名格式不正确" })
  username: string;

  @IsString()
  @MinLength(6)
  @MaxLength(72)
  password: string;
}
