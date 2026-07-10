import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
} from "@nestjs/common";
import type { Response } from "express";
import { Error as MongooseError } from "mongoose";

@Catch(MongooseError.ValidationError, MongooseError.CastError)
export class MongooseValidationFilter implements ExceptionFilter {
  catch(
    exception: MongooseError.ValidationError | MongooseError.CastError,
    host: ArgumentsHost,
  ) {
    const response = host.switchToHttp().getResponse<Response>();
    const error = new BadRequestException(
      exception instanceof MongooseError.CastError
        ? "请求参数格式不正确"
        : "请求数据校验失败",
    ).getResponse();
    response.status(400).json(error);
  }
}
