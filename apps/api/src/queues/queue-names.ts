export const QUEUE_NAMES = {
  announcementDelivery: "announcement-delivery",
  notificationCleanup: "notification-cleanup",
} as const;

export type AnnouncementDeliveryJob = {
  tenantId: string;
  announcementId: string;
  deliveryId: string;
  userId: string;
};

export type NotificationCleanupJob = {
  olderThanDays: number;
};
