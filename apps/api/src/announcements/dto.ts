import { IsArray, IsIn, IsMongoId, IsOptional, IsString, MaxLength } from "class-validator";

export class ListAnnouncementsQuery {
  @IsOptional()
  page?: number;

  @IsOptional()
  limit?: number;

  @IsOptional()
  @IsIn(["all", "draft", "published"])
  status?: "all" | "draft" | "published";
}

export class SaveAnnouncementDto {
  @IsString()
  @MaxLength(120)
  title: string;

  @IsString()
  @MaxLength(4000)
  content: string;

  @IsIn(["all", "selected"])
  audience: "all" | "selected";

  @IsArray()
  @IsMongoId({ each: true })
  targetUserIds: string[];
}
