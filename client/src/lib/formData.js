/** A multipart body. Files go last in `fields`: the server reads the text before them. */
export function formData(fields) {
  const body = new FormData();
  Object.entries(fields).forEach(([k, v]) => body.append(k, v));
  return body;
}
