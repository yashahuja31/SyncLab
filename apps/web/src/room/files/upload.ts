import { fileNameError } from '@synclab/shared';
import type * as Y from 'yjs';
import { createEntry, ensureFolders, fileText, ProjectError, readProject } from './project';

/** Largest file accepted from an upload. Projects hold source code, not data sets or binaries. */
export const MAX_UPLOAD_FILE_BYTES = 128 * 1024;
/** Most files taken from one upload. */
export const MAX_UPLOAD_FILES = 300;
/** Folders that are generated or private and never belong in a shared project. */
const SKIPPED_FOLDERS = new Set(['node_modules', '__pycache__', 'build', 'dist', 'venv']);

export type UploadSource = { path: string; size: number; text: () => Promise<string> };

export type UploadResult = { added: number; replaced: number; skipped: string[] };

/** Path of an uploaded file inside the chosen folder (folder uploads keep their structure). */
export function uploadPath(file: File): string {
  return file.webkitRelativePath || file.name;
}

/**
 * Add uploaded text files under `parentId`, creating folders from their paths. A file with the same
 * path is replaced. Each file is its own transaction, so one large upload never becomes a single
 * oversized document update.
 */
export async function importFiles(
  doc: Y.Doc,
  parentId: string | null,
  sources: UploadSource[],
  replaceExisting = true,
): Promise<UploadResult> {
  const result: UploadResult = { added: 0, replaced: 0, skipped: [] };
  for (const source of sources) {
    const parts = source.path.split('/').filter(Boolean);
    const name = parts.at(-1) ?? '';
    const folders = parts.slice(0, -1);
    if (folders.some((f) => SKIPPED_FOLDERS.has(f))) continue;
    if (result.added + result.replaced >= MAX_UPLOAD_FILES) {
      result.skipped.push(`${source.path} (more than ${String(MAX_UPLOAD_FILES)} files)`);
      continue;
    }
    if (parts.some((p) => fileNameError(p) !== null)) {
      result.skipped.push(`${source.path} (name not allowed)`);
      continue;
    }
    if (source.size > MAX_UPLOAD_FILE_BYTES) {
      result.skipped.push(
        `${source.path} (larger than ${String(MAX_UPLOAD_FILE_BYTES / 1024)} KB)`,
      );
      continue;
    }
    const text = await source.text();
    if (text.includes('\u0000')) {
      result.skipped.push(`${source.path} (not a text file)`);
      continue;
    }
    try {
      const folderId = ensureFolders(doc, parentId, folders);
      const existing = [...readProject(doc).byId.values()].find(
        (e) => e.parentId === folderId && e.name.toLowerCase() === name.toLowerCase(),
      );
      if (existing?.kind === 'folder') {
        result.skipped.push(`${source.path} (a folder has that name)`);
        continue;
      }
      const current = existing ? fileText(doc, existing.id) : null;
      if (existing && !replaceExisting) continue;
      if (existing && current) {
        doc.transact(() => {
          current.delete(0, current.length);
          current.insert(0, text);
        });
        result.replaced += 1;
      } else {
        createEntry(doc, { kind: 'file', name, parentId: folderId, content: text });
        result.added += 1;
      }
    } catch (err) {
      result.skipped.push(
        `${source.path} (${err instanceof ProjectError ? err.message : 'could not be added'})`,
      );
    }
  }
  return result;
}
