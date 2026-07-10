import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
} from "class-validator";
import { PaginationQueryDto } from "../common/dto/pagination-query.dto";

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

function HasSelectedAudienceTargets(validationOptions?: ValidationOptions) {
  return (target: object, propertyName: string) => {
    registerDecorator({
      name: "hasSelectedAudienceTargets",
      target: target.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments) {
          const dto = args.object as SaveAnnouncementDto;
          return (
            dto.audience !== "selected" ||
            (Array.isArray(value) && value.length > 0)
          );
        },
      },
    });
  };
}

export class ListAnnouncementsQuery extends PaginationQueryDto {
  @IsOptional()
  @IsIn(["all", "draft", "published"])
  status?: "all" | "draft" | "published";
}

export class SaveAnnouncementDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  content: string;

  @IsIn(["all", "selected"])
  audience: "all" | "selected";

  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(5000)
  @HasSelectedAudienceTargets({ message: "定向公告至少需要选择一个用户" })
  @IsMongoId({ each: true })
  targetUserIds: string[];
}
