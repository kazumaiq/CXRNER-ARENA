const TOKEN_KEY = "cxrner_arena_token";

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const resp = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    const code = typeof data.error === "string" ? data.error : `http_${resp.status}`;
    const msg = typeof data.message === "string" ? data.message : "Не удалось выполнить запрос";
    throw new ApiError(resp.status, code, msg);
  }
  return data as T;
}

export function uploadWithProgress(
  path: string,
  formData: FormData,
  onProgress: (pct: number) => void
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path, true);
    const token = getStoredToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || "{}") as Record<string, unknown>;
        if (xhr.status >= 200 && xhr.status < 300) resolve(json);
        else reject(new ApiError(xhr.status, String(json.error || "upload_error"), String(json.message || "Ошибка загрузки")));
      } catch {
        reject(new ApiError(xhr.status, "upload_error", "Ошибка ответа сервера"));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "network_error", "Нет связи при загрузке"));
    xhr.timeout = 90000;
    xhr.ontimeout = () => reject(new ApiError(0, "upload_timeout", "Нет ответа от сервера. Повтори сохранение."));
    xhr.onabort = () => reject(new ApiError(0, "upload_abort", "Загрузка прервана"));
    xhr.send(formData);
  });
}
