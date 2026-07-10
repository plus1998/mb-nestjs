import { Transform } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsHexColor,
  IsNotEmpty,
  IsString,
  MaxLength,
} from "class-validator";

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class UpdateTenantSettingDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  displayName: string;

  @IsHexColor()
  primaryColor: string;

  @IsBoolean()
  allowUserSelfProfile: boolean;

  @Equals(false, { message: "飞书通知尚未实现，不能启用" })
  feishuNotifyEnabled: false;
}
