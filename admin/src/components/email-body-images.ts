import { apiGetBlob } from '@/lib/api-client';

/** Fill private email images for the signed-in admin. Saved HTML keeps only data-file-id. */
export function showStoredEmailImages(root: ParentNode) {
  for (const image of root.querySelectorAll('img[data-file-id]')) {
    if (!(image instanceof HTMLImageElement)) continue;
    if (image.src.startsWith('blob:') || image.src.startsWith('data:')) continue;
    const fileId = image.getAttribute('data-file-id');
    if (!fileId) continue;
    void apiGetBlob(`/api/files/${fileId}`)
      .then((blob) => {
        image.removeAttribute('src');
        image.src = URL.createObjectURL(blob);
      })
      .catch(() => {
        image.alt = image.alt || 'Image unavailable';
      });
  }
}
