import { DEFAULT_BASE_URL, type DataFormat } from "./constants";
import { hashSource } from "./hash";
import type {
  FileContent,
  FileRecord,
  Job,
  Project,
  PublishResponse,
  SubmitEntriesBody,
  SubmitEntriesResponse,
  TranslateRequest,
  TranslationResult,
  UploadFileBody,
  UploadFileResponse,
} from "./types";

/** Thrown for every non-2xx API response, and for network / timeout failures (status 0). */
export class GenericTranslationApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "GenericTranslationApiError";
    this.status = status;
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface GenericTranslationOptions {
  /** Defaults to `GENERIC_TRANSLATION_PROJECT_ID`; when unset the API path uses the literal `current`. */
  projectId?: string;
  /** Defaults to `GENERIC_TRANSLATION_API_KEY`. Never ship an API key in a browser bundle. */
  apiKey?: string;
  /** Defaults to `GENERIC_TRANSLATION_API_URL`, then `DEFAULT_BASE_URL`. */
  baseUrl?: string;
  /** Sent as `sourceLocale` on requests that accept it (unless the request sets its own). */
  sourceLocale?: string;
  /** Custom fetch implementation (tests, proxies, older runtimes). */
  fetch?: typeof fetch;
}

export interface WaitForJobOptions {
  /** Give up after this long. Default 10 minutes. */
  timeoutMs?: number;
  /** Delay between polls. Default 1500 ms. */
  intervalMs?: number;
  onProgress?: (job: Job) => void;
}

const TRANSLATE_CHUNK = 50;

const STATUS_CODES: Record<number, string> = {
  400: "invalid_request",
  401: "unauthenticated",
  403: "permission_missing",
  404: "not_found",
  409: "conflict",
  429: "rate_limited",
};

function env(name: string): string | undefined {
  try {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    const value = proc?.env?.[name];
    return value ? value : undefined;
  } catch {
    return undefined;
  }
}

interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | undefined>;
  auth?: boolean;
}

/** Client for the Generic Translation HTTP API. Works anywhere `fetch` exists. */
export class GenericTranslation {
  readonly projectId: string | undefined;
  readonly baseUrl: string;
  readonly sourceLocale: string | undefined;
  private readonly apiKey: string | undefined;
  private readonly fetchImpl: typeof fetch | undefined;

  constructor(opts: GenericTranslationOptions = {}) {
    this.projectId = opts.projectId || env("GENERIC_TRANSLATION_PROJECT_ID");
    this.apiKey = opts.apiKey || env("GENERIC_TRANSLATION_API_KEY");
    this.baseUrl = (opts.baseUrl || env("GENERIC_TRANSLATION_API_URL") || DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.sourceLocale = opts.sourceLocale || undefined;
    this.fetchImpl = opts.fetch;
  }

  // -- runtime translation ---------------------------------------------------

  /** Translate one string synchronously (cached server-side by hash + locale). */
  async translate(
    source: string,
    targetLocale: string,
    metadata?: { context?: string; dataFormat?: DataFormat; id?: string },
  ): Promise<{ success: boolean; translation?: string; hash: string; error?: string }> {
    const request: TranslateRequest = { source, ...metadata };
    const [result] = await this.translateMany([request], targetLocale);
    if (!result) {
      return { success: false, hash: await hashSource(request), error: "The API returned no result" };
    }
    const out: { success: boolean; translation?: string; hash: string; error?: string } = {
      success: result.success,
      hash: result.hash,
    };
    if (result.translation !== undefined) out.translation = result.translation;
    if (result.error !== undefined) out.error = result.error;
    return out;
  }

  /** Translate many strings; results line up with `requests`. Batches of 50 are sent sequentially. */
  async translateMany(requests: TranslateRequest[], targetLocale: string): Promise<TranslationResult[]> {
    const results: TranslationResult[] = [];
    for (let i = 0; i < requests.length; i += TRANSLATE_CHUNK) {
      const chunk = requests.slice(i, i + TRANSLATE_CHUNK);
      const res = await this.request<{ results: TranslationResult[] }>("POST", this.projectPath("/translate"), {
        body: this.withSourceLocale({ targetLocale, requests: chunk }),
      });
      if (!res || !Array.isArray(res.results)) {
        throw new GenericTranslationApiError("Malformed response from the translate endpoint", 200, "invalid_response");
      }
      results.push(...res.results);
    }
    return results;
  }

  // -- batch -----------------------------------------------------------------

  /** Queue entries for batch translation (max 2000 entries per call). */
  submitEntries(body: SubmitEntriesBody): Promise<SubmitEntriesResponse> {
    return this.request("POST", this.projectPath("/entries"), { body: this.withSourceLocale(body) });
  }

  getJob(jobId: string): Promise<Job> {
    return this.request("GET", `/v1/jobs/${encodeURIComponent(jobId)}`);
  }

  /**
   * Poll a job until it is `completed` or `failed` and return it (check
   * `job.status`). Rejects with a `GenericTranslationApiError` (`code: "timeout"`) when
   * `timeoutMs` elapses first.
   */
  async waitForJob(jobId: string, opts: WaitForJobOptions = {}): Promise<Job> {
    const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;
    const intervalMs = opts.intervalMs ?? 1500;
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const job = await this.getJob(jobId);
      opts.onProgress?.(job);
      if (job.status === "completed" || job.status === "failed") return job;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new GenericTranslationApiError(`Timed out after ${timeoutMs} ms waiting for job ${jobId}`, 0, "timeout");
      }
      await new Promise<void>((resolve) => setTimeout(resolve, Math.min(intervalMs, remaining)));
    }
  }

  /** Latest translations for a locale, including unpublished ones. */
  getTranslations(locale: string, opts?: { branch?: string }): Promise<Record<string, string>> {
    return this.request("GET", this.projectPath(`/translations/${encodeURIComponent(locale)}`), {
      query: { branch: opts?.branch },
    });
  }

  // -- publish + CDN ---------------------------------------------------------

  /** Published translations from the public CDN. Sends no credentials; needs a real `projectId`. */
  fetchCdn(locale: string): Promise<Record<string, string>> {
    if (!this.projectId) {
      return Promise.reject(new GenericTranslationApiError("fetchCdn requires a projectId", 0, "invalid_request"));
    }
    return this.request(
      "GET",
      `/cdn/${encodeURIComponent(this.projectId)}/${encodeURIComponent(locale)}.json`,
      { auth: false },
    );
  }

  publish(opts?: { locales?: string[] }): Promise<PublishResponse> {
    return this.request("POST", this.projectPath("/publish"), {
      body: opts?.locales ? { locales: opts.locales } : {},
    });
  }

  // -- files -----------------------------------------------------------------

  uploadFile(body: UploadFileBody): Promise<UploadFileResponse> {
    return this.request("POST", this.projectPath("/files"), { body: this.withSourceLocale(body) });
  }

  listFiles(): Promise<FileRecord[]> {
    return this.request("GET", this.projectPath("/files"));
  }

  /** Translated content of a file. `status: "pending"` means the translation is not ready yet. */
  downloadFile(fileId: string, locale: string): Promise<FileContent> {
    return this.request("GET", this.projectPath(`/files/${encodeURIComponent(fileId)}/content`), {
      query: { locale: locale || undefined },
    });
  }

  // -- project ---------------------------------------------------------------

  getProject(): Promise<Project> {
    return this.request("GET", this.projectPath(""));
  }

  // -- internals -------------------------------------------------------------

  private projectPath(suffix: string): string {
    return `/v1/projects/${encodeURIComponent(this.projectId || "current")}${suffix}`;
  }

  private withSourceLocale<B extends object>(body: B): B {
    if (this.sourceLocale && (body as { sourceLocale?: string }).sourceLocale === undefined) {
      return { ...body, sourceLocale: this.sourceLocale };
    }
    return body;
  }

  private async request<R>(method: string, path: string, opts: RequestOptions = {}): Promise<R> {
    let url = this.baseUrl + path;
    if (opts.query) {
      const pairs: string[] = [];
      for (const key of Object.keys(opts.query)) {
        const value = opts.query[key];
        if (value !== undefined) pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
      }
      if (pairs.length) url += `?${pairs.join("&")}`;
    }

    const headers: Record<string, string> = { accept: "application/json" };
    if (opts.auth !== false && this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    const init: RequestInit = { method, headers };
    if (opts.body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }

    const doFetch = this.fetchImpl ?? (globalThis as { fetch?: typeof fetch }).fetch;
    if (typeof doFetch !== "function") {
      throw new GenericTranslationApiError("No fetch implementation available; pass one via the `fetch` option", 0, "network_error");
    }

    let response: Response;
    try {
      // Called unbound on purpose: Workers reject fetch invoked with a foreign `this`.
      response = await doFetch(url, init);
    } catch (err) {
      throw new GenericTranslationApiError(
        `Request to ${method} ${path} failed: ${err instanceof Error ? err.message : String(err)}`,
        0,
        "network_error",
      );
    }

    let text = "";
    try {
      text = await response.text();
    } catch {
      // treated as an empty body below
    }
    let data: unknown;
    let parsed = false;
    if (text) {
      try {
        data = JSON.parse(text);
        parsed = true;
      } catch {
        // not JSON
      }
    }

    if (!response.ok) {
      const body = (parsed && data && typeof data === "object" ? data : {}) as { error?: unknown; code?: unknown };
      const message =
        typeof body.error === "string" && body.error
          ? body.error
          : `${method} ${path} failed with status ${response.status}`;
      const code =
        typeof body.code === "string" && body.code
          ? body.code
          : STATUS_CODES[response.status] ?? (response.status >= 500 ? "internal" : "invalid_request");
      throw new GenericTranslationApiError(message, response.status, code);
    }

    if (text && !parsed) {
      throw new GenericTranslationApiError(`Expected JSON from ${method} ${path}`, response.status, "invalid_response");
    }
    return data as R;
  }
}
