import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  App,
  Avatar,
  Badge,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Dropdown,
  Flex,
  Form,
  Input,
  Layout,
  List,
  Menu,
  Modal,
  Popconfirm,
  Progress,
  Radio,
  Row,
  Select,
  Space,
  Statistic,
  Switch,
  Table,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  BellOutlined,
  DashboardOutlined,
  FileTextOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
  SettingOutlined,
  TeamOutlined,
  UserOutlined,
} from "@ant-design/icons";
import {
  api,
  Role,
  SessionPayload,
  Status,
  TenantSettingsPayload,
  toQuery,
} from "../lib/api";
import defaultAvatar from "../assets/default-avatar.svg";
import logo from "../assets/logo.svg";

const { Header, Sider, Content } = Layout;
const { Text, Title } = Typography;

function avatarSrc(avatar?: string) {
  return avatar?.trim() || defaultAvatar;
}

type PageKey = "dashboard" | "users" | "announcements" | "settings" | "profile" | "security";

type DashboardSummary = {
  activeUsers: number;
  announcements: number;
  unreadNotifications: number;
  queues: {
    announcementDelivery?: Record<string, number>;
  };
};

type UserItem = {
  id: string;
  username: string;
  role: Role;
  status: Status;
  profile: { nickname?: string; avatar?: string };
  createdAt: string;
};

type AnnouncementItem = {
  id: string;
  title: string;
  content: string;
  status: "draft" | "published";
  audience: "all" | "selected";
  targetUserIds: string[];
  recipientCount: number;
  delivery: { pending: number; delivered: number; failed: number };
  createdAt: string;
  publishedAt?: string;
};

type AnnouncementSummary = {
  total: number;
  draft: number;
  published: number;
  pending: number;
  delivered: number;
  failed: number;
};

type NotificationItem = {
  id: string;
  title: string;
  content: string;
  type: "system" | "announcement";
  readAt?: string;
  createdAt: string;
};

type SettingsFormValues = Omit<TenantSettingsPayload, "feishuNotifyEnabled">;

export function DashboardShell({
  session,
  tenantSettings,
  onSessionChange,
  onTenantSettingsChange,
}: {
  session: SessionPayload;
  tenantSettings: TenantSettingsPayload;
  onSessionChange: (session: SessionPayload | null) => void;
  onTenantSettingsChange: (settings: TenantSettingsPayload) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [page, setPage] = useState<PageKey>(() => (localStorage.getItem("mb-page") as PageKey) || "dashboard");
  const { message } = App.useApp();

  const isAdmin = session.user.role === "admin";
  const menuItems = useMemo(
    () => [
      { key: "dashboard", icon: <DashboardOutlined />, label: "仪表盘" },
      ...(isAdmin ? [{ key: "users", icon: <TeamOutlined />, label: "用户管理" }] : []),
      ...(isAdmin ? [{ key: "announcements", icon: <FileTextOutlined />, label: "公告中心" }] : []),
      { key: "settings", icon: <SettingOutlined />, label: "系统设置" },
      { key: "security", icon: <SafetyCertificateOutlined />, label: "安全中心" },
    ],
    [isAdmin],
  );

  useEffect(() => {
    localStorage.setItem("mb-page", page);
  }, [page]);

  useEffect(() => {
    if (!isAdmin && (page === "users" || page === "announcements")) {
      setPage("dashboard");
    }
  }, [isAdmin, page]);

  const logout = async () => {
    await api("/auth/logout", { method: "POST" });
    message.success("已退出登录");
    onSessionChange(null);
  };

  const profileName = session.user.profile.nickname || session.user.username;

  return (
    <Layout className="admin-layout">
      <Sider
        width={240}
        collapsedWidth={80}
        collapsed={collapsed}
        trigger={null}
        className="admin-sider"
      >
        <div className="sider-brand">
          <img src={logo} alt={tenantSettings.displayName} />
          {!collapsed && (
            <div>
              <strong style={{ color: tenantSettings.primaryColor }}>
                {tenantSettings.displayName}
              </strong>
              <span>{session.tenant.name}</span>
            </div>
          )}
        </div>
        <Menu
          theme="light"
          mode="inline"
          selectedKeys={[page]}
          items={menuItems}
          onClick={({ key }) => setPage(key as PageKey)}
        />
      </Sider>

      <Layout>
        <Header className="admin-header">
          <Space>
            <Button
              type="text"
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => setCollapsed((value) => !value)}
            />
            <div>
              <Title level={4}>{pageTitle(page)}</Title>
            </div>
          </Space>

          <Space size={12}>
            <NotificationCenter />
            <Dropdown
              menu={{
                items: [
                  { key: "profile", icon: <UserOutlined />, label: "个人资料", onClick: () => setPage("profile") },
                  { key: "settings", icon: <SettingOutlined />, label: "系统设置", onClick: () => setPage("settings") },
                  { type: "divider" },
                  { key: "logout", icon: <LogoutOutlined />, label: "退出登录", danger: true, onClick: logout },
                ],
              }}
            >
              <button className="user-trigger" type="button">
                <Avatar src={avatarSrc(session.user.profile.avatar)} />
                <span className="home-user-name">{profileName}</span>
              </button>
            </Dropdown>
          </Space>
        </Header>

        <Content className="admin-content">
          {page === "dashboard" && (
            <DashboardPage
              session={session}
              tenantSettings={tenantSettings}
              setPage={setPage}
            />
          )}
          {page === "users" && isAdmin && <UsersPage currentUserId={session.user.id} />}
          {page === "announcements" && isAdmin && <AnnouncementsPage />}
          {page === "settings" && (
            <SettingsPage
              isAdmin={isAdmin}
              settings={tenantSettings}
              onSettingsChange={onTenantSettingsChange}
            />
          )}
          {page === "profile" && (
            <ProfilePage
              onProfileSaved={async () => {
                const next = await api<SessionPayload | null>("/auth/me");
                onSessionChange(next);
              }}
            />
          )}
          {page === "security" && <SecurityPage session={session} />}
        </Content>
      </Layout>
    </Layout>
  );
}

function pageTitle(page: PageKey) {
  const titles: Record<PageKey, string> = {
    dashboard: "仪表盘",
    users: "用户管理",
    announcements: "公告中心",
    settings: "系统设置",
    profile: "个人资料",
    security: "安全中心",
  };
  return titles[page];
}

function formatDate(value?: string) {
  return value ? new Date(value).toLocaleString("zh-CN") : "-";
}

function DashboardPage({
  session,
  tenantSettings,
  setPage,
}: {
  session: SessionPayload;
  tenantSettings: TenantSettingsPayload;
  setPage: (page: PageKey) => void;
}) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const { message } = App.useApp();

  const load = useCallback(async () => {
    try {
      setSummary(await api<DashboardSummary>("/dashboard/summary"));
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载仪表盘失败");
    }
  }, [message]);

  useEffect(() => {
    load();
  }, [load]);

  const queueTotal = Object.values(summary?.queues.announcementDelivery || {}).reduce(
    (total, value) => total + value,
    0,
  );

  return (
    <Flex vertical gap={18} className="page-stack">
      <Card className="hero-card" variant="borderless">
        <Row align="middle" gutter={[24, 24]}>
          <Col flex="1 1 420px">
            <Text className="hero-kicker">
              {tenantSettings.displayName} · {session.tenant.slug}
            </Text>
            <Title level={2}>早安，{session.user.profile.nickname || session.user.username}</Title>
            <Text>今天的租户空间已经就绪。</Text>
          </Col>
          <Col>
            <Space wrap>
              <Button type="primary" icon={<TeamOutlined />} onClick={() => setPage("users")}>
                用户管理
              </Button>
              <Button icon={<FileTextOutlined />} onClick={() => setPage("announcements")}>
                公告中心
              </Button>
            </Space>
          </Col>
        </Row>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} md={8}>
          <Card variant="borderless">
            <Statistic title="活跃用户" value={summary?.activeUsers || 0} prefix={<TeamOutlined />} />
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card variant="borderless">
            <Statistic title="公告数量" value={summary?.announcements || 0} prefix={<FileTextOutlined />} />
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card variant="borderless">
            <Statistic title="未读通知" value={summary?.unreadNotifications || 0} prefix={<BellOutlined />} />
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card
            title="当前租户投递概览"
            variant="borderless"
            extra={<Button size="small" onClick={load} icon={<ReloadOutlined />} />}
          >
            <Statistic title="公告投递任务" value={queueTotal} />
            <Progress
              percent={Math.min((summary?.queues.announcementDelivery?.completed || 0) * 10, 100)}
              showInfo={false}
            />
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card title="租户边界" variant="borderless">
            <Descriptions column={1} size="small">
              <Descriptions.Item label="租户">{session.tenant.name}</Descriptions.Item>
              <Descriptions.Item label="标识">{session.tenant.slug}</Descriptions.Item>
              <Descriptions.Item label="角色">
                <Tag color={session.user.role === "admin" ? "green" : "blue"}>{session.user.role}</Tag>
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
      </Row>
    </Flex>
  );
}

function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const { message } = App.useApp();

  const load = useCallback(async () => {
    try {
      const data = await api<{ unread: number; items: NotificationItem[] }>("/notifications?limit=20");
      setItems(data.items);
      setUnread(data.unread);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载通知失败");
    }
  }, [message]);

  useEffect(() => {
    load();
  }, [load]);

  const markAllRead = async () => {
    await api("/notifications/read-all", { method: "PATCH" });
    await load();
  };

  return (
    <>
      <Badge count={unread} size="small">
        <Button icon={<BellOutlined />} onClick={() => { setOpen(true); void load(); }} />
      </Badge>
      <Drawer
        title="通知中心"
        open={open}
        onClose={() => setOpen(false)}
        size={420}
        extra={<Button size="small" onClick={markAllRead}>全部已读</Button>}
      >
        <List
          dataSource={items}
          locale={{ emptyText: "暂无通知" }}
          renderItem={(item) => (
            <List.Item
              actions={[
                !item.readAt && (
                  <Button
                    key="read"
                    type="link"
                    onClick={async () => {
                      await api(`/notifications/${item.id}/read`, { method: "PATCH" });
                      await load();
                    }}
                  >
                    已读
                  </Button>
                ),
              ].filter(Boolean)}
            >
              <List.Item.Meta
                title={
                  <Space>
                    {!item.readAt && <Badge status="processing" />}
                    <span>{item.title}</span>
                  </Space>
                }
                description={
                  <Flex vertical gap={2}>
                    <Text>{item.content}</Text>
                    <Text type="secondary">{formatDate(item.createdAt)}</Text>
                  </Flex>
                }
              />
            </List.Item>
          )}
        />
      </Drawer>
    </>
  );
}

function UsersPage({ currentUserId }: { currentUserId: string }) {
  const [items, setItems] = useState<UserItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [passwordUser, setPasswordUser] = useState<UserItem | null>(null);
  const [createForm] = Form.useForm();
  const [passwordForm] = Form.useForm();
  const { message } = App.useApp();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ total: number; items: UserItem[] }>(
        `/users${toQuery({ page, limit: 10, keyword })}`,
      );
      setItems(data.items);
      setTotal(data.total);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载用户失败");
    } finally {
      setLoading(false);
    }
  }, [keyword, message, page]);

  useEffect(() => {
    load();
  }, [load]);

  const columns: ColumnsType<UserItem> = [
    {
      title: "用户",
      dataIndex: "username",
      render: (_, record) => (
        <Space>
          <Avatar src={avatarSrc(record.profile.avatar)} />
          <Flex vertical gap={0}>
            <Text strong>{record.profile.nickname || record.username}</Text>
            <Text type="secondary">{record.username}</Text>
          </Flex>
        </Space>
      ),
    },
    {
      title: "角色",
      dataIndex: "role",
      width: 150,
      render: (_, record) => (
        <Select
          value={record.role}
          style={{ width: 116 }}
          options={[
            { value: "admin", label: "管理员" },
            { value: "user", label: "成员" },
          ]}
          onChange={async (role) => {
            await api(`/users/${record.id}/role`, { method: "PATCH", body: { role } });
            await load();
          }}
        />
      ),
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 130,
      render: (_, record) => (
        <Switch
          checked={record.status === "active"}
          checkedChildren="启用"
          unCheckedChildren="禁用"
          disabled={record.id === currentUserId}
          onChange={async (checked) => {
            await api(`/users/${record.id}/status`, {
              method: "PATCH",
              body: { status: checked ? "active" : "disabled" },
            });
            await load();
          }}
        />
      ),
    },
    { title: "创建时间", dataIndex: "createdAt", render: formatDate },
    {
      title: "操作",
      width: 120,
      render: (_, record) => (
        <Button size="small" onClick={() => setPasswordUser(record)}>
          重置密码
        </Button>
      ),
    },
  ];

  return (
    <Flex vertical gap={16} className="page-stack">
      <Card variant="borderless">
        <Space wrap className="toolbar">
          <Input.Search
            allowClear
            placeholder="搜索用户名"
            onSearch={(value) => {
              setKeyword(value);
              setPage(1);
            }}
            style={{ width: 260 }}
          />
          <Button icon={<ReloadOutlined />} onClick={load} />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            新建用户
          </Button>
        </Space>
      </Card>

      <Card variant="borderless">
        <Table
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={items}
          pagination={{ current: page, total, pageSize: 10, onChange: setPage }}
          scroll={{ x: 760 }}
        />
      </Card>

      <Modal
        title="新建用户"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => createForm.submit()}
        destroyOnHidden
      >
        <Form
          form={createForm}
          layout="vertical"
          onFinish={async (values) => {
            try {
              await api("/users", { method: "POST", body: values });
              message.success("用户已创建");
              setCreateOpen(false);
              createForm.resetFields();
              await load();
            } catch (error) {
              message.error(error instanceof Error ? error.message : "创建用户失败");
            }
          }}
        >
          <Form.Item name="username" label="用户名" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="nickname" label="昵称">
            <Input />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true, min: 6 }]}>
            <Input.Password />
          </Form.Item>
          <Form.Item name="role" label="角色" initialValue="user">
            <Select
              options={[
                { value: "user", label: "成员" },
                { value: "admin", label: "管理员" },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`重置密码 ${passwordUser?.username || ""}`}
        open={Boolean(passwordUser)}
        onCancel={() => setPasswordUser(null)}
        onOk={() => passwordForm.submit()}
        destroyOnHidden
      >
        <Form
          form={passwordForm}
          layout="vertical"
          onFinish={async (values) => {
            if (!passwordUser) return;
            await api(`/users/${passwordUser.id}/password`, { method: "PATCH", body: values });
            message.success("密码已更新");
            passwordForm.resetFields();
            setPasswordUser(null);
          }}
        >
          <Form.Item name="password" label="新密码" rules={[{ required: true, min: 6 }]}>
            <Input.Password />
          </Form.Item>
        </Form>
      </Modal>
    </Flex>
  );
}

function AnnouncementsPage() {
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [summary, setSummary] = useState<AnnouncementSummary | null>(null);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [status, setStatus] = useState<"all" | "draft" | "published">("all");
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AnnouncementItem | null>(null);
  const [form] = Form.useForm();
  const { message } = App.useApp();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, nextSummary] = await Promise.all([
        api<{ items: AnnouncementItem[] }>(`/announcements${toQuery({ status })}`),
        api<AnnouncementSummary>("/announcements/summary"),
      ]);
      setItems(list.items);
      setSummary(nextSummary);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载公告失败");
    } finally {
      setLoading(false);
    }
  }, [message, status]);

  useEffect(() => {
    load();
  }, [load]);

  const openEditor = async (record?: AnnouncementItem) => {
    setEditing(record || null);
    setUsers(await api<UserItem[]>("/announcements/users"));
    form.setFieldsValue(
      record || {
        title: "",
        content: "",
        audience: "all",
        targetUserIds: [],
      },
    );
    setModalOpen(true);
  };

  const columns: ColumnsType<AnnouncementItem> = [
    {
      title: "公告",
      dataIndex: "title",
      render: (_, record) => (
        <Flex vertical gap={0}>
          <Text strong>{record.title}</Text>
          <Text type="secondary" ellipsis style={{ maxWidth: 420 }}>
            {record.content}
          </Text>
        </Flex>
      ),
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 110,
      render: (value) => (value === "published" ? <Tag color="green">已发布</Tag> : <Tag>草稿</Tag>),
    },
    {
      title: "投递",
      width: 180,
      render: (_, record) => (
        <Space size={4} wrap>
          <Tag color="blue">待 {record.delivery.pending}</Tag>
          <Tag color="green">达 {record.delivery.delivered}</Tag>
          <Tag color="red">错 {record.delivery.failed}</Tag>
        </Space>
      ),
    },
    { title: "创建时间", dataIndex: "createdAt", render: formatDate },
    {
      title: "操作",
      width: 220,
      render: (_, record) => (
        <Space>
          {record.status === "draft" && (
            <>
              <Button size="small" onClick={() => openEditor(record)}>
                编辑
              </Button>
              <Button
                size="small"
                type="primary"
                icon={<SendOutlined />}
                onClick={async () => {
                  await api(`/announcements/${record.id}/publish`, { method: "POST" });
                  message.success("投递任务已创建");
                  await load();
                }}
              >
                发布
              </Button>
              <Popconfirm
                title="删除草稿"
                onConfirm={async () => {
                  await api(`/announcements/${record.id}`, { method: "DELETE" });
                  await load();
                }}
              >
                <Button size="small" danger>
                  删除
                </Button>
              </Popconfirm>
            </>
          )}
          {record.status === "published" && (
            <Button
              size="small"
              onClick={async () => {
                await api(`/announcements/${record.id}/enqueue-undelivered`, { method: "POST" });
                message.success("已补投未完成任务");
                await load();
              }}
            >
              补投
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Flex vertical gap={16} className="page-stack">
      <Row gutter={[16, 16]}>
        <Col xs={12} md={4}>
          <Card variant="borderless"><Statistic title="总数" value={summary?.total || 0} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card variant="borderless"><Statistic title="草稿" value={summary?.draft || 0} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card variant="borderless"><Statistic title="发布" value={summary?.published || 0} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card variant="borderless"><Statistic title="待投递" value={summary?.pending || 0} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card variant="borderless"><Statistic title="已送达" value={summary?.delivered || 0} /></Card>
        </Col>
        <Col xs={12} md={4}>
          <Card variant="borderless"><Statistic title="失败" value={summary?.failed || 0} /></Card>
        </Col>
      </Row>

      <Card variant="borderless">
        <Space wrap className="toolbar">
          <Radio.Group value={status} onChange={(event) => setStatus(event.target.value)}>
            <Radio.Button value="all">全部</Radio.Button>
            <Radio.Button value="draft">草稿</Radio.Button>
            <Radio.Button value="published">已发布</Radio.Button>
          </Radio.Group>
          <Button icon={<ReloadOutlined />} onClick={load} />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openEditor()}>
            新建公告
          </Button>
        </Space>
      </Card>

      <Card variant="borderless">
        <Table rowKey="id" columns={columns} dataSource={items} loading={loading} scroll={{ x: 880 }} />
      </Card>

      <Modal
        title={editing ? "编辑公告" : "新建公告"}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        width={720}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={async (values) => {
            const endpoint = editing ? `/announcements/${editing.id}` : "/announcements";
            const method = editing ? "PATCH" : "POST";
            await api(endpoint, { method, body: values });
            message.success("公告已保存");
            setModalOpen(false);
            await load();
          }}
        >
          <Form.Item name="title" label="标题" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="content" label="内容" rules={[{ required: true }]}>
            <Input.TextArea rows={5} />
          </Form.Item>
          <Form.Item name="audience" label="接收范围" initialValue="all">
            <Radio.Group>
              <Radio value="all">全部成员</Radio>
              <Radio value="selected">指定成员</Radio>
            </Radio.Group>
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(prev, next) => prev.audience !== next.audience}>
            {({ getFieldValue }) =>
              getFieldValue("audience") === "selected" ? (
                <Form.Item name="targetUserIds" label="指定成员" rules={[{ required: true }]}>
                  <Select
                    mode="multiple"
                    options={users.map((user) => ({
                      value: user.id,
                      label: user.profile.nickname || user.username,
                    }))}
                  />
                </Form.Item>
              ) : null
            }
          </Form.Item>
        </Form>
      </Modal>
    </Flex>
  );
}

function SettingsPage({
  isAdmin,
  settings,
  onSettingsChange,
}: {
  isAdmin: boolean;
  settings: TenantSettingsPayload;
  onSettingsChange: (settings: TenantSettingsPayload) => void;
}) {
  const [form] = Form.useForm<SettingsFormValues>();
  const [loading, setLoading] = useState(false);
  const { message } = App.useApp();

  useEffect(() => {
    form.setFieldsValue({
      displayName: settings.displayName,
      primaryColor: settings.primaryColor,
      allowUserSelfProfile: settings.allowUserSelfProfile,
    });
  }, [form, settings]);

  return (
    <Card variant="borderless" className="narrow-card" title="系统设置">
      <Form
        form={form}
        layout="vertical"
        disabled={!isAdmin}
        onFinish={async (values) => {
          setLoading(true);
          try {
            const saved = await api<TenantSettingsPayload>("/settings", {
              method: "PATCH",
              body: { ...values, feishuNotifyEnabled: false },
            });
            onSettingsChange(saved);
            message.success("设置已保存并应用");
          } catch (error) {
            message.error(error instanceof Error ? error.message : "保存设置失败");
          } finally {
            setLoading(false);
          }
        }}
      >
        <Form.Item
          name="displayName"
          label="显示名称"
          rules={[
            { required: true, whitespace: true, message: "请输入显示名称" },
            { max: 80, message: "显示名称不能超过 80 个字符" },
          ]}
        >
          <Input />
        </Form.Item>
        <Form.Item name="primaryColor" label="主色" rules={[{ required: true }]}>
          <Input type="color" />
        </Form.Item>
        <Form.Item name="allowUserSelfProfile" label="允许成员维护资料" valuePropName="checked">
          <Switch />
        </Form.Item>
        <Alert
          type="warning"
          showIcon
          message="飞书通知尚未实现"
          description={
            settings.feishuNotifyEnabled
              ? "后端当前保存值为开启，但没有实际发送实现，因此不会生效；下次保存设置时会固定改为关闭。"
              : "当前后端只有配置字段，没有实际发送实现。此功能不可用，保存设置时会保持关闭。"
          }
          style={{ marginBottom: 16 }}
        />
        <Form.Item
          label={
            <Space size={8}>
              <span>飞书通知</span>
              <Tag>未实现 / 不可用</Tag>
            </Space>
          }
        >
          <Switch checked={false} disabled />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={loading} disabled={!isAdmin}>
          保存设置
        </Button>
      </Form>
    </Card>
  );
}

function ProfilePage({ onProfileSaved }: { onProfileSaved: () => Promise<void> }) {
  const [form] = Form.useForm();
  const { message } = App.useApp();

  useEffect(() => {
    api<UserItem>("/profile")
      .then((user) => form.setFieldsValue(user.profile))
      .catch((error) => message.error(error instanceof Error ? error.message : "加载资料失败"));
  }, [form, message]);

  return (
    <Card variant="borderless" className="narrow-card" title="个人资料">
      <Form
        form={form}
        layout="vertical"
        onFinish={async (values) => {
          await api("/profile", { method: "PATCH", body: values });
          await onProfileSaved();
          message.success("资料已保存");
        }}
      >
        <Form.Item name="nickname" label="昵称" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="avatar" label="头像 URL">
          <Input />
        </Form.Item>
        <Button type="primary" htmlType="submit">
          保存资料
        </Button>
      </Form>
    </Card>
  );
}

function SecurityPage({ session }: { session: SessionPayload }) {
  return (
    <Flex vertical gap={16} className="page-stack">
      <Card variant="borderless" title="当前会话">
        <Descriptions column={1}>
          <Descriptions.Item label="账号">{session.user.username}</Descriptions.Item>
          <Descriptions.Item label="角色">{session.user.role}</Descriptions.Item>
          <Descriptions.Item label="租户">{session.tenant.name}</Descriptions.Item>
        </Descriptions>
      </Card>
      <Card variant="borderless" title="服务状态">
        <Button href="/api/health" target="_blank">健康检查</Button>
      </Card>
    </Flex>
  );
}
