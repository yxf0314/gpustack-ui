import { MAX_MESSAGE_LENGTH } from './api';
import type { AttachmentMetadata } from './attachment-chip';

export type DraftReference = AttachmentMetadata & {
  index: number;
} & (
    | { kind: 'file'; filename: string; text: string }
    | { kind: 'link'; url: string }
  );

const textExtensions = [
  'txt',
  'md',
  'log',
  'json',
  'jsonl',
  'yaml',
  'yml',
  'csv',
  'tsv'
];
export const textFileAccept = textExtensions
  .map((extension) => '.' + extension)
  .join(',');
export const MAX_DRAFT_REFERENCES = 4;

export async function readTextFile(file: File) {
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  if (
    !extension ||
    !file.name.includes('.') ||
    !textExtensions.includes(extension) ||
    !file.size ||
    file.size > MAX_MESSAGE_LENGTH * 4
  ) {
    throw new Error('Unsupported text attachment');
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(
    await file.arrayBuffer()
  );
  if (
    !text.trim() ||
    Array.from(text).some((character) => {
      const code = character.charCodeAt(0);
      return (
        (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127
      );
    })
  ) {
    throw new Error('Invalid text attachment');
  }
  return { kind: 'file' as const, filename: file.name, text };
}

export function referenceUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
  } catch {
    return undefined;
  }
}

export function exceedsMessageLimit(content: string) {
  return (
    content.length > MAX_MESSAGE_LENGTH &&
    Array.from(content).length > MAX_MESSAGE_LENGTH
  );
}

export function serializeReference(
  reference: DraftReference,
  label: string,
  linkNotice: string
) {
  const { name, note } = reference;
  if (reference.kind === 'link') {
    return [label, name, linkNotice, reference.url, note]
      .filter(Boolean)
      .join('\n');
  }
  return [label, name, reference.filename, note, reference.text]
    .filter(Boolean)
    .join('\n');
}
