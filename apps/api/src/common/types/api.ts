import { Types } from "mongoose";

export function objectId(value: string | Types.ObjectId) {
  return typeof value === "string" ? new Types.ObjectId(value) : value;
}

export function idOf(value: { _id: Types.ObjectId } | Types.ObjectId) {
  return value instanceof Types.ObjectId ? value.toString() : value._id.toString();
}

export type PageQuery = {
  page?: number;
  limit?: number;
};

export function pagination(query: PageQuery) {
  const page = Math.max(Number(query.page || 1), 1);
  const limit = Math.min(Math.max(Number(query.limit || 10), 1), 100);
  return { page, limit, skip: (page - 1) * limit };
}
