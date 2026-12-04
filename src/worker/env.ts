export interface EmailAddress {
  email: string;
  name: string;
}

export interface CfAttachment {
  content: string | ArrayBuffer | ArrayBufferView;
  filename: string;
  type: string;
  disposition: "attachment" | "inline";
  contentId?: string;
}

export interface CfEmailMessage {
  to?: string | EmailAddress | (string | EmailAddress)[];
  cc?: string | EmailAddress | (string | EmailAddress)[];
  bcc?: string | EmailAddress | (string | EmailAddress)[];
  from: string | EmailAddress;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string | EmailAddress;
  attachments?: CfAttachment[];
  headers?: Record<string, string>;
}

/** Cloudflare Email Service `send_email` binding (structured builder API). */
export interface SendEmailBinding {
  send(message: CfEmailMessage): Promise<{ messageId: string }>;
}

export interface Env {
  DB: D1Database;
  EMAIL: SendEmailBinding;
  WEBHOOK_QUEUE: Queue<WebhookJob>;
  ASSETS: Fetcher;
  ADMIN_TOKEN: string;
  PUBLIC_URL?: string;
  TRACK_OPENS?: string;
  TRACK_CLICKS?: string;
}

export interface WebhookJob {
  deliveryId: string;
}

export type Permission = "full_access" | "sending_access";

export interface AuthContext {
  apiKeyId: string | null; // null for the admin token
  permission: Permission;
}

export type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };
