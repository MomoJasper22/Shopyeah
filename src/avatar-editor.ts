import { showToast } from './supabase';

export interface AvatarCropOptions {
  title?: string;
  onSave: (croppedFile: File, previewDataUrl: string) => Promise<void> | void;
}

const STAGE_SIZE = 260;
const EXPORT_SIZE = 400;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

export function openAvatarCropModal(source: File | string, options: AvatarCropOptions): void {
  let modal = document.getElementById('avatar-crop-modal') as HTMLElement | null;
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'avatar-crop-modal';
    modal.className = 'modal-overlay';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'avatar-crop-title');
    modal.innerHTML = `
      <div class="modal-content avatar-crop-card">
        <button type="button" class="modal-close-btn" id="avatar-crop-close" aria-label="Close photo editor">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>

        <h2 id="avatar-crop-title" class="avatar-crop-title">Edit Profile Picture</h2>
        <p class="avatar-crop-subtitle">Drag to reposition and use the slider to zoom in or out.</p>

        <div class="avatar-crop-stage" id="avatar-crop-stage" aria-label="Profile picture crop area">
          <img id="avatar-crop-img" class="avatar-crop-img" alt="Crop preview" draggable="false" />
          <div class="avatar-crop-mask" aria-hidden="true"></div>
          <div class="avatar-crop-ring" aria-hidden="true"></div>
        </div>

        <div class="avatar-crop-controls">
          <div class="avatar-crop-zoom-row">
            <button type="button" class="btn btn-outline btn-xs" id="avatar-zoom-out" aria-label="Zoom out">-</button>
            <input
              type="range"
              id="avatar-zoom-range"
              class="avatar-zoom-range"
              min="1"
              max="3"
              step="0.05"
              value="1"
              aria-label="Zoom level"
            />
            <button type="button" class="btn btn-outline btn-xs" id="avatar-zoom-in" aria-label="Zoom in">+</button>
          </div>
          <button type="button" class="link-btn" id="avatar-crop-reset">Reset position</button>
        </div>

        <div class="avatar-crop-actions">
          <button type="button" class="btn btn-outline" id="avatar-crop-cancel">Cancel</button>
          <button type="button" class="btn" id="avatar-crop-save">Save Photo</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }

  const titleEl = modal.querySelector('#avatar-crop-title') as HTMLElement;
  const stage = modal.querySelector('#avatar-crop-stage') as HTMLElement;
  const imgEl = modal.querySelector('#avatar-crop-img') as HTMLImageElement;
  const zoomRange = modal.querySelector('#avatar-zoom-range') as HTMLInputElement;
  const zoomOutBtn = modal.querySelector('#avatar-zoom-out') as HTMLButtonElement;
  const zoomInBtn = modal.querySelector('#avatar-zoom-in') as HTMLButtonElement;
  const resetBtn = modal.querySelector('#avatar-crop-reset') as HTMLButtonElement;
  const cancelBtn = modal.querySelector('#avatar-crop-cancel') as HTMLButtonElement;
  const closeBtn = modal.querySelector('#avatar-crop-close') as HTMLButtonElement;
  const saveBtn = modal.querySelector('#avatar-crop-save') as HTMLButtonElement;

  if (options.title) titleEl.textContent = options.title;

  let objectUrl: string | null = null;
  let naturalW = 0;
  let naturalH = 0;
  let baseScale = 1;
  let zoom = 1;
  let offsetX = 0;
  let offsetY = 0;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startOffsetX = 0;
  let startOffsetY = 0;
  let activePointerId: number | null = null;

  const clampOffsets = () => {
    if (!naturalW || !naturalH) return;
    const scale = baseScale * zoom;
    const scaledW = naturalW * scale;
    const scaledH = naturalH * scale;
    const maxX = Math.max(0, (scaledW - STAGE_SIZE) / 2);
    const maxY = Math.max(0, (scaledH - STAGE_SIZE) / 2);
    offsetX = Math.max(-maxX, Math.min(maxX, offsetX));
    offsetY = Math.max(-maxY, Math.min(maxY, offsetY));
  };

  const renderTransform = () => {
    if (!naturalW || !naturalH) return;
    clampOffsets();
    const scale = baseScale * zoom;
    const scaledW = naturalW * scale;
    const scaledH = naturalH * scale;
    imgEl.style.width = `${scaledW}px`;
    imgEl.style.height = `${scaledH}px`;
    imgEl.style.left = `${(STAGE_SIZE - scaledW) / 2 + offsetX}px`;
    imgEl.style.top = `${(STAGE_SIZE - scaledH) / 2 + offsetY}px`;
    zoomRange.value = String(zoom.toFixed(2));
  };

  const setZoom = (nextZoom: number) => {
    zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
    renderTransform();
  };

  const cleanup = () => {
    modal!.classList.remove('is-active');
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKeyDown);
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cleanup();
    }
  };

  stage.onpointerdown = (e: PointerEvent) => {
    if (!naturalW) return;
    dragging = true;
    activePointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    startOffsetX = offsetX;
    startOffsetY = offsetY;
    stage.classList.add('is-dragging');
    stage.setPointerCapture(e.pointerId);
  };

  stage.onpointermove = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    offsetX = startOffsetX + (e.clientX - dragStartX);
    offsetY = startOffsetY + (e.clientY - dragStartY);
    renderTransform();
  };

  const endDrag = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    dragging = false;
    activePointerId = null;
    stage.classList.remove('is-dragging');
    if (stage.hasPointerCapture(e.pointerId)) {
      stage.releasePointerCapture(e.pointerId);
    }
  };
  stage.onpointerup = endDrag;
  stage.onpointercancel = endDrag;

  stage.onwheel = (e: WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    setZoom(zoom + delta);
  };

  zoomRange.oninput = () => setZoom(parseFloat(zoomRange.value) || 1);
  zoomOutBtn.onclick = () => setZoom(zoom - 0.15);
  zoomInBtn.onclick = () => setZoom(zoom + 0.15);
  resetBtn.onclick = () => {
    zoom = 1;
    offsetX = 0;
    offsetY = 0;
    renderTransform();
  };

  closeBtn.onclick = cleanup;
  cancelBtn.onclick = cleanup;
  modal.onclick = (e) => {
    if (e.target === modal) cleanup();
  };

  saveBtn.onclick = async () => {
    if (!naturalW || !naturalH) return;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';

    try {
      const canvas = document.createElement('canvas');
      canvas.width = EXPORT_SIZE;
      canvas.height = EXPORT_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is unavailable in this browser.');

      const ratio = EXPORT_SIZE / STAGE_SIZE;
      const scale = baseScale * zoom * ratio;
      const drawW = naturalW * scale;
      const drawH = naturalH * scale;
      const drawX = (EXPORT_SIZE - drawW) / 2 + offsetX * ratio;
      const drawY = (EXPORT_SIZE - drawH) / 2 + offsetY * ratio;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
      ctx.drawImage(imgEl, drawX, drawY, drawW, drawH);

      const blob = await new Promise<Blob>((resolve, reject) => {
        try {
          canvas.toBlob(
            (b) => {
              if (b) resolve(b);
              else reject(new Error('Failed to export cropped image.'));
            },
            'image/jpeg',
            0.9
          );
        } catch (err) {
          reject(err);
        }
      });

      const fileName = `avatar-${Date.now()}.jpg`;
      const croppedFile = new File([blob], fileName, { type: 'image/jpeg' });
      const previewUrl = canvas.toDataURL('image/jpeg', 0.85);
      await options.onSave(croppedFile, previewUrl);
      cleanup();
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'SecurityError'
          ? 'This image cannot be cropped directly due to browser security. Please upload a new image file.'
          : err instanceof Error
            ? err.message
            : 'Could not save cropped photo.';
      showToast(msg, 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Photo';
    }
  };

  saveBtn.disabled = true;
  imgEl.removeAttribute('src');

  imgEl.onload = () => {
    naturalW = imgEl.naturalWidth || STAGE_SIZE;
    naturalH = imgEl.naturalHeight || STAGE_SIZE;
    baseScale = Math.max(STAGE_SIZE / naturalW, STAGE_SIZE / naturalH);
    zoom = 1;
    offsetX = 0;
    offsetY = 0;
    saveBtn.disabled = false;
    renderTransform();
  };

  imgEl.onerror = () => {
    showToast('Unable to load image for editing.', 'error');
    cleanup();
  };

  if (typeof source === 'string') {
    imgEl.crossOrigin = 'anonymous';
    imgEl.src = source;
  } else {
    imgEl.removeAttribute('crossOrigin');
    objectUrl = URL.createObjectURL(source);
    imgEl.src = objectUrl;
  }

  modal.classList.add('is-active');
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', onKeyDown);
}
