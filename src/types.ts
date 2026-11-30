import type { DataFormat } from "./constants";

/** Error body returned by the API on any non-2xx response. */
export interface ApiErrorBody {
  error: string;
  code: string;
}

export type ApiErrorCode =
  | "invalid_request"
  | "unauthenticated"
  | "permission_missing"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "internal"
  | "incompatible_message"
  // produced by the client itself
  | "network_error"
  | "invalid_response"
  | "timeout"
  | (string & {});

export type ApiKeyPermission =
  | "project:read"
  | "project:write"
  | "files:read"
  | "files:write"
  | "context:read"
  | "context:write"
  | "translations:generate"
  | "translations:enqueue"
  | "translations:write";

export type OrgRole = "owner" | "admin" | "member" | "viewer";

export interface Project {
  id: string;
  orgId: string;
  name: string;
  defaultLocale: string;
  locales: string[];
  cdnEnabled: boolean;
  requiresReview: boolean;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectLocaleStats {
  locale: string;
  translated: number;
  approved: number;
  total: number;
  percent: number;
}

export interface ProjectStats {
  strings: number;
  locales: ProjectLocaleStats[];
  lastPublishedAt?: string | null;
  files: number;
}

/** One unit to translate at runtime. */
export interface TranslateRequest {
  source: string;
  context?: string;
  dataFormat?: DataFormat;
  id?: string;
}

export interface TranslateBody {
  targetLocale: string;
  sourceLocale?: string;
  /** Max 50 per call (the client chunks automatically). */
  requests: TranslateRequest[];
}

export interface TranslationResult {
  hash: string;
  success: boolean;
  translation?: string;
  cached: boolean;
  error?: string;
}

export interface TranslateResponse {
  results: TranslationResult[];
}

/** One unit submitted for batch translation. */
export interface EntryInput {
  source: string;
  context?: string;
  dataFormat?: DataFormat;
  id?: string;
  hash?: string;
}

export interface SubmitEntriesBody {
  /** Defaults to the project's locales. */
  locales?: string[];
  sourceLocale?: string;
  /** Defaults to "main". */
  branch?: string;
  /** Re-translate even when a cached translation exists. */
  force?: boolean;
  /** Max 2000 per call. */
  entries: EntryInput[];
}

export interface SubmitEntriesResponse {
  jobId: string;
  /** entries x locales that needed work */
  total: number;
  cached: number;
}

export type JobType = "entries" | "file" | "glossary";
export type JobStatus = "queued" | "running" | "completed" | "failed";

export interface Job {
  id: string;
  projectId: string;
  type: JobType;
  status: JobStatus;
  total: number;
  completed: number;
  failed: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

/** `{ "<hash>": "<translated ICU string>" }` */
export type TranslationMap = Record<string, string>;

export type FileFormat =
  | "json"
  | "yaml"
  | "md"
  | "mdx"
  | "txt"
  | "html"
  | "srt"
  | "po"
  | "strings"
  | "androidxml"
  | "resx"
  | "xliff"
  | "csv";

export interface UploadFileBody {
  fileName: string;
  fileFormat: FileFormat;
  /** UTF-8 file content. */
  content: string;
  locales?: string[];
  sourceLocale?: string;
}

export interface UploadFileResponse {
  fileId: string;
  jobId: string;
}

export interface FileLocaleStatus {
  locale: string;
  status: string;
}

export interface FileRecord {
  id: string;
  fileName: string;
  fileFormat: FileFormat;
  locales: FileLocaleStatus[];
  createdAt: string;
  updatedAt: string;
}

export interface FileContent {
  status: "ready" | "pending";
  content?: string;
  fileName: string;
}

export interface PublishResponse {
  published: string[];
  version?: string | number;
}

export interface CdnManifest {
  projectId: string;
  defaultLocale: string;
  locales: string[];
  version: string | number;
  publishedAt: string;
}

export type TranslationStatus = "machine" | "edited" | "approved";

/** An item of `GET /v1/projects/:projectId/strings`. */
export interface StringRecord {
  hash: string;
  source: string;
  context: string;
  dataFormat: DataFormat;
  id?: string | null;
  translation?: {
    text: string;
    status: TranslationStatus;
    updatedAt: string;
    updatedBy?: string | null;
  };
}

export type WebhookEventType =
  | "job.completed"
  | "job.failed"
  | "translation.updated"
  | "translation.approved"
  | "project.published";

export interface WebhookEvent<T = unknown> {
  id: string;
  type: WebhookEventType;
  createdAt: string;
  data: T;
}

/** Shape of `generic-translation.config.json`. */
export interface GenericTranslationConfig {
  projectId?: string;
  baseUrl?: string;
  defaultLocale?: string;
  locales?: string[];
  src?: string[];
  dictionary?: string;
  output?: string;
  publish?: boolean;
  files?: Partial<Record<FileFormat, { include: string[] }>>;
}
