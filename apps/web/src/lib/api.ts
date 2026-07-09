export type Role = "admin" | "user";
export type Status = "active" | "disabled";

export type SessionPayload = {
  user: {
    id: string;
    username: string;
    role: Role;
    status: Status;
    profile: {
      nickname?: string;
      avatar?: string;
    };
  };
  tenant: {
    id: string;
    name: string;
    slug: string;
  };
};

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
};

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetch(path.startsWith("/api") ? path : `/api${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message =
      typeof payload === "object" && payload && "message" in payload
        ? Array.isArray(payload.message)
          ? payload.message.join("，")
          : String(payload.message)
        : typeof payload === "string"
          ? payload
          : "请求失败";
    throw new Error(message);
  }

  return payload as T;
}

export function toQuery(params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      query.set(key, String(value));
    }
  }
  const value = query.toString();
  return value ? `?${value}` : "";
}
