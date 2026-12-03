// MockRepos: changed. In ui-service this module is the Gmail SMTP transport
// (nodemailer, CONTACT_GMAIL_USER / CONTACT_GMAIL_APP_PASSWORD). Here it is
// an outbox: sendMail writes each message as one JSON file to OUTBOX_DIR
// (default: the project's outbox/ folder). No SMTP, no credentials, no
// network. The exported names and the GmailTransport / GmailMessage shapes
// are unchanged, so the page's action (+page.server.ts) and
// $lib/server/free-request.ts are used as-is.
//
//   OUTBOX_DIR      where messages go; "off" makes getGmailTransport()
//                   return null, the live "credentials not configured" path
//                   (the action answers 503).
//   MOCK_MAIL_FROM  the From address (live: the Gmail account).
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The part of nodemailer's Transporter the forms use.
export interface GmailTransport {
  sendMail(options: GmailMessage): Promise<unknown>;
}

export interface GmailMessage {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}

export const DEFAULT_MOCK_FROM = "free-requests@mock.invalid";

/** web/src/lib/server/ -> the project folder's outbox/. */
export function outboxDir(): string {
  const env = process.env.OUTBOX_DIR?.trim();
  if (env) return env;
  return fileURLToPath(new URL("../../../../outbox/", import.meta.url));
}

/** The address messages are sent from. */
export function gmailUser(): string {
  return process.env.MOCK_MAIL_FROM?.trim() || DEFAULT_MOCK_FROM;
}

/** The outbox transport, or null when OUTBOX_DIR is "off". */
export function getGmailTransport(): GmailTransport | null {
  const dir = outboxDir();
  if (dir === "off") return null;
  return {
    async sendMail(message: GmailMessage) {
      await mkdir(dir, { recursive: true });
      // Sortable by time; the uuid keeps two sends in one millisecond apart.
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const file = join(dir, `${stamp}-${randomUUID().slice(0, 8)}.json`);
      const record = { sentAt: new Date().toISOString(), ...message };
      await writeFile(file, JSON.stringify(record, null, 2) + "\n", {
        flag: "wx",
      });
      return { file };
    },
  };
}
