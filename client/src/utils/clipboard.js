// Download and copy helpers for text made in the browser.

// Starts a download of text made in the browser. Nothing is sent to the server.
export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

// Older copy method: put the text in a hidden box, select it, and copy.
function copyWithTextarea(text) {
  const box = document.createElement('textarea')
  box.value = text
  box.style.position = 'fixed'
  box.style.opacity = '0'
  document.body.appendChild(box)
  box.select()
  const ok = document.execCommand('copy')
  box.remove()
  return ok
}

/** Copies text; returns true when it worked. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Some browsers block the modern clipboard API. Fall back to the older way.
    return copyWithTextarea(text)
  }
}
