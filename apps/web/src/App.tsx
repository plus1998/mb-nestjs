import { useCallback, useEffect, useMemo, useState } from "react";
import { App as AntApp, Button, ConfigProvider, Result, Spin } from "antd";
import type { ThemeConfig } from "antd";
import zhCN from "antd/locale/zh_CN";
import { AuthPage } from "./pages/AuthPage";
import { DashboardShell } from "./pages/DashboardShell";
import {
  api,
  ApiError,
  onUnauthorized,
  SessionPayload,
  TenantSettingsPayload,
} from "./lib/api";

const DEFAULT_PRIMARY_COLOR = "#6366f1";

type BootstrapError = {
  scope: "session" | "settings";
  error: unknown;
};

function isUnauthorized(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 401;
}

function describeError(error: unknown) {
  if (error instanceof ApiError) {
    const details = [
      error.status ? `HTTP ${error.status}` : undefined,
      typeof error.code === "string" || typeof error.code === "number"
        ? `错误码 ${error.code}`
        : undefined,
    ].filter(Boolean);
    return details.length
      ? `${error.message}（${details.join("，")}）`
      : error.message;
  }

  return error instanceof Error ? error.message : "发生未知错误";
}

export function App() {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [tenantSettings, setTenantSettings] =
    useState<TenantSettingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<BootstrapError | null>(
    null,
  );

  const clearSession = useCallback(() => {
    setSession(null);
    setTenantSettings(null);
    setBootstrapError(null);
    setLoading(false);
  }, []);

  const loadTenantSettings = useCallback(async () => {
    setLoading(true);
    setBootstrapError(null);
    try {
      setTenantSettings(await api<TenantSettingsPayload>("/settings"));
    } catch (error) {
      if (!isUnauthorized(error)) {
        setBootstrapError({ scope: "settings", error });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSession = useCallback(async () => {
    setLoading(true);
    setBootstrapError(null);
    try {
      const data = await api<SessionPayload | null>("/auth/me");
      if (!data) {
        setSession(null);
        setTenantSettings(null);
        return;
      }

      setSession(data);
      try {
        setTenantSettings(await api<TenantSettingsPayload>("/settings"));
      } catch (error) {
        if (!isUnauthorized(error)) {
          setBootstrapError({ scope: "settings", error });
        }
      }
    } catch (error) {
      if (!isUnauthorized(error)) {
        setBootstrapError({ scope: "session", error });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onUnauthorized(clearSession);
    void loadSession();
    return unsubscribe;
  }, [clearSession, loadSession]);

  const handleAuthenticated = useCallback(
    (nextSession: SessionPayload) => {
      setSession(nextSession);
      setTenantSettings(null);
      void loadTenantSettings();
    },
    [loadTenantSettings],
  );

  const handleSessionChange = useCallback(
    (nextSession: SessionPayload | null) => {
      setSession(nextSession);
      if (!nextSession) {
        setTenantSettings(null);
      }
    },
    [],
  );

  const primaryColor = tenantSettings?.primaryColor ?? DEFAULT_PRIMARY_COLOR;
  const theme = useMemo<ThemeConfig>(
    () => ({
      token: {
        colorPrimary: primaryColor,
        colorSuccess: "#10b981",
        colorWarning: "#f59e0b",
        colorError: "#ef4444",
        colorBgLayout: "#f8fafc",
        colorTextBase: "#1e293b",
        borderRadius: 8,
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'PingFang SC', 'Microsoft YaHei', sans-serif",
      },
      components: {
        Layout: {
          siderBg: "#ffffff",
          headerBg: "#ffffff",
        },
        Card: {
          borderRadiusLG: 24,
          boxShadowTertiary:
            "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
        },
        Button: {
          controlHeightLG: 48,
          fontSizeLG: 16,
          borderRadiusLG: 12,
          fontWeight: 600,
        },
        Input: {
          controlHeightLG: 48,
          borderRadiusLG: 12,
          colorBgContainer: "#f8fafc",
        },
        Tabs: {
          itemColor: "#64748b",
          titleFontSize: 16,
        },
        Table: {
          headerBg: "#f8fafc",
        },
      },
    }),
    [primaryColor],
  );

  const retry =
    bootstrapError?.scope === "settings" ? loadTenantSettings : loadSession;
  const errorTitle =
    bootstrapError?.scope === "settings"
      ? "无法加载租户设置"
      : "无法确认登录状态";

  return (
    <ConfigProvider locale={zhCN} theme={theme}>
      <AntApp>
        {loading ? (
          <div className="boot-screen">
            <Spin size="large" />
          </div>
        ) : bootstrapError ? (
          <div className="boot-screen">
            <Result
              status="error"
              title={errorTitle}
              subTitle={describeError(bootstrapError.error)}
              extra={
                <Button type="primary" onClick={() => void retry()}>
                  重试
                </Button>
              }
            />
          </div>
        ) : session && tenantSettings ? (
          <DashboardShell
            session={session}
            tenantSettings={tenantSettings}
            onSessionChange={handleSessionChange}
            onTenantSettingsChange={setTenantSettings}
          />
        ) : (
          <AuthPage onAuthenticated={handleAuthenticated} />
        )}
      </AntApp>
    </ConfigProvider>
  );
}
