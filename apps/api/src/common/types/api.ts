import { Types } from "mongoose";

export function objectId(value: string | Types.ObjectId) {
  return typeof value === "string" ? new Types.ObjectId(value) : value;
}

export function idOf(value: { _id: Types.ObjectId } | Types.ObjectId) {
  return value instanceof Types.ObjectId
    ? value.toString()
    : value._id.toString();
}

export type PageQuery = {
  page?: number;
  limit?: number;
};

function positiveInteger(value: unknown, fallback: number, maximum?: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
    return fallback;
  }
  return maximum === undefined ? parsed : Math.min(parsed, maximum);
}

export function pagination(query: PageQuery) {
  const page = positiveInteger(query.page, 1);
  const limit = positiveInteger(query.limit, 10, 100);
  return { page, limit, skip: (page - 1) * limit };
}

export function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
