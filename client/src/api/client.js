// One helper for every call from React to our backend.
// It always returns the JSON data, or throws an Error with a message the user can read.
// timeoutMs (optional) stops waiting after that long, so the page never hangs.
export async function postJson(url, body, { timeoutMs } = {}) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch (err) {
    if (err?.name === 'TimeoutError') {
      throw new Error('The server took too long to answer. Please try again.', { cause: err });
    }
    throw new Error('Cannot reach the server. Is the backend running?', { cause: err });
  }

  // Our backend always answers in JSON, even for errors: { "error": "..." }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error || `Request failed with status ${response.status}`);
    error.status = response.status; // lets a page pick the right recovery, such as Edit URL or Try again
    throw error;
  }
  return data;
}
/**
 * Uploads one file as raw bytes and returns the JSON answer.
 * Uses XMLHttpRequest because fetch cannot report upload progress.
 * onProgress(percent) runs while the file is sent; onSent() runs once all bytes are sent.
 * Returns { promise, abort }.
 */
export function uploadFile(url, file, { onProgress, onSent } = {}) {
  const xhr = new XMLHttpRequest()
  const promise = new Promise((resolve, reject) => {
    xhr.open('POST', url)
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name))
    xhr.setRequestHeader('X-File-Type', file.type || '')
    xhr.responseType = 'json'
    xhr.timeout = 120000 // two minutes, so the page never waits forever

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100))
    }
    xhr.upload.onload = () => onSent?.()
    xhr.onload = () => {
      const data = xhr.response
      if (xhr.status >= 200 && xhr.status < 300 && data) resolve(data)
      else reject(new Error(data?.error || `Upload failed with status ${xhr.status}`))
    }
    xhr.onerror = () => reject(new Error('Cannot reach the server. Is the backend running?'))
    xhr.ontimeout = () => reject(new Error('The upload took too long. Check your connection and try again.'))
    xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), { cancelled: true }))
    xhr.send(file)
  })
  return { promise, abort: () => xhr.abort() }
}
