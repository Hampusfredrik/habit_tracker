// Saving a generated file. On iOS the Web Share API with files lets the user
// put it in Files / iCloud Drive; elsewhere the file is downloaded.
// https://developer.mozilla.org/en-US/docs/Web/API/Navigator/canShare
// https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share

export type SaveResult = 'shared' | 'downloaded' | 'cancelled' | 'failed';

export async function saveFile(name: string, blob: Blob, nav: Navigator = navigator): Promise<SaveResult> {
  const file = new File([blob], name, { type: blob.type });
  if (typeof nav.canShare === 'function' && typeof nav.share === 'function' && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file] });
      return 'shared';
    } catch (err) {
      // AbortError: the user closed the share sheet.
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      // Otherwise fall through and try a normal download.
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}
