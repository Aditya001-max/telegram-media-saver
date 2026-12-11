import type { DownloadStatus, MediaKind } from '../shared/protocol';

export interface ButtonController {
  root: HTMLElement;
  setState(status: DownloadStatus, progress?: number, detail?: string): void;
}

export interface CreateButtonOptions {
  kind: MediaKind;
  filename: string;
  restricted?: boolean;
  onAction: () => void;
  onCancel: () => void;
}

function defaultLabelForKind(kind: MediaKind): string {
  return kind === 'audio' || kind === 'voice' ? 'DOWNLOAD AUDIO' : 'DOWNLOAD';
}

/** Creates an accessible inline download button + cancel control with live progress bar. */
export function createMediaButton(doc: Document, options: CreateButtonOptions): ButtonController {
  const root = doc.createElement('div');
  root.className = 'tgms-btn-group';

  const mainBtn = doc.createElement('button');
  mainBtn.type = 'button';
  mainBtn.className = 'tgms-btn';
  mainBtn.dataset.tgmsControl = 'download';

  const progressFill = doc.createElement('span');
  progressFill.className = 'tgms-btn-progress';
  progressFill.setAttribute('aria-hidden', 'true');

  const labelEl = doc.createElement('span');
  labelEl.className = 'tgms-btn-label';

  mainBtn.append(progressFill, labelEl);

  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'tgms-cancel-btn';
  cancelBtn.textContent = '×';
  cancelBtn.title = 'Cancel download';
  cancelBtn.setAttribute('aria-label', `Cancel download for ${options.filename}`);
  cancelBtn.hidden = true;

  mainBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    event.preventDefault();
    options.onAction();
  });

  cancelBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    event.preventDefault();
    options.onCancel();
  });

  const errorEl = doc.createElement('span');
  errorEl.className = 'tgms-btn-error';
  errorEl.hidden = true;

  root.append(mainBtn, cancelBtn, errorEl);

  const idleLabel = defaultLabelForKind(options.kind);

  const setState = (status: DownloadStatus, progress = 0, detail?: string): void => {
    const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
    mainBtn.dataset.status = status;
    progressFill.style.width = status === 'downloading' ? `${pct}%` : '0%';
    errorEl.hidden = status !== 'error' || !detail;
    errorEl.textContent = status === 'error' && detail ? detail : '';

    if (status === 'restricted') {
      mainBtn.disabled = true;
      cancelBtn.hidden = true;
      labelEl.textContent = 'RESTRICTED';
      mainBtn.title = 'Saving content is restricted in this chat';
      mainBtn.setAttribute('aria-label', `${options.filename}: saving restricted`);
      return;
    }

    mainBtn.disabled = status === 'queued' || status === 'downloading';
    cancelBtn.hidden = status !== 'queued' && status !== 'downloading';

    switch (status) {
      case 'queued':
        labelEl.textContent = 'QUEUED';
        mainBtn.setAttribute('aria-label', `${options.filename}: queued for download`);
        break;
      case 'downloading':
        labelEl.textContent = `${pct}%`;
        mainBtn.setAttribute('aria-label', `${options.filename}: downloading ${pct}%`);
        break;
      case 'completed':
        labelEl.textContent = 'SAVED';
        mainBtn.title = 'Click to download again';
        mainBtn.setAttribute('aria-label', `${options.filename}: saved. Click to download again`);
        break;
      case 'error':
        labelEl.textContent = 'RETRY';
        mainBtn.title = detail || 'Download failed. Click to retry.';
        mainBtn.setAttribute(
          'aria-label',
          `${options.filename}: failed (${detail || 'error'}). Click to retry`,
        );
        break;
      case 'cancelled':
        labelEl.textContent = idleLabel;
        mainBtn.title = 'Download cancelled. Click to download.';
        mainBtn.setAttribute('aria-label', `Download ${options.filename}`);
        break;
      default:
        labelEl.textContent = idleLabel;
        mainBtn.title = `Download ${options.filename}`;
        mainBtn.setAttribute('aria-label', `Download ${options.filename}`);
        break;
    }
  };

  setState(options.restricted ? 'restricted' : 'idle', 0);

  return { root, setState };
}
