import type { CfAttachment } from "../env";
import { ApiError } from "../errors";
import type { AttachmentInput } from "./schema";
import { bytesToBase64 } from "./util";

const MIME: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", svg: "image/svg+xml", txt: "text/plain", csv: "text/csv", html: "text/html",
  json: "application/json", zip: "application/zip", ics: "text/calendar",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const guessType = (filename: string) => MIME[filename.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

export interface AttachmentMeta {
  filename: string;
  content_type: string;
  size: number;
  inline: boolean;
}

export async function resolveAttachments(
  input: AttachmentInput[] | undefined,
): Promise<{ attachments: CfAttachment[]; meta: AttachmentMeta[] }> {
  const attachments: CfAttachment[] = [];
  const meta: AttachmentMeta[] = [];
  for (const a of input ?? []) {
    let content: string;
    let filename = a.filename;
    if (a.content !== undefined) {
      content = typeof a.content === "string" ? a.content : bytesToBase64(new Uint8Array(a.content.data));
    } else {
      const res = await fetch(a.path!);
      if (!res.ok) throw new ApiError(422, "validation_error", `Could not fetch attachment ${a.path} (${res.status})`);
      content = bytesToBase64(new Uint8Array(await res.arrayBuffer()));
      filename ??= decodeURIComponent(new URL(a.path!).pathname.split("/").pop() || "attachment");
    }
    if (!filename) throw new ApiError(422, "validation_error", "attachment `filename` is required");
    const type = a.content_type ?? a.contentType ?? guessType(filename);
    const contentId = a.content_id ?? a.contentId ?? a.inline_content_id;
    attachments.push({
      content,
      filename,
      type,
      disposition: contentId ? "inline" : "attachment",
      ...(contentId ? { contentId } : {}),
    });
    meta.push({ filename, content_type: type, size: Math.floor((content.length * 3) / 4), inline: !!contentId });
  }
  return { attachments, meta };
}
