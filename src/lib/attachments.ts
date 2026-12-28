import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { SignalApiClient } from "./signalApi";
import type { SignalConfig } from "./store";

export interface SignalAttachment {
  id: string;
  filename: string | null;
  contentType: string | null;
  size: number | null;
  isVoiceNote: boolean;
}

export function parseAttachments(raw: string | null): SignalAttachment[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      if (typeof item !== "object" || item === null) return [];
      const record = item as Record<string, unknown>;
      const id = typeof record.id === "string" ? record.id.trim() : "";
      if (!id) return [];
      return [
        {
          id,
          filename:
            typeof record.filename === "string" && record.filename.trim()
              ? record.filename.trim()
              : null,
          contentType:
            typeof record.contentType === "string" && record.contentType.trim()
              ? record.contentType.trim()
              : null,
          size: typeof record.size === "number" ? record.size : null,
          isVoiceNote: record.isVoiceNote === true,
        },
      ];
    });
  } catch {
    return [];
  }
}

export async function downloadAttachment(
  config: SignalConfig,
  attachment: SignalAttachment,
): Promise<void> {
  const defaultName =
    attachment.filename ||
    (attachment.isVoiceNote
      ? `voice-message-${attachment.id}`
      : `attachment-${attachment.id}`);
  const targetPath = await save({
    defaultPath: defaultName,
    filters: attachment.filename
      ? undefined
      : extensionFilter(attachment.contentType),
  });
  if (!targetPath) return;

  const blob = await new SignalApiClient(config).downloadAttachment(
    attachment.id,
  );
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await writeFile(targetPath, bytes);
}

function extensionFilter(
  contentType: string | null,
): { name: string; extensions: string[] }[] | undefined {
  if (!contentType) return undefined;
  const mime = contentType.split(";")[0]?.trim().toLowerCase();
  const extension = mime?.split("/")[1];
  if (!extension) return undefined;
  const normalized = extension === "jpeg" ? "jpg" : extension;
  return [{ name: normalized, extensions: [normalized] }];
}
