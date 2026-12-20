import { api } from '@/lib/api';

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Download an authenticated file (CSV/PDF) from the API. */
export async function downloadFile(path, params, fallbackName = 'download') {
  const res = await api.get(path, { params, responseType: 'blob' });
  const disposition = res.headers['content-disposition'] || '';
  saveBlob(res.data, disposition.match(/filename="?([^";]+)"?/)?.[1] || fallbackName);
}
