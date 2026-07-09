import { useCallback, useEffect, useState } from "react";
import { App as AntApp, ConfigProvider, Spin } from "antd";
import zhCN from "antd/locale/zh_CN";
import { AuthPage } from "./pages/AuthPage";
import { DashboardShell } from "./pages/DashboardShell";
import { api, SessionPayload } from "./lib/api";

export function App() {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<SessionPayload | null>("/auth/me");
      setSession(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession().catch(() => setLoading(false));
  }, [loadSession]);

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: "#6366f1",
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
            colorPrimary: "#6366f1",
            colorPrimaryHover: "#4f46e5",
          },
          Input: {
            controlHeightLG: 48,
            borderRadiusLG: 12,
            colorBgContainer: "#f8fafc",
            activeBorderColor: "#6366f1",
            hoverBorderColor: "#818cf8",
          },
          Tabs: {
            itemColor: "#64748b",
            itemSelectedColor: "#6366f1",
            itemHoverColor: "#6366f1",
            titleFontSize: 16,
          },
          Table: {
            headerBg: "#f8fafc",
          },
        },
      }}
    >
      <AntApp>
        {loading ? (
          <div className="boot-screen">
            <Spin size="large" />
          </div>
        ) : session ? (
          <DashboardShell session={session} onSessionChange={setSession} />
        ) : (
          <AuthPage onAuthenticated={setSession} />
        )}
      </AntApp>
    </ConfigProvider>
  );
}
