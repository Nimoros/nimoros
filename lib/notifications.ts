export const channelLabels = { telegram: "Telegram", discord: "Discord", email: "Email", webhook: "Signed webhook" };
export type ChannelKind = keyof typeof channelLabels;
export const channelKinds = Object.keys(channelLabels) as ChannelKind[];
export function isChannelKind(value: unknown): value is ChannelKind {
  return typeof value === "string" && Object.hasOwn(channelLabels, value);
}
export interface ChannelState {
  kind: ChannelKind;
  configuredAt: string;
  enabled: boolean;
}
export interface DeliveryState {
  id: string;
  channel: ChannelKind;
  weekly: boolean;
  status: "queued" | "sending" | "sent" | "failed" | "cancelled";
  attempts: number;
  createdAt: string;
  updatedAt: string;
  detail: string | null;
  canRetry: boolean;
}
export interface NotificationSettings {
  storageReady: boolean;
  nextDigestAt: string | null;
  channels: ChannelState[];
  deliveries: DeliveryState[];
}
