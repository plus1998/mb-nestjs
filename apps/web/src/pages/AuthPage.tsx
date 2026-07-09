import { useState } from "react";
import {
  App,
  Button,
  Card,
  Form,
  Input,
  Tabs,
  Typography,
} from "antd";
import { LockOutlined, ShopOutlined, UserOutlined } from "@ant-design/icons";
import { api, SessionPayload } from "../lib/api";
import logo from "../assets/logo.svg";

const { Text, Title } = Typography;

type AuthMode = "login" | "register";

type LoginValues = {
  tenantSlug: string;
  username: string;
  password: string;
};

type RegisterValues = LoginValues & {
  tenantName: string;
};

export function AuthPage({ onAuthenticated }: { onAuthenticated: (session: SessionPayload) => void }) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [loading, setLoading] = useState(false);
  const { message } = App.useApp();
  const [form] = Form.useForm();

  const submit = async (values: LoginValues | RegisterValues) => {
    setLoading(true);
    try {
      const session =
        mode === "login"
          ? await api<SessionPayload>("/auth/login", { method: "POST", body: values })
          : await api<SessionPayload>("/auth/register", { method: "POST", body: values });
      message.success(mode === "login" ? "欢迎回来" : "租户已创建");
      onAuthenticated(session);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "认证失败");
    } finally {
      setLoading(false);
    }
  };

  const commonItems = (
    <>
      {mode === "register" && (
        <Form.Item
          name="tenantName"
          rules={[{ required: true, message: "请输入租户名称" }]}
        >
          <Input size="large" variant="filled" prefix={<ShopOutlined className="text-gray-400" />} placeholder="租户名称" />
        </Form.Item>
      )}
      <Form.Item
        name="tenantSlug"
        rules={[
          { required: true, message: "请输入租户标识" },
          {
            pattern: /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/,
            message: "仅支持小写字母、数字和短横线",
          },
        ]}
      >
        <Input size="large" variant="filled" prefix={<ShopOutlined className="text-gray-400" />} placeholder="租户标识" />
      </Form.Item>
      <Form.Item
        name="username"
        rules={[
          { required: true, message: "请输入用户名" },
          {
            pattern: /^[a-zA-Z0-9_]{3,32}$/,
            message: "3-32 位字母、数字或下划线",
          },
        ]}
      >
        <Input size="large" variant="filled" prefix={<UserOutlined className="text-gray-400" />} placeholder="用户名" />
      </Form.Item>
      <Form.Item
        name="password"
        rules={[
          { required: true, message: "请输入密码" },
          { min: 6, message: "密码至少 6 位" },
        ]}
      >
        <Input.Password size="large" variant="filled" prefix={<LockOutlined className="text-gray-400" />} placeholder="密码" />
      </Form.Item>
    </>
  );

  const tabItems = [
    {
      key: "login",
      label: "登录",
      children: (
        <div className="fade-in pt-4">
          <Form form={form} layout="vertical" requiredMark={false} onFinish={submit}>
            {commonItems}
            <Form.Item>
              <Button type="primary" htmlType="submit" size="large" block loading={loading} className="shadow-md">
                立即登录
              </Button>
            </Form.Item>
            <div className="auth-footnote">
              <Text type="secondary">忘记密码？ <a>找回密码</a></Text>
            </div>
          </Form>
        </div>
      ),
    },
    {
      key: "register",
      label: "注册",
      children: (
        <div className="fade-in pt-4">
          <Form form={form} layout="vertical" requiredMark={false} onFinish={submit}>
            {commonItems}
            <Form.Item>
              <Button type="primary" htmlType="submit" size="large" block loading={loading} className="shadow-md">
                创建租户
              </Button>
            </Form.Item>
            <div className="auth-footnote">
              <Text type="secondary">注册即代表同意 <a>服务条款</a> 和 <a>隐私政策</a></Text>
            </div>
          </Form>
        </div>
      ),
    },
  ];

  return (
    <div className="bg-gradient">
      <Card className="glass-effect shadow-2xl auth-card" variant="borderless">
        <div className="auth-card-heading">
          <img src={logo} alt="MB Admin" />
          <Title level={3}>MB Admin</Title>
          <Text type="secondary">新一代多租户后台管理系统</Text>
        </div>

        <Tabs
          activeKey={mode}
          items={tabItems}
          centered
          size="large"
          indicator={{ size: (origin) => origin - 20, align: "center" }}
          onChange={(key) => {
            setMode(key as AuthMode);
            form.resetFields();
          }}
        />
      </Card>
    </div>
  );
}
