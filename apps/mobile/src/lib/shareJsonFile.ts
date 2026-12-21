import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

/** Long enough for the chosen app (Drive, Gmail) to finish reading the copy. */
const DELETE_AFTER_MS = 5 * 60_000;

/**
 * Shares JSON as a FILE. As plain text it goes inside the Android intent, which
 * holds about 1 MB: a child's data export passed that after 2-3 days of use.
 */
export async function shareJsonFile(name: string, json: string, dialogTitle: string): Promise<void> {
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(json);
  try {
    await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle });
  } finally {
    // Personal data must not stay in the cache.
    setTimeout(() => {
      try {
        file.delete();
      } catch {
        /* already gone */
      }
    }, DELETE_AFTER_MS);
  }
}
