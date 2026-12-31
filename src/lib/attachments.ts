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
