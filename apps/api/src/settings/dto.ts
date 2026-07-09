import { IsBoolean, IsHexColor, IsString, MaxLength } from "class-validator";

export class UpdateTenantSettingDto {
  @IsString()
  @MaxLength(80)
  displayName: string;

  @IsHexColor()
  primaryColor: string;

  @IsBoolean()
  allowUserSelfProfile: boolean;

  @IsBoolean()
  feishuNotifyEnabled: boolean;
}
