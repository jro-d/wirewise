/**
 * Marker for the project JSON embedded in a "Save HTML" export. The app used to be called VoltLab,
 * so exports made by older versions carry the old id. New exports write the new id; opening accepts both.
 */
export const EMBEDDED_PROJECT_ID = 'wirewise-embedded-project';
export const LEGACY_EMBEDDED_PROJECT_ID = 'voltlab-embedded-project';

/** On the data script of a view-only export. Exports from earlier releases lack it and stay editable. */
export const VIEW_ONLY_ATTRIBUTE = 'data-view-only';

/** True when this page is a saved copy that only allows looking and simulating. */
export function isEmbeddedViewOnly(doc: Pick<Document, 'getElementById'>): boolean {
  return doc.getElementById(EMBEDDED_PROJECT_ID)?.getAttribute?.(VIEW_ONLY_ATTRIBUTE) === 'true';
}

/**
 * The project JSON inside the text of a saved .html export, for opening such a file where the browser will not
 * run it (some phones). Returns null when the text holds none.
 */
export function embeddedProjectText(html: string): string | null {
  for (const id of [EMBEDDED_PROJECT_ID, LEGACY_EMBEDDED_PROJECT_ID]) {
    const match = new RegExp(`<script[^>]*\\sid="${id}"[^>]*>([\\s\\S]*?)</script>`).exec(html);
    if (match?.[1].trim()) return match[1];
  }
  return null;
}

/** CSS selector matching inline scripts that are not an embedded-project marker. */
export const NOT_EMBEDDED_PROJECT = `:not(#${EMBEDDED_PROJECT_ID}):not(#${LEGACY_EMBEDDED_PROJECT_ID})`;

/** Reads the embedded project JSON (new marker first, then the old one). Returns null if absent or malformed. */
export function readEmbeddedProject(doc: Pick<Document, 'getElementById'>): any | null {
  for (const id of [EMBEDDED_PROJECT_ID, LEGACY_EMBEDDED_PROJECT_ID]) {
    const text = doc.getElementById(id)?.textContent;
    if (!text?.trim()) continue;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  return null;
}
