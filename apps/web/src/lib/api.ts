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

export type TenantSettingsPayload = {
  displayName: string;
  primaryColor: string;
  allowUserSelfProfile: boolean;
  feishuNotifyEnabled: boolean;
};

type ApiErrorInit<TPayload> = {
  status?: number;
  code?: unknown;
  payload: TPayload;
  cause?: unknown;
};

export class ApiError<TPayload = unknown> extends Error {
  readonly status?: number;
  readonly code?: unknown;
  readonly payload: TPayload;

  constructor(
    message: string,
    { status, code, payload, cause }: ApiErrorInit<TPayload>,
  ) {
    super(message, { cause });
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
};

type UnauthorizedListener = (error: ApiError) => void;

const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onUnauthorized(listener: UnauthorizedListener) {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(error: ApiError) {
  for (const listener of unauthorizedListeners) {
    listener(error);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function errorMessage(payload: unknown, statusText: string) {
  if (isRecord(payload) && "message" in payload) {
    const { message } = payload;
    if (Array.isArray(message)) {
      return message.map(String).join("，");
    }
    if (message !== undefined && message !== null) {
      return String(message);
    }
  }

  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }

  return statusText || "请求失败";
}

async function readPayload(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return undefined;
  }

  const text = await response.text();
  if (!text) {
    return undefined;
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return text;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export async function api<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const hasBody = options.body !== undefined;
  let response: Response;

  try {
    response = await fetch(path.startsWith("/api") ? path : `/api${path}`, {
      ...options,
      credentials: "include",
      headers: {
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
      body: hasBody ? JSON.stringify(options.body) : undefined,
    });
  } catch (cause) {
    throw new ApiError("网络请求失败，请检查网络连接后重试", {
      code: "NETWORK_ERROR",
      payload: undefined,
      cause,
    });
  }

  let payload: unknown;
  try {
    payload = await readPayload(response);
  } catch (cause) {
    const error = new ApiError("读取服务器响应失败，请重试", {
      status: response.status,
      code: "RESPONSE_READ_ERROR",
      payload: undefined,
      cause,
    });
    if (response.status === 401) {
      notifyUnauthorized(error);
    }
    throw error;
  }

  if (!response.ok) {
    const error = new ApiError(errorMessage(payload, response.statusText), {
      status: response.status,
      code: isRecord(payload) ? payload.code : undefined,
      payload,
    });

    if (response.status === 401) {
      notifyUnauthorized(error);
    }

    throw error;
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
