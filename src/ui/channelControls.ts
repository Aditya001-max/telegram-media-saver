export interface ChannelBarOptions {
  months: string[];
  onDownloadAll: () => void;
  onDownloadMonth: (month: string) => void;
  onStop: () => void;
}

export interface ChannelBarController {
  root: HTMLElement;
  setMonths(months: string[]): void;
  setRunning(running: boolean, statusText?: string): void;
}

/** Creates the channel info panel batch-download toolbar (Download all / by month / Stop). */
export function createChannelControlsBar(
  doc: Document,
  options: ChannelBarOptions,
): ChannelBarController {
  const root = doc.createElement('div');
  root.className = 'tgms-channel-bar';
  root.dataset.tgmsChannelBar = 'true';

  const allBtn = doc.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'tgms-channel-btn';
  allBtn.textContent = 'Download all media';

  const monthSelect = doc.createElement('select');
  monthSelect.className = 'tgms-channel-select';
  monthSelect.setAttribute('aria-label', 'Filter media by month');

  const monthBtn = doc.createElement('button');
  monthBtn.type = 'button';
  monthBtn.className = 'tgms-channel-btn';
  monthBtn.textContent = 'Download month';

  const stopBtn = doc.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'tgms-channel-btn tgms-channel-btn--stop';
  stopBtn.textContent = 'Stop';
  stopBtn.hidden = true;

  const statusEl = doc.createElement('span');
  statusEl.className = 'tgms-channel-status';

  const setMonths = (months: string[]): void => {
    const previous = monthSelect.value;
    monthSelect.replaceChildren();
    const list = months.length > 0 ? months : ['Current view'];
    for (const label of list) {
      const opt = doc.createElement('option');
      opt.value = label === 'Current view' ? '' : label;
      opt.textContent = label;
      monthSelect.appendChild(opt);
    }
    if (previous && list.includes(previous)) {
      monthSelect.value = previous;
    }
  };

  const setRunning = (running: boolean, statusText = ''): void => {
    allBtn.disabled = running;
    monthBtn.disabled = running;
    monthSelect.disabled = running;
    stopBtn.hidden = !running;
    statusEl.textContent = statusText;
  };

  allBtn.addEventListener('click', () => options.onDownloadAll());
  monthBtn.addEventListener('click', () => options.onDownloadMonth(monthSelect.value));
  stopBtn.addEventListener('click', () => options.onStop());

  setMonths(options.months);
  root.append(allBtn, monthSelect, monthBtn, stopBtn, statusEl);

  return { root, setMonths, setRunning };
}
