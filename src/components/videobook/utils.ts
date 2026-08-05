export function resolveImageSrc(imageUrl?: string | null): string | null {
  if (!imageUrl) return null;
  if (imageUrl.startsWith("data:") || imageUrl.startsWith("http://") || imageUrl.startsWith("https://")) return imageUrl;
  if (imageUrl.startsWith("prompt:")) return null;
  if (imageUrl.startsWith("/")) return `/api/files/${encodeURIComponent(imageUrl)}`;
  return null;
}

export function openImageInNewTab(imageUrl?: string | null): void {
  const src = resolveImageSrc(imageUrl);
  if (!src) return;
  if (src.startsWith("data:")) {
    const parts = src.split(",");
    if (parts.length < 2) { window.open(src, "_blank"); return; }
    const mimeMatch = parts[0].match(/:(.*?)(?:;base64)?$/);
    const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
    const binary = atob(parts[1]);
    const len = binary.length;
    const buf = new Uint8Array(len);
    for (let i = 0; i < len; i++) buf[i] = binary.charCodeAt(i);
    const blob = new Blob([buf], { type: mime });
    const blobUrl = URL.createObjectURL(blob);
    const w = window.open(blobUrl, "_blank");
    if (w) w.onload = () => setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  } else {
    window.open(src, "_blank");
  }
}
