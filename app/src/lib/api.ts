import type { AnalysisResult, AnalysisTargetPayload, JobStatus } from '@shared/guide';
import { API_URL, APP_TOKEN } from './config';
import { mimeForUpload, type FileKind, type PickedFile } from './files';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly rejected: { name: string; reason: string }[] = [],
  ) {
    super(message);
  }
}

function headers(): Record<string, string> {
  return APP_TOKEN ? { 'x-app-token': APP_TOKEN } : {};
}

const NETWORK_MESSAGE = `Nije moguće spojiti se na server (${API_URL}). Provjeri internetsku vezu i da je server pokrenut.`;

async function json<T>(res: Response): Promise<T> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON body
  }
  if (!res.ok) {
    const b = body as { error?: string; rejected?: { name: string; reason: string }[] } | null;
    throw new ApiError(b?.error ?? `Greška servera (${res.status}).`, res.status, b?.rejected ?? []);
  }
  return body as T;
}

export interface UploadResponse {
  jobId: string;
  rejected: { name: string; reason: string }[];
}

/** Uploads materials with byte-level progress (fetch has no upload progress, so XHR is used). */
export function startJob(
  files: { file: PickedFile; kind: FileKind }[],
  target: AnalysisTargetPayload,
  onProgress: (fraction: number) => void,
): { promise: Promise<UploadResponse>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<UploadResponse>((resolve, reject) => {
    const form = new FormData();
    for (const { file, kind } of files) {
      // React Native's FormData accepts { uri, name, type } objects for file parts.
      form.append('files', { uri: file.uri, name: file.name, type: mimeForUpload(file, kind) } as unknown as Blob);
    }
    form.append('subject', target.subject);
    form.append('scaleId', target.scaleId);
    form.append('value', target.value);
    if (target.tier) form.append('tier', target.tier);

    xhr.open('POST', `${API_URL}/jobs`);
    for (const [k, v] of Object.entries(headers())) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: { error?: string; jobId?: string; rejected?: { name: string; reason: string }[] } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // ignore
      }
      if (xhr.status === 202 && body.jobId) resolve({ jobId: body.jobId, rejected: body.rejected ?? [] });
      else reject(new ApiError(body.error ?? `Slanje nije uspjelo (${xhr.status}).`, xhr.status, body.rejected ?? []));
    };
    xhr.onerror = () => reject(new ApiError(NETWORK_MESSAGE, null));
    xhr.ontimeout = () => reject(new ApiError('Slanje je predugo trajalo. Pokušaj ponovo.', null));
    xhr.onabort = () => reject(new ApiError('Slanje je otkazano.', null));
    xhr.timeout = 10 * 60 * 1000;
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers: { ...headers(), ...(init?.headers ?? {}) } });
  } catch {
    throw new ApiError(NETWORK_MESSAGE, null);
  }
  return json<T>(res);
}

export function getJobStatus(jobId: string): Promise<JobStatus> {
  return request<JobStatus>(`/jobs/${encodeURIComponent(jobId)}`);
}

export function getJobResult(jobId: string): Promise<AnalysisResult> {
  return request<AnalysisResult>(`/jobs/${encodeURIComponent(jobId)}/result`);
}

/** Removes the job and all its data from the server (also cancels a running analysis). */
export async function deleteJob(jobId: string): Promise<void> {
  try {
    await fetch(`${API_URL}/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE', headers: headers() });
  } catch {
    // Best effort; the server also deletes jobs automatically after a short expiry.
  }
}

export async function checkServer(): Promise<{ ok: boolean; aiConfigured: boolean }> {
  return request('/health');
}
