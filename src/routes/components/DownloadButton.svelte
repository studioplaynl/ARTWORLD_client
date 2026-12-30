<script>
  import { getFile } from '../../helpers/nakamaHelpers';
  import { Error as ErrorStore } from '../../session';

  export const col = null;
  export let row;

  let downloading = false;

  function getFileExtension(filePath) {
    if (!filePath || typeof filePath !== 'string') return 'png';
    const cleanPath = filePath.split('?')[0];
    const fileName = cleanPath.split('/').pop() || '';
    const dotIndex = fileName.lastIndexOf('.');
    if (dotIndex > 0 && dotIndex < fileName.length - 1) {
      return fileName.slice(dotIndex + 1).toLowerCase();
    }
    return 'png';
  }

  function buildFilename(targetRow) {
    const ext = getFileExtension(targetRow?.value?.url);
    const parts = [
      targetRow?.username,
      targetRow?.value?.displayname || targetRow?.key,
    ].filter(Boolean);
    const rawName = parts.length > 0 ? parts.join('_') : 'artwork';
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const suffix = `.${ext}`;
    return safeName.toLowerCase().endsWith(suffix)
      ? safeName
      : `${safeName}${suffix}`;
  }

  function triggerLinkClick(href, options = {}) {
    const link = document.createElement('a');
    link.href = href;
    if (options.download) link.download = options.download;
    if (options.target) link.target = options.target;
    if (options.rel) link.rel = options.rel;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  async function handleDownload() {
    if (downloading) return;

    const fileUrl = row?.value?.url;
    if (!fileUrl) {
      ErrorStore.set('No file URL available for download');
      return;
    }

    downloading = true;
    try {
      const presignedUrl = await getFile(fileUrl);
      if (!presignedUrl) {
        ErrorStore.set('Failed to get download URL');
        return;
      }

      const filename = buildFilename(row);
      try {
        const response = await fetch(presignedUrl);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        triggerLinkClick(objectUrl, { download: filename });
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      } catch {
        triggerLinkClick(presignedUrl, {
          target: '_blank',
          rel: 'noopener noreferrer',
        });
      }
    } catch (err) {
      ErrorStore.set(
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to download file',
      );
    } finally {
      downloading = false;
    }
  }
</script>

<main>
  <button
    type="button"
    class="clear-button-styles"
    disabled="{downloading}"
    aria-busy="{downloading}"
    on:click="{handleDownload}"
  >
    <img
      class="download"
      src="/assets/SHB/svg/AW-icon-save.svg"
      alt="download item"
    />
  </button>
</main>

<style>
  img.download {
    width: 42px;
    cursor: pointer;
  }

  button:disabled {
    cursor: wait;
    opacity: 0.5;
  }

  button:disabled img.download {
    cursor: wait;
  }
</style>
