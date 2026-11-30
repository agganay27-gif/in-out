'use strict';

const fileInput = document.querySelector('#file-input');
const sequenceList = document.querySelector('#sequence-list');
const sequenceEmpty = document.querySelector('#sequence-empty');
const sequenceSummary = document.querySelector('#sequence-summary');
const imageCount = document.querySelector('#image-count');
const previewStage = document.querySelector('#preview-stage');
const stageBackdrop = document.querySelector('#stage-backdrop');
const stageLayers = document.querySelector('#stage-layers');
const stageEmpty = document.querySelector('#stage-empty');
const sceneCount = document.querySelector('#scene-count');
const sceneState = document.querySelector('#scene-state');
const feedback = document.querySelector('#feedback');
const motionNote = document.querySelector('#motion-note');
const holdRange = document.querySelector('#hold-range');
const holdOutput = document.querySelector('#hold-output');
const zoomRange = document.querySelector('#zoom-range');
const zoomOutput = document.querySelector('#zoom-output');
const frameRateRange = document.querySelector('#frame-rate-range');
const frameRateOutput = document.querySelector('#frame-rate-output');
const zoomSizeRange = document.querySelector('#zoom-size-range');
const zoomSizeOutput = document.querySelector('#zoom-size-output');
const ratioButtons = document.querySelectorAll('[data-select-ratio]');
const speedCurveSvg = document.querySelector('#speed-curve');
const speedCurvePath = document.querySelector('#curve-path');
const speedCurveGuides = document.querySelector('#curve-guides');
const speedCurveHandles = [
  document.querySelector('#curve-handle-first'),
  document.querySelector('#curve-handle-second')
];
const resetSpeedCurveButton = document.querySelector('#reset-speed-curve');
const themeToggle = document.querySelector('#theme-toggle');
const playButton = document.querySelector('#play-button');
const pauseButton = document.querySelector('#pause-button');
const restartButton = document.querySelector('#restart-button');
const exportButton = document.querySelector('#export-button');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const ratioDimensions = {
  '16:9': [16, 9],
  '4:3': [4, 3],
  '1:1': [1, 1],
  '4:5': [4, 5],
  '9:16': [9, 16]
};
const SUPPORTED_IMAGE_FORMATS = 'JPEG/JPG/JFIF/JPE, PNG, GIF, WebP, AVIF, BMP, SVG, HEIC/HEIF/HIF (including HEVC-encoded HEIF), TIFF/TIF, and ICO';
const IMAGE_MIME_TYPES = new Set([
  'image/avif', 'image/bmp', 'image/gif', 'image/heic', 'image/heic-sequence', 'image/heif',
  'image/heif-sequence', 'image/hif', 'image/jpeg', 'image/pjpeg', 'image/png', 'image/svg+xml',
  'image/tiff', 'image/webp', 'image/x-ms-bmp', 'image/x-icon', 'image/vnd.microsoft.icon'
]);
const IMAGE_FILE_EXTENSIONS = /\.(avif|bmp|gif|heic|heif|hif|ico|jpe|jpe?g|jfif|png|svg|tif|tiff|webp)$/i;
const HEIF_MIME_TYPES = new Set(['image/heic', 'image/heic-sequence', 'image/heif', 'image/heif-sequence', 'image/hif']);
const HEIF_FILE_EXTENSIONS = /\.(heic|heif|hif)$/i;

let images = [];
let heicDecoderPromise = null;
let libheifModulePromise = null;
let lastZoomOrigin = null;
let speedCurve = { x1: 0.42, y1: 0.03, x2: 0.58, y2: 0.97 };
let activeSpeedCurvePoint = null;
let currentIndex = 0;
let isPlaying = false;
let loopStarted = false;
let holdTimer = null;
let holdStartedAt = 0;
let remainingHoldMs = 0;
let activeAnimations = [];
let isExporting = false;
let isCropping = false;
let draggedImageId = null;
let queuedFiles = Promise.resolve();

const ICONS = {
  up: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 12 5-5 5 5" /></svg>',
  down: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5" /></svg>',
  remove: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 6h10M8 6V4h4v2m2 0-.6 10H6.6L6 6m2.5 3v4m3-4v4" /></svg>'
};

function makeId() {
  return `image-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function secondsLabel(value) {
  return `${Number(value).toFixed(1).replace(/\.0$/, '')} s`;
}

function currentImage() {
  return images[currentIndex] || null;
}

function setFeedback(message) {
  if (!isExporting) feedback.textContent = message;
}

function setTheme(theme, persist = false) {
  const isDark = theme === 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  themeToggle.setAttribute('aria-pressed', String(isDark));
  themeToggle.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} mode`);
  themeToggle.title = `Switch to ${isDark ? 'light' : 'dark'} mode`;
  document.querySelector('meta[name="theme-color"]').content = isDark ? '#111111' : '#f9fbfc';

  if (persist) {
    try {
      localStorage.setItem('in-out-theme', isDark ? 'dark' : 'light');
    } catch {}
  }
}

function syncScene(preserveStack = false) {
  if (images.length === 0) {
    stageBackdrop.removeAttribute('src');
    stageBackdrop.classList.remove('is-visible');
    stageLayers.replaceChildren();
    stageEmpty.hidden = false;
    previewStage.setAttribute('aria-label', 'Animation preview. Add at least two images to begin.');
    return;
  }

  currentIndex = Math.min(Math.max(currentIndex, 0), images.length - 1);
  const image = currentImage();
  stageEmpty.hidden = true;

  if (!preserveStack) {
    stageBackdrop.src = image.url;
    stageBackdrop.classList.add('is-visible');
    stageLayers.replaceChildren();
    lastZoomOrigin = null;
  }

  previewStage.setAttribute('aria-label', `Preview showing image ${currentIndex + 1} of ${images.length}: ${image.name}`);
}

function renderSequence() {
  sequenceList.replaceChildren();
  sequenceEmpty.hidden = images.length > 0;
  sequenceList.hidden = images.length === 0;

  images.forEach((image, index) => {
    const item = document.createElement('li');
    item.className = 'sequence-item';
    item.dataset.id = image.id;
    item.draggable = images.length > 1 && !isCropping;
    if (index === currentIndex) {
      item.classList.add('is-current');
      item.setAttribute('aria-current', 'step');
    }

    const select = document.createElement('button');
    select.className = 'sequence-select';
    select.type = 'button';
    select.setAttribute('aria-label', `Preview image ${index + 1}: ${image.name}`);
    select.disabled = isCropping;

    const thumbnail = document.createElement('img');
    thumbnail.className = 'sequence-thumb';
    thumbnail.src = image.url;
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';

    const copy = document.createElement('span');
    copy.className = 'sequence-copy';

    const number = document.createElement('span');
    number.className = 'sequence-number';
    number.textContent = `Image ${index + 1}`;

    const name = document.createElement('span');
    name.className = 'sequence-name';
    name.textContent = image.name;
    name.title = image.name;

    copy.append(number, name);
    select.append(thumbnail, copy);
    select.addEventListener('click', () => selectImage(image.id));

    const actions = document.createElement('div');
    actions.className = 'sequence-actions';

    const moveUp = document.createElement('button');
    moveUp.type = 'button';
    moveUp.className = 'row-action';
    moveUp.innerHTML = ICONS.up;
    moveUp.setAttribute('aria-label', `Move ${image.name} earlier`);
    moveUp.title = 'Move earlier';
    moveUp.disabled = index === 0 || isCropping;
    moveUp.addEventListener('click', () => moveBy(index, -1));

    const moveDown = document.createElement('button');
    moveDown.type = 'button';
    moveDown.className = 'row-action';
    moveDown.innerHTML = ICONS.down;
    moveDown.setAttribute('aria-label', `Move ${image.name} later`);
    moveDown.title = 'Move later';
    moveDown.disabled = index === images.length - 1 || isCropping;
    moveDown.addEventListener('click', () => moveBy(index, 1));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'row-action';
    remove.innerHTML = ICONS.remove;
    remove.setAttribute('aria-label', `Remove ${image.name}`);
    remove.title = 'Remove image';
    remove.disabled = isCropping;
    remove.addEventListener('click', () => removeImage(image.id));

    actions.append(moveUp, moveDown, remove);
    item.append(select, actions);

    item.addEventListener('dragstart', (event) => {
      draggedImageId = image.id;
      item.classList.add('is-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', image.id);
    });

    item.addEventListener('dragend', () => {
      draggedImageId = null;
      item.classList.remove('is-dragging');
      sequenceList.querySelectorAll('.is-drop-target').forEach((row) => row.classList.remove('is-drop-target'));
    });

    item.addEventListener('dragover', (event) => {
      if (hasFiles(event)) return;
      const movingId = draggedImageId || event.dataTransfer.getData('text/plain');
      if (!movingId || movingId === image.id) return;
      event.preventDefault();
      item.classList.add('is-drop-target');
    });

    item.addEventListener('dragleave', () => item.classList.remove('is-drop-target'));

    item.addEventListener('drop', (event) => {
      if (hasFiles(event)) return;
      const movingId = draggedImageId || event.dataTransfer.getData('text/plain');
      if (!movingId || movingId === image.id) return;
      event.preventDefault();
      const bounds = item.getBoundingClientRect();
      const insertAfter = event.clientY > bounds.top + bounds.height / 2;
      moveBeforeOrAfter(movingId, image.id, insertAfter);
    });

    sequenceList.append(item);
  });
}

function updateReadout() {
  const count = images.length;
  imageCount.textContent = `${count} ${count === 1 ? 'image' : 'images'}`;
  sequenceSummary.textContent = count === 0
    ? 'Add images in the order you want them to appear.'
    : `${count} ${count === 1 ? 'image' : 'images'} · drag to reorder`;
  sceneCount.textContent = count === 0 ? '0 / 0' : `${currentIndex + 1} / ${count}`;

  if (count === 0) {
    sceneState.textContent = 'Ready';
    setFeedback('Upload at least two images to make a loop.');
  } else if (count === 1) {
    sceneState.textContent = 'Add an image';
    setFeedback('Add one more image. The last image will loop back to the first.');
  } else if (isPlaying) {
    sceneState.textContent = 'Playing';
    setFeedback('The sequence plays in order, then loops back to the first image.');
  } else if (loopStarted) {
    sceneState.textContent = 'Paused';
    setFeedback(`Paused on image ${currentIndex + 1}. Resume to continue the loop.`);
  } else {
    sceneState.textContent = 'Ready';
    setFeedback('Play starts at image 1. After the last image, the loop returns to image 1.');
  }

  if (count > 0) {
    const image = currentImage();
    previewStage.setAttribute('aria-label', `Preview showing image ${currentIndex + 1} of ${count}: ${image.name}`);
  }
}

function updateButtons() {
  const canLoop = images.length > 1;
  playButton.disabled = !canLoop || isPlaying || isCropping;
  pauseButton.disabled = !isPlaying || isCropping;
  restartButton.disabled = !canLoop || isCropping;
  exportButton.disabled = !canLoop || isExporting || isCropping;
  fileInput.disabled = isCropping;
  ratioButtons.forEach((button) => {
    button.disabled = isCropping;
  });
  document.querySelectorAll('[data-open-picker]').forEach((button) => {
    button.disabled = isCropping;
  });
  sequenceList.querySelectorAll('button').forEach((button) => {
    button.disabled = isCropping;
  });

  const playLabel = playButton.querySelector('span');
  playLabel.textContent = loopStarted ? 'Resume loop' : 'Play loop';
}

function renderAll({ preserveStack = false } = {}) {
  renderSequence();
  syncScene(preserveStack);
  updateReadout();
  updateButtons();
}

function clearScheduledWork() {
  if (holdTimer !== null) {
    window.clearTimeout(holdTimer);
    holdTimer = null;
  }
  activeAnimations.forEach((animation) => {
    animation.onfinish = null;
    animation.cancel();
  });
  activeAnimations = [];
  isPlaying = false;
  holdStartedAt = 0;
  remainingHoldMs = 0;
}

function stopPlayback({ reset = false } = {}) {
  clearScheduledWork();
  loopStarted = false;
  if (reset) currentIndex = 0;
  renderAll();
}

function selectImage(id) {
  if (isCropping) return;
  const index = images.findIndex((image) => image.id === id);
  if (index < 0) return;
  clearScheduledWork();
  loopStarted = false;
  currentIndex = index;
  renderAll();
}

function scheduleHold(milliseconds) {
  if (!isPlaying || images.length < 2) return;
  if (holdTimer !== null) window.clearTimeout(holdTimer);
  remainingHoldMs = Math.max(0, milliseconds);
  holdStartedAt = performance.now();
  holdTimer = window.setTimeout(() => {
    holdTimer = null;
    remainingHoldMs = 0;
    startTransition();
  }, remainingHoldMs);
}

function randomZoomOrigin() {
  const margin = 0.16;
  let origin = {
    x: margin + Math.random() * (1 - margin * 2),
    y: margin + Math.random() * (1 - margin * 2)
  };

  for (let attempt = 0; attempt < 6 && lastZoomOrigin; attempt += 1) {
    const distance = Math.hypot(origin.x - lastZoomOrigin.x, origin.y - lastZoomOrigin.y);
    if (distance >= 0.2) break;
    origin = {
      x: margin + Math.random() * (1 - margin * 2),
      y: margin + Math.random() * (1 - margin * 2)
    };
  }

  lastZoomOrigin = origin;
  return origin;
}

function addStackedLayer(image) {
  const previousComposition = stageLayers.firstElementChild;
  const element = document.createElement('div');
  element.className = 'stage-composition';

  const imageElement = document.createElement('img');
  imageElement.className = 'stage-layer';
  imageElement.src = image.url;
  imageElement.alt = '';
  imageElement.setAttribute('aria-hidden', 'true');
  element.append(imageElement);

  if (previousComposition) element.append(previousComposition);
  stageLayers.replaceChildren(element);
  return { element, scale: 1, x: 0, y: 0 };
}

function layerTransform(scale, x, y) {
  return `translate(${x * 100}%, ${y * 100}%) scale(${scale})`;
}

function applyLayerTransform(layer) {
  layer.element.style.transform = layerTransform(layer.scale, layer.x, layer.y);
}

function commitLayerScale(layer, factor, origin) {
  layer.scale *= factor;
  layer.x = layer.x * factor + (1 - factor) * origin.x;
  layer.y = layer.y * factor + (1 - factor) * origin.y;
  applyLayerTransform(layer);
}

function cubicBezierCoordinate(t, firstControl, secondControl) {
  const inverse = 1 - t;
  return 3 * inverse * inverse * t * firstControl
    + 3 * inverse * t * t * secondControl
    + t * t * t;
}

function speedProgressAt(time, curve = speedCurve) {
  if (time <= 0) return 0;
  if (time >= 1) return 1;

  let low = 0;
  let high = 1;
  let parameter = time;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const x = cubicBezierCoordinate(parameter, curve.x1, curve.x2);
    if (x < time) low = parameter;
    else high = parameter;
    parameter = (low + high) / 2;
  }
  return cubicBezierCoordinate(parameter, curve.y1, curve.y2);
}

function zoomKeyframes(layer, factor, origin, frameCount) {
  const endScale = layer.scale * factor;
  const endX = layer.x * factor + (1 - factor) * origin.x;
  const endY = layer.y * factor + (1 - factor) * origin.y;

  return Array.from({ length: frameCount + 1 }, (_, frame) => {
    const offset = frame / frameCount;
    const progress = speedProgressAt(offset);
    const scale = layer.scale + (endScale - layer.scale) * progress;
    const x = layer.x + (endX - layer.x) * progress;
    const y = layer.y + (endY - layer.y) * progress;
    return {
      offset,
      transform: layerTransform(scale, x, y),
      easing: frame < frameCount ? 'steps(1, end)' : 'linear'
    };
  });
}

function incomingZoomKeyframes(factor, frameCount) {
  const startScale = 1 / factor;
  return Array.from({ length: frameCount + 1 }, (_, frame) => {
    const offset = frame / frameCount;
    const progress = speedProgressAt(offset);
    const scale = startScale + (1 - startScale) * progress;
    return {
      offset,
      transform: `scale(${scale})`,
      easing: frame < frameCount ? 'steps(1, end)' : 'linear'
    };
  });
}

function drawSpeedCurve() {
  const left = 24;
  const right = 276;
  const top = 16;
  const bottom = 118;
  const spanX = right - left;
  const spanY = bottom - top;
  const first = {
    x: left + speedCurve.x1 * spanX,
    y: bottom - speedCurve.y1 * spanY
  };
  const second = {
    x: left + speedCurve.x2 * spanX,
    y: bottom - speedCurve.y2 * spanY
  };

  speedCurvePath.setAttribute('d', `M${left} ${bottom} C${first.x} ${first.y} ${second.x} ${second.y} ${right} ${top}`);
  speedCurveGuides.setAttribute('d', `M${left} ${bottom}L${first.x} ${first.y} M${right} ${top}L${second.x} ${second.y}`);

  [first, second].forEach((point, index) => {
    const handle = speedCurveHandles[index];
    handle.setAttribute('cx', String(point.x));
    handle.setAttribute('cy', String(point.y));
    handle.setAttribute('aria-label', `${index === 0 ? 'First' : 'Second'} speed curve point: time ${Math.round((index === 0 ? speedCurve.x1 : speedCurve.x2) * 100)}%, speed ${Math.round((index === 0 ? speedCurve.y1 : speedCurve.y2) * 100)}%. Use arrow keys to adjust.`);
  });
}

function setSpeedCurvePoint(index, x, y) {
  const point = index === 0
    ? { xKey: 'x1', yKey: 'y1' }
    : { xKey: 'x2', yKey: 'y2' };
  speedCurve[point.xKey] = Math.min(1, Math.max(0, x));
  speedCurve[point.yKey] = Math.min(1, Math.max(0, y));
  drawSpeedCurve();
}

function moveSpeedCurvePointFromPointer(index, event) {
  const bounds = speedCurveSvg.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const svgX = ((event.clientX - bounds.left) / bounds.width) * 300;
  const svgY = ((event.clientY - bounds.top) / bounds.height) * 140;
  setSpeedCurvePoint(index, (svgX - 24) / 252, (118 - svgY) / 102);
}

function startTransition() {
  if (!isPlaying || images.length < 2) return;

  currentIndex = Math.min(currentIndex, images.length - 1);
  const fromIndex = currentIndex;
  const nextIndex = (fromIndex + 1) % images.length;
  const fromImage = images[fromIndex];
  const nextImage = images[nextIndex];
  const isReturningToFirst = nextIndex === 0;
  const zoomScale = Number(zoomSizeRange.value) / 100;
  const origin = randomZoomOrigin();

  stageBackdrop.src = nextImage.url;
  stageBackdrop.classList.add('is-visible');
  stageEmpty.hidden = true;
  const activeLayer = addStackedLayer(fromImage);
  sceneState.textContent = isReturningToFirst ? 'Returning to image 1' : `To image ${nextIndex + 1}`;
  setFeedback(isReturningToFirst
    ? 'The last image shrinks with earlier images nested inside it as image 1 zooms out from a close-up.'
    : `Image ${fromIndex + 1} shrinks with earlier images nested inside it as image ${nextIndex + 1} zooms out from a close-up.`);

  const nextLiveIndex = () => images.findIndex((image) => image.id === nextImage.id);
  const finishTransition = () => {
    const liveIndex = nextLiveIndex();
    if (liveIndex < 0) {
      clearScheduledWork();
      renderAll();
      return;
    }
    currentIndex = liveIndex;
    renderAll({ preserveStack: true });
    if (isPlaying) scheduleHold(Number(holdRange.value) * 1000);
  };

  if (reducedMotion.matches) {
    commitLayerScale(activeLayer, zoomScale, origin);
    finishTransition();
    return;
  }

  const duration = Number(zoomRange.value) * 1000;
  const frameCount = Math.max(1, Math.round((duration / 1000) * Number(frameRateRange.value)));
  stageBackdrop.style.transformOrigin = `${origin.x * 100}% ${origin.y * 100}%`;
  const outgoingAnimation = activeLayer.element.animate(zoomKeyframes(activeLayer, zoomScale, origin, frameCount), {
    duration,
    easing: 'linear',
    fill: 'forwards'
  });
  const incomingAnimation = stageBackdrop.animate(incomingZoomKeyframes(zoomScale, frameCount), {
    duration,
    easing: 'linear',
    fill: 'forwards'
  });
  activeAnimations = [outgoingAnimation, incomingAnimation];

  outgoingAnimation.onfinish = () => {
    if (activeAnimations[0] !== outgoingAnimation) return;
    outgoingAnimation.onfinish = null;
    commitLayerScale(activeLayer, zoomScale, origin);
    activeAnimations.forEach((animation) => {
      animation.onfinish = null;
      animation.cancel();
    });
    activeAnimations = [];
    stageBackdrop.style.transformOrigin = '';
    finishTransition();
  };
}

function playLoop() {
  if (images.length < 2 || isPlaying) return;

  if (activeAnimations.some((animation) => animation.playState === 'paused')) {
    isPlaying = true;
    activeAnimations.forEach((animation) => animation.play());
    updateReadout();
    updateButtons();
    return;
  }

  if (!loopStarted) {
    currentIndex = 0;
    loopStarted = true;
    remainingHoldMs = Number(holdRange.value) * 1000;
    renderAll();
  }

  isPlaying = true;
  updateReadout();
  updateButtons();
  scheduleHold(remainingHoldMs || Number(holdRange.value) * 1000);
}

function pausePlayback() {
  if (!isPlaying) return;
  isPlaying = false;

  if (holdTimer !== null) {
    window.clearTimeout(holdTimer);
    holdTimer = null;
    const elapsed = performance.now() - holdStartedAt;
    remainingHoldMs = Math.max(0, remainingHoldMs - elapsed);
  }

  activeAnimations.forEach((animation) => {
    if (animation.playState === 'running') animation.pause();
  });

  updateReadout();
  updateButtons();
}

function restartLoop() {
  if (images.length < 2) return;
  clearScheduledWork();
  loopStarted = false;
  currentIndex = 0;
  renderAll();
  playLoop();
}

function preserveCurrentImageId() {
  return currentImage()?.id || null;
}

function restoreCurrentImage(id, preferredIndex = 0) {
  const matchingIndex = images.findIndex((image) => image.id === id);
  currentIndex = matchingIndex >= 0
    ? matchingIndex
    : Math.min(Math.max(preferredIndex, 0), Math.max(images.length - 1, 0));
}

function moveBy(index, offset) {
  const targetIndex = Math.min(Math.max(index + offset, 0), images.length - 1);
  if (targetIndex === index) return;
  moveBeforeOrAfter(images[index].id, images[targetIndex].id, offset > 0);
}

function moveBeforeOrAfter(movingId, targetId, after) {
  if (isCropping || movingId === targetId) return;
  const currentId = preserveCurrentImageId();
  clearScheduledWork();
  loopStarted = false;

  const fromIndex = images.findIndex((image) => image.id === movingId);
  if (fromIndex < 0) return;
  const [movingImage] = images.splice(fromIndex, 1);
  const targetIndex = images.findIndex((image) => image.id === targetId);
  if (targetIndex < 0) {
    images.splice(fromIndex, 0, movingImage);
    restoreCurrentImage(currentId);
    renderAll();
    return;
  }

  images.splice(targetIndex + (after ? 1 : 0), 0, movingImage);
  restoreCurrentImage(currentId);
  renderAll();
}

function removeImage(id) {
  if (isCropping) return;
  const removedIndex = images.findIndex((image) => image.id === id);
  if (removedIndex < 0) return;
  const currentId = preserveCurrentImageId();
  clearScheduledWork();
  loopStarted = false;
  const [removed] = images.splice(removedIndex, 1);
  URL.revokeObjectURL(removed.url);

  if (currentId === id) {
    currentIndex = Math.min(removedIndex, Math.max(images.length - 1, 0));
  } else {
    restoreCurrentImage(currentId, removedIndex);
  }

  renderAll();
}

function loadImageElement(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('This image format could not be opened by the browser.'));
    image.src = url;
    if (image.complete && image.naturalWidth > 0) resolve(image);
  });
}

function isHeifFile(file) {
  const mimeType = (file.type || '').toLowerCase().split(';')[0].trim();
  return HEIF_MIME_TYPES.has(mimeType) || HEIF_FILE_EXTENSIONS.test(file.name || '');
}

function loadHeicDecoder() {
  if (typeof window.heic2any === 'function') return Promise.resolve(window.heic2any);
  if (!heicDecoderPromise) {
    heicDecoderPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('./assets/vendor/heic2any.min.js', document.baseURI).href;
      script.onload = () => {
        if (typeof window.heic2any === 'function') resolve(window.heic2any);
        else reject(new Error('The HEIC/HEIF converter did not initialize.'));
      };
      script.onerror = () => reject(new Error('The bundled HEIC/HEIF converter could not be loaded.'));
      document.head.append(script);
    }).catch((error) => {
      heicDecoderPromise = null;
      throw error;
    });
  }
  return heicDecoderPromise;
}

function makePngFile(sourceFile, blob) {
  if (!(blob instanceof Blob)) throw new Error('The HEIC/HEIF converter returned no image.');
  const baseName = sourceFile.name.replace(/\.[^/.]+$/, '') || 'image';
  return new File([blob], `${baseName}.png`, {
    type: 'image/png',
    lastModified: sourceFile.lastModified || Date.now()
  });
}

function loadLibheifModule() {
  if (!libheifModulePromise) {
    libheifModulePromise = new Promise((resolve, reject) => {
      const initialize = () => {
        if (typeof window.libheif !== 'function') {
          reject(new Error('The updated HEIF decoder did not initialize.'));
          return;
        }
        Promise.resolve(window.libheif()).then((module) => {
          if (!module || typeof module.HeifDecoder !== 'function') {
            reject(new Error('The updated HEIF decoder is missing its image API.'));
          } else {
            resolve(module);
          }
        }, reject);
      };

      if (typeof window.libheif === 'function') {
        initialize();
        return;
      }

      const script = document.createElement('script');
      script.src = new URL('./assets/vendor/libheif-bundle.js', document.baseURI).href;
      script.onload = initialize;
      script.onerror = () => reject(new Error('The updated HEIF decoder could not be loaded.'));
      document.head.append(script);
    }).catch((error) => {
      libheifModulePromise = null;
      throw error;
    });
  }
  return libheifModulePromise;
}

async function convertWithUpdatedLibheif(file) {
  const libheif = await loadLibheifModule();
  const decoder = new libheif.HeifDecoder();
  const decodedImages = decoder.decode(new Uint8Array(await file.arrayBuffer()));
  if (!decodedImages || decodedImages.length === 0) throw new Error('The HEIF decoder found no decodable image.');

  try {
    const image = decodedImages.find((candidate) => candidate.is_primary?.()) || decodedImages[0];
    const width = image.get_width();
    const height = image.get_height();
    if (!width || !height) throw new Error('The HEIF image has invalid dimensions.');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create a HEIF conversion canvas.');
    const imageData = context.createImageData(width, height);
    const displayedImage = await new Promise((resolve, reject) => {
      image.display(imageData, (result) => {
        if (result) resolve(result);
        else reject(new Error('The updated HEIF decoder could not render this image.'));
      });
    });
    context.putImageData(displayedImage, 0, 0);

    const pngBlob = await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('The browser could not encode the decoded HEIF image.'));
      }, 'image/png');
    });
    return makePngFile(file, pngBlob);
  } finally {
    decodedImages.forEach((image) => image.free?.());
  }
}

async function convertHeifFile(file) {
  if (!isHeifFile(file)) return file;

  try {
    const convert = await loadHeicDecoder();
    const result = await convert({ blob: file, toType: 'image/png' });
    const blob = Array.isArray(result) ? result[0] : result;
    return makePngFile(file, blob);
  } catch {
    try {
      return await convertWithUpdatedLibheif(file);
    } catch {
      // Let the browser's native decoders make one final attempt in cropFileToRatio.
      return file;
    }
  }
}

async function cropFileToRatio(file, ratio) {
  const decodedFile = await convertHeifFile(file);
  const sourceUrl = URL.createObjectURL(decodedFile);
  let bitmap = null;
  try {
    let image;
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(decodedFile);
        image = bitmap;
      } catch {
        // Fall back to the browser's regular image element decoder.
      }
    }
    if (!image) image = await loadImageElement(sourceUrl);

    const imageWidth = image.naturalWidth || image.width;
    const imageHeight = image.naturalHeight || image.height;
    if (!imageWidth || !imageHeight) throw new Error('The browser could not decode this image.');

    const [ratioWidth, ratioHeight] = ratioDimensions[ratio] || ratioDimensions['16:9'];
    const targetRatio = ratioWidth / ratioHeight;
    let cropWidth = imageWidth;
    let cropHeight = imageHeight;

    if (imageWidth / imageHeight > targetRatio) {
      cropWidth = imageHeight * targetRatio;
    } else {
      cropHeight = imageWidth / targetRatio;
    }

    const sourceX = (imageWidth - cropWidth) / 2;
    const sourceY = (imageHeight - cropHeight) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(cropWidth));
    canvas.height = Math.max(1, Math.round(cropHeight));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create an image crop canvas.');
    context.drawImage(image, sourceX, sourceY, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('The browser could not save the cropped image.'));
      }, 'image/png');
    });
    const baseName = file.name.replace(/\.[^/.]+$/, '') || 'image';
    const croppedFile = new File([blob], `${baseName}.png`, {
      type: 'image/png',
      lastModified: Date.now()
    });
    const url = URL.createObjectURL(croppedFile);
    return { file: croppedFile, url, width: canvas.width, height: canvas.height };
  } finally {
    if (bitmap) bitmap.close();
    URL.revokeObjectURL(sourceUrl);
  }
}

function isImageFile(file) {
  const mimeType = (file.type || '').toLowerCase().split(';')[0].trim();
  return IMAGE_MIME_TYPES.has(mimeType) || IMAGE_FILE_EXTENSIONS.test(file.name || '');
}

function imageFormatHelp(failedFiles) {
  const failedNames = failedFiles.slice(0, 4).map((file) => file.name || 'unnamed file');
  const moreFiles = failedFiles.length > failedNames.length ? ` and ${failedFiles.length - failedNames.length} more` : '';
  const failedNote = failedNames.length > 0 ? ` Could not open: ${failedNames.join(', ')}${moreFiles}.` : '';
  return `${failedNote} Supported formats: ${SUPPORTED_IMAGE_FORMATS}. HEIC/HEIF is converted in-browser; AVIF and TIFF decoding depends on your browser. Convert files it cannot open to JPEG, PNG, or WebP.`;
}

function enqueueFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;
  queuedFiles = queuedFiles.then(() => addFiles(files)).catch((error) => {
    setFeedback(error instanceof Error ? error.message : 'Could not add these image files.');
  });
}

async function addFiles(files) {
  const failedFiles = files.filter((file) => !isImageFile(file));
  const supported = files.filter(isImageFile);
  const loaded = [];
  const ratio = previewStage.dataset.aspectRatio;

  if (supported.some(isHeifFile)) setFeedback('Converting HEIC/HEIF image(s)…');

  for (const file of supported) {
    try {
      const cropped = await cropFileToRatio(file, ratio);
      loaded.push({
        id: makeId(),
        file: cropped.file,
        url: cropped.url,
        name: file.name || `Image ${images.length + loaded.length + 1}`,
        width: cropped.width,
        height: cropped.height
      });
    } catch {
      failedFiles.push(file);
    }
  }

  if (loaded.length > 0) {
    const wasEmpty = images.length === 0;
    if (isPlaying || activeAnimations.length > 0) clearScheduledWork();
    images.push(...loaded);
    if (wasEmpty) currentIndex = 0;
    renderAll();
  }

  if (loaded.length === 0 && files.length > 0) {
    setFeedback(`No images were added.${imageFormatHelp(failedFiles)}`);
  } else if (failedFiles.length > 0) {
    const skipped = `${failedFiles.length} file${failedFiles.length === 1 ? ' was' : 's were'} skipped.`;
    setFeedback(`${loaded.length} added. ${skipped}${imageFormatHelp(failedFiles)}`);
  } else if (loaded.length > 0) {
    setFeedback(`${loaded.length} image${loaded.length === 1 ? '' : 's'} added and cropped to ${ratio}.`);
  }
}

function setSelectedRatio(ratio) {
  previewStage.dataset.aspectRatio = ratio;
  ratioButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.selectRatio === ratio));
  });
}

async function cropSequenceToRatio(ratio) {
  const currentId = preserveCurrentImageId();
  const replacements = [];
  setFeedback(images.length > 0 ? `Cropping images to ${ratio}…` : `Setting aspect ratio to ${ratio}…`);

  try {
    for (const image of images) {
      const cropped = await cropFileToRatio(image.file, ratio);
      replacements.push({ image, cropped });
    }

    replacements.forEach(({ image, cropped }) => {
      const previousUrl = image.url;
      image.file = cropped.file;
      image.url = cropped.url;
      image.width = cropped.width;
      image.height = cropped.height;
      URL.revokeObjectURL(previousUrl);
    });

    setSelectedRatio(ratio);
    restoreCurrentImage(currentId);
    renderAll();
    setFeedback(images.length > 0
      ? `Images permanently cropped to ${ratio}. Pixels outside the new frame have been discarded.`
      : `Aspect ratio set to ${ratio}. New images will be cropped to this frame.`);
  } catch (error) {
    replacements.forEach(({ cropped }) => URL.revokeObjectURL(cropped.url));
    renderAll();
    const detail = error instanceof Error ? error.message : 'The browser could not crop the images.';
    setFeedback(`${detail} Existing images and the selected ratio were kept.`);
  }
}

function enqueueRatioChange(ratio) {
  if (!ratioDimensions[ratio] || ratio === previewStage.dataset.aspectRatio || isCropping) return;

  isCropping = true;
  clearScheduledWork();
  loopStarted = false;
  renderAll();
  setFeedback(images.length > 0
    ? `Preparing to crop images to ${ratio}. This permanently discards pixels outside the new frame.`
    : `Setting aspect ratio to ${ratio}…`);

  queuedFiles = queuedFiles.then(() => cropSequenceToRatio(ratio)).catch((error) => {
    renderAll();
    const detail = error instanceof Error ? error.message : 'The browser could not crop the images.';
    setFeedback(`${detail} Existing images and the selected ratio were kept.`);
  }).finally(() => {
    isCropping = false;
    updateButtons();
  });
}

function openFilePicker() {
  if (isCropping) return;
  fileInput.click();
}

function hasFiles(event) {
  return Array.from(event.dataTransfer?.types || []).includes('Files');
}

function setupFileDrop(target) {
  let dragDepth = 0;

  target.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    target.classList.add('is-file-hover');
  });

  target.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });

  target.addEventListener('dragleave', (event) => {
    if (!hasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) target.classList.remove('is-file-hover');
  });

  target.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    target.classList.remove('is-file-hover');
    enqueueFiles(event.dataTransfer.files);
  });
}

function supportedMp4Types() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return [];
  return ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4']
    .filter((type) => {
      try {
        return MediaRecorder.isTypeSupported(type);
      } catch {
        return false;
      }
    });
}

function toByteArray(value) {
  if (!value) return null;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

function supportsWebCodecsEncoding() {
  return typeof window.VideoEncoder === 'function'
    && typeof window.VideoFrame === 'function'
    && Boolean(window.ZoomLoopMp4 && typeof window.ZoomLoopMp4.muxMp4 === 'function');
}

const EXPORT_CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42002a', 'avc1.42001f'];

async function selectVideoEncoderConfig(width, height, frameRate) {
  const bitrate = Math.max(4000000, Math.round(width * height * frameRate * 0.15));

  for (const codec of EXPORT_CODECS) {
    const config = {
      codec,
      width,
      height,
      framerate: frameRate,
      bitrate,
      latencyMode: 'quality',
      avc: { format: 'avc' }
    };
    try {
      const support = await window.VideoEncoder.isConfigSupported(config);
      if (support && support.supported) return config;
    } catch {
      // Try the next H.264 profile this browser might accept.
    }
  }

  return null;
}

/**
 * Renders every frame of the timeline in order and encodes it, then muxes the
 * result into an MP4. Unlike real-time recording nothing depends on the clock
 * or on the tab staying visible, so no part of the video can stall.
 */
async function encodeCanvasToMp4({ canvas, frameRate, durationMs, renderFrame, onProgress }) {
  const width = canvas.width;
  const height = canvas.height;
  const config = await selectVideoEncoderConfig(width, height, frameRate);
  if (!config) throw new Error('This browser cannot encode H.264 video.');

  const totalFrames = Math.max(1, Math.round((durationMs / 1000) * frameRate));
  const keyFrameInterval = Math.max(1, Math.round(frameRate * 2));
  const samples = [];
  let decoderConfig = null;
  let encoderError = null;

  const encoder = new window.VideoEncoder({
    output: (chunk, metadata) => {
      if (!decoderConfig && metadata && metadata.decoderConfig) {
        decoderConfig = toByteArray(metadata.decoderConfig.description);
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === 'key', timestamp: chunk.timestamp });
    },
    error: (error) => {
      encoderError = error instanceof Error ? error : new Error(String(error));
    }
  });

  try {
    encoder.configure(config);

    for (let frame = 0; frame < totalFrames; frame += 1) {
      if (encoderError) throw encoderError;
      renderFrame(Math.min(durationMs, (frame * 1000) / frameRate));

      const videoFrame = new window.VideoFrame(canvas, {
        timestamp: Math.round((frame * 1000000) / frameRate),
        duration: Math.round(1000000 / frameRate)
      });
      try {
        encoder.encode(videoFrame, { keyFrame: frame % keyFrameInterval === 0 });
      } finally {
        videoFrame.close();
      }

      if (typeof onProgress === 'function') onProgress((frame + 1) / totalFrames);

      while (encoder.encodeQueueSize > 8 && !encoderError) {
        await new Promise((resolve) => {
          window.setTimeout(resolve, 4);
        });
      }
      if (frame % 6 === 5) {
        await new Promise((resolve) => {
          window.setTimeout(resolve, 0);
        });
      }
    }

    await encoder.flush();
    if (encoderError) throw encoderError;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }

  if (!decoderConfig) throw new Error('The video encoder did not provide an H.264 configuration.');
  const bytes = window.ZoomLoopMp4.muxMp4({
    width,
    height,
    frameRate,
    samples,
    decoderConfig
  });
  return new Blob([bytes], { type: 'video/mp4' });
}

function randomExportOrigin(previousOrigin) {
  const margin = 0.16;
  let origin = {
    x: margin + Math.random() * (1 - margin * 2),
    y: margin + Math.random() * (1 - margin * 2)
  };

  for (let attempt = 0; attempt < 6 && previousOrigin; attempt += 1) {
    if (Math.hypot(origin.x - previousOrigin.x, origin.y - previousOrigin.y) >= 0.2) break;
    origin = {
      x: margin + Math.random() * (1 - margin * 2),
      y: margin + Math.random() * (1 - margin * 2)
    };
  }

  return origin;
}

function loadExportImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not prepare ${source.name} for export.`));
    image.src = source.url;
    if (image.complete && image.naturalWidth > 0) resolve(image);
  });
}

function buildExportTimeline(imageCount, holdMs, transitionMs) {
  const segments = [];
  const transitions = [];
  let currentIndex = 0;
  let previousOrigin = null;
  let durationMs = 0;

  for (let index = 0; index < imageCount; index += 1) {
    segments.push({
      type: 'hold',
      imageIndex: currentIndex,
      durationMs: holdMs
    });
    durationMs += holdMs;

    const origin = randomExportOrigin(previousOrigin);
    previousOrigin = origin;
    const transition = {
      type: 'transition',
      fromIndex: currentIndex,
      incomingIndex: (currentIndex + 1) % imageCount,
      origin,
      durationMs: transitionMs
    };
    transitions.push(transition);
    segments.push(transition);
    durationMs += transitionMs;
    currentIndex = transition.incomingIndex;
  }

  return { segments, transitions, durationMs };
}

function drawCoverImage(context, image, width, height) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  context.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

function createExportCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create an image composition canvas.');
  return { canvas, context };
}

const WATERMARK_SRC = './assets/watermark.jpg';
const WATERMARK_CORE_ALPHA = 0.55;

/**
 * Turns the watermark artwork into white line art on transparency: anything
 * brighter than the floor threshold becomes solid white, everything darker
 * stays clear, and the ramp between the two keeps the soft edges of the line
 * work. The empty border around the drawing is trimmed so the mark fills the
 * box it is drawn into.
 */
function buildWatermarkMask(image) {
  const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
  if (!longestSide) return null;
  const scale = Math.min(1, 900 / longestSide);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const { canvas, context } = createExportCanvas(width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);

  let frame;
  try {
    frame = context.getImageData(0, 0, width, height);
  } catch {
    // A cross-origin artwork would taint the canvas; skip it rather than
    // stamping its black backing over the video.
    return null;
  }

  const pixels = frame.data;
  const floor = 0.22;
  const ceiling = 0.62;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const luminance = (0.2126 * pixels[offset] + 0.7152 * pixels[offset + 1] + 0.0722 * pixels[offset + 2]) / 255;
      const alpha = Math.max(0, Math.min(1, (luminance - floor) / (ceiling - floor)));
      pixels[offset] = 255;
      pixels[offset + 1] = 255;
      pixels[offset + 2] = 255;
      pixels[offset + 3] = Math.round(alpha * 255);

      if (alpha > 0.04) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }

  if (right < left || bottom < top) return null;
  context.putImageData(frame, 0, 0);

  const trimmedWidth = right - left + 1;
  const trimmedHeight = bottom - top + 1;
  const trimmed = createExportCanvas(trimmedWidth, trimmedHeight);
  trimmed.context.drawImage(canvas, left, top, trimmedWidth, trimmedHeight, 0, 0, trimmedWidth, trimmedHeight);
  return trimmed.canvas;
}

function tintWatermarkLayer(mask, color) {
  const { canvas, context } = createExportCanvas(mask.width, mask.height);
  context.drawImage(mask, 0, 0);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Builds the two layers the export stamps over every frame, aligned to the same
 * box:
 *
 * - `invert` is the sharp white line art, drawn with the difference blend so it
 *   flips whatever is behind it: black on a light frame, white on a dark one.
 * - `relief` is a bevel-and-emboss copy — a dark rim pushed down-right, a light
 *   rim pushed up-left, and a semi-transparent core lifted over the inversion.
 *   Those rims and the lifted core keep the mark readable on a mid-grey frame,
 *   where an inversion alone would cancel itself out.
 */
function buildWatermarkLayers(mask) {
  const relief = Math.max(2, Math.round(Math.max(mask.width, mask.height) * 0.016));
  const blur = Math.max(1, relief * 0.9);
  const pad = Math.ceil(relief * 3 + blur * 2) + 2;
  const width = mask.width + pad * 2;
  const height = mask.height + pad * 2;

  const invertLayer = createExportCanvas(width, height);
  invertLayer.context.drawImage(mask, pad, pad);

  const shadow = tintWatermarkLayer(mask, 'rgba(0, 0, 0, 0.85)');
  const highlight = tintWatermarkLayer(mask, 'rgba(255, 255, 255, 0.96)');
  const reliefLayer = createExportCanvas(width, height);
  const reliefContext = reliefLayer.context;
  const supportsBlur = 'filter' in reliefContext;

  reliefContext.save();
  reliefContext.globalAlpha = 0.9;
  if (supportsBlur) reliefContext.filter = `blur(${blur}px)`;
  reliefContext.drawImage(shadow, pad + relief * 0.4, pad + relief * 0.6);
  reliefContext.restore();

  reliefContext.save();
  if (supportsBlur) reliefContext.filter = `blur(${blur * 0.6}px)`;
  reliefContext.drawImage(highlight, pad - relief * 0.4, pad - relief * 0.6);
  reliefContext.restore();

  reliefContext.save();
  reliefContext.globalAlpha = WATERMARK_CORE_ALPHA;
  reliefContext.drawImage(mask, pad, pad);
  reliefContext.restore();

  return { invert: invertLayer.canvas, relief: reliefLayer.canvas, width, height };
}

async function prepareWatermark() {
  return null;
}

function drawWatermark(context, width, height) {
  const label = 'by anay';
  const fontSize = Math.max(12, Math.round(height * 0.018));
  const horizontalScale = 0.82;
  const margin = Math.round(Math.min(width, height) * 0.025);

  context.save();
  context.font = `400 ${fontSize}px "Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif`;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  const labelWidth = context.measureText(label).width * horizontalScale;
  const x = width - labelWidth - margin;
  const y = height - margin;
  context.translate(x, y);
  context.scale(horizontalScale, 1);
  context.lineJoin = 'round';
  context.lineWidth = Math.max(1.25, fontSize * 0.12);
  context.shadowColor = 'rgba(0, 0, 0, 0.75)';
  context.shadowBlur = Math.max(2, fontSize * 0.12);
  context.shadowOffsetY = 1;
  context.strokeStyle = 'rgba(0, 0, 0, 0.82)';
  context.strokeText(label, 0, 0);
  context.globalCompositeOperation = 'difference';
  context.fillStyle = '#fff';
  context.fillText(label, 0, 0);
  context.restore();
}

function drawZoomedCanvas(context, canvas, width, height, scale, origin) {
  context.save();
  context.translate(origin.x * width, origin.y * height);
  context.scale(scale, scale);
  context.translate(-origin.x * width, -origin.y * height);
  context.drawImage(canvas, 0, 0, width, height);
  context.restore();
}

function composeExportBase(image, previousComposition, width, height) {
  const { canvas, context } = createExportCanvas(width, height);
  drawCoverImage(context, image, width, height);
  if (previousComposition) context.drawImage(previousComposition, 0, 0, width, height);
  return canvas;
}

function composeExportStack(baseCanvas, transition, zoomScale, width, height) {
  const { canvas, context } = createExportCanvas(width, height);
  drawZoomedCanvas(context, baseCanvas, width, height, zoomScale, transition.origin);
  return canvas;
}

function ensureExportComposition(renderState, sourceIndex, exportImages, timeline, zoomScale, width, height) {
  while (renderState.sourceIndex < sourceIndex) {
    if (renderState.sourceIndex >= 0) {
      const completedTransition = timeline.transitions[renderState.sourceIndex];
      renderState.previousComposition = composeExportStack(
        renderState.baseCanvas,
        completedTransition,
        zoomScale,
        width,
        height
      );
    }

    renderState.sourceIndex += 1;
    renderState.baseCanvas = composeExportBase(
      exportImages[renderState.sourceIndex],
      renderState.previousComposition,
      width,
      height
    );
  }
}

function drawZoomedExportImage(context, image, width, height, scale, origin) {
  context.save();
  context.translate(origin.x * width, origin.y * height);
  context.scale(scale, scale);
  context.translate(-origin.x * width, -origin.y * height);
  drawCoverImage(context, image, width, height);
  context.restore();
}

function drawExportFrame(context, exportImages, timeline, renderState, elapsedMs, zoomScale, curve, width, height, watermark) {
  const elapsed = Math.max(0, Math.min(elapsedMs, timeline.durationMs));
  let segment = timeline.segments[timeline.segments.length - 1];
  let segmentStart = timeline.durationMs - segment.durationMs;
  let passedMs = 0;

  for (const candidate of timeline.segments) {
    if (elapsed < passedMs + candidate.durationMs) {
      segment = candidate;
      segmentStart = passedMs;
      break;
    }
    passedMs += candidate.durationMs;
  }

  const sourceIndex = segment.type === 'hold' ? segment.imageIndex : segment.fromIndex;
  ensureExportComposition(renderState, sourceIndex, exportImages, timeline, zoomScale, width, height);

  const segmentProgress = Math.min(1, Math.max(0, (elapsed - segmentStart) / segment.durationMs));
  context.fillStyle = '#e9edef';
  context.fillRect(0, 0, width, height);

  if (segment.type === 'hold') {
    context.drawImage(renderState.baseCanvas, 0, 0, width, height);
    drawWatermark(context, width, height, watermark);
    return;
  }

  const progress = speedProgressAt(segmentProgress, curve);
  const incomingScale = (1 / zoomScale) + (1 - (1 / zoomScale)) * progress;
  const outgoingScale = 1 + (zoomScale - 1) * progress;
  drawZoomedExportImage(context, exportImages[segment.incomingIndex], width, height, incomingScale, segment.origin);
  drawZoomedCanvas(context, renderState.baseCanvas, width, height, outgoingScale, segment.origin);
  drawWatermark(context, width, height, watermark);
}

function recordCanvasAsMp4(canvas, frameRate, mimeTypes, durationMs, renderFrame, onProgress) {
  return new Promise((resolve, reject) => {
    let stream;
    let recorder;
    let captureTrack = null;
    let useManualCapture = false;
    let frameRequest = null;
    let stopTimer = null;
    let settled = false;
    const chunks = [];
    const frameInterval = 1000 / frameRate;

    const stopTracks = () => {
      stream?.getTracks().forEach((track) => track.stop());
    };
    const cleanup = () => {
      if (frameRequest !== null) window.cancelAnimationFrame(frameRequest);
      if (stopTimer !== null) window.clearTimeout(stopTimer);
      stopTracks();
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    try {
      try {
        stream = canvas.captureStream(0);
        captureTrack = stream.getVideoTracks()[0] || null;
        useManualCapture = typeof captureTrack?.requestFrame === 'function';
      } catch {
        stream = null;
      }
      if (!useManualCapture) {
        stopTracks();
        stream = canvas.captureStream(frameRate);
        captureTrack = null;
      }

      for (const mimeType of mimeTypes) {
        try {
          recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8000000 });
          break;
        } catch {
          // Try the next MP4 codec string supported by this browser.
        }
      }
      if (!recorder) throw new Error('This browser could not start an MP4 video recorder.');
    } catch (error) {
      stopTracks();
      reject(error);
      return;
    }

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = (event) => {
      fail(event.error || new Error('The browser could not finish recording the MP4.'));
    };
    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const blob = new Blob(chunks, { type: 'video/mp4' });
      if (blob.size === 0) reject(new Error('The MP4 export was empty. Try a different browser.'));
      else resolve(blob);
    };

    try {
      renderFrame(0);
      recorder.start(500);
      if (useManualCapture) captureTrack.requestFrame();
      onProgress(0);

      // Draw continuously and take the frame time from the wall clock, so a
      // slow frame can never leave the timeline stuck behind real time.
      const startedAt = performance.now();
      const stopDelay = Math.max(80, Math.ceil(frameInterval) * 3);

      const renderNextFrame = () => {
        if (settled) return;

        try {
          const elapsed = Math.min(durationMs, performance.now() - startedAt);
          renderFrame(elapsed);
          if (useManualCapture) captureTrack.requestFrame();
          onProgress(elapsed / durationMs);

          if (elapsed >= durationMs) {
            stopTimer = window.setTimeout(() => {
              if (recorder.state !== 'inactive') recorder.stop();
            }, stopDelay);
          } else {
            frameRequest = window.requestAnimationFrame(renderNextFrame);
          }
        } catch (error) {
          if (recorder.state !== 'inactive') recorder.stop();
          fail(error);
        }
      };

      frameRequest = window.requestAnimationFrame(renderNextFrame);
    } catch (error) {
      if (recorder.state !== 'inactive') recorder.stop();
      fail(error);
    }
  });
}

async function exportSequenceAsMp4() {
  if (images.length < 2 || isExporting) return;

  const mimeTypes = supportedMp4Types();
  const canEncode = supportsWebCodecsEncoding();
  const canRecord = mimeTypes.length > 0 && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  if (!canEncode && !canRecord) {
    setFeedback('MP4 export needs a browser with video encoding support, such as a recent Chrome or Safari.');
    return;
  }

  isExporting = true;
  updateButtons();
  feedback.textContent = 'Preparing MP4 export…';

  let exportCanvas = null;

  try {
    const sources = images.slice();
    const exportImages = await Promise.all(sources.map(loadExportImage));
    const watermark = await prepareWatermark();
    const ratio = previewStage.dataset.aspectRatio;
    const dimensionsByRatio = {
      '16:9': [1440, 810],
      '4:3': [1080, 810],
      '1:1': [810, 810],
      '4:5': [648, 810],
      '9:16': [810, 1440]
    };
    const [width, height] = dimensionsByRatio[ratio] || dimensionsByRatio['16:9'];
    const frameRate = Math.max(1, Math.round(Number(frameRateRange.value) || 24));
    const zoomScale = Number(zoomSizeRange.value) / 100;
    const curve = { ...speedCurve };
    const timeline = buildExportTimeline(
      exportImages.length,
      Number(holdRange.value) * 1000,
      Number(zoomRange.value) * 1000
    );
    const canvas = document.createElement('canvas');
    canvas.className = 'export-canvas';
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Could not create the video frame canvas.');
    document.body.append(canvas);
    exportCanvas = canvas;

    // Every attempt gets a fresh render state: the nested compositions are
    // cached while moving forward only, so they cannot be rewound for a retry.
    const createRenderFrame = () => {
      const state = { sourceIndex: -1, previousComposition: null, baseCanvas: null };
      return (elapsedMs) => drawExportFrame(
        context,
        exportImages,
        timeline,
        state,
        elapsedMs,
        zoomScale,
        curve,
        width,
        height,
        watermark
      );
    };

    let lastReportedProgress = -1;
    const reportProgress = (progress) => {
      const percent = Math.floor(Math.min(1, Math.max(0, progress)) * 100);
      if (percent !== lastReportedProgress) {
        lastReportedProgress = percent;
        feedback.textContent = `Exporting MP4… ${percent}%`;
      }
    };

    let video = null;
    let encodeError = null;

    if (canEncode) {
      try {
        video = await encodeCanvasToMp4({
          canvas,
          frameRate,
          durationMs: timeline.durationMs,
          renderFrame: createRenderFrame(),
          onProgress: reportProgress
        });
      } catch (error) {
        encodeError = error;
        video = null;
      }
    }

    if (!video) {
      if (!canRecord) throw encodeError || new Error('This browser could not encode an MP4.');
      feedback.textContent = 'Recording frames in real time — keep this tab visible until it finishes…';
      video = await recordCanvasAsMp4(
        canvas,
        frameRate,
        mimeTypes,
        timeline.durationMs,
        createRenderFrame(),
        reportProgress
      );
    }

    const downloadUrl = URL.createObjectURL(video);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `in-out-${new Date().toISOString().replace(/[:.]/g, '-')}.mp4`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 60000);
    feedback.textContent = 'MP4 exported and downloaded.';
  } catch (error) {
    feedback.textContent = error instanceof Error ? error.message : 'MP4 export failed. Please try again.';
  } finally {
    if (exportCanvas) exportCanvas.remove();
    isExporting = false;
    updateButtons();
  }
}

for (const button of document.querySelectorAll('[data-open-picker]')) {
  button.addEventListener('click', openFilePicker);
}

fileInput.addEventListener('change', () => {
  enqueueFiles(fileInput.files);
  fileInput.value = '';
});

themeToggle.addEventListener('click', () => {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
});
playButton.addEventListener('click', playLoop);
pauseButton.addEventListener('click', pausePlayback);
restartButton.addEventListener('click', restartLoop);
exportButton.addEventListener('click', exportSequenceAsMp4);

holdRange.addEventListener('input', () => {
  holdOutput.textContent = secondsLabel(holdRange.value);
  if (isPlaying && holdTimer !== null) scheduleHold(Number(holdRange.value) * 1000);
});

zoomRange.addEventListener('input', () => {
  zoomOutput.textContent = secondsLabel(zoomRange.value);
});

frameRateRange.addEventListener('input', () => {
  frameRateOutput.textContent = `${frameRateRange.value} fps`;
});

zoomSizeRange.addEventListener('input', () => {
  zoomSizeOutput.textContent = `${zoomSizeRange.value}%`;
});

ratioButtons.forEach((button) => {
  button.addEventListener('click', () => enqueueRatioChange(button.dataset.selectRatio));
});

speedCurveHandles.forEach((handle, index) => {
  handle.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    activeSpeedCurvePoint = index;
    speedCurveSvg.setPointerCapture(event.pointerId);
    moveSpeedCurvePointFromPointer(index, event);
  });

  handle.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const point = index === 0
      ? { x: speedCurve.x1, y: speedCurve.y1 }
      : { x: speedCurve.x2, y: speedCurve.y2 };

    if (event.key === 'ArrowLeft') point.x -= step;
    else if (event.key === 'ArrowRight') point.x += step;
    else if (event.key === 'ArrowDown') point.y -= step;
    else if (event.key === 'ArrowUp') point.y += step;
    else return;

    event.preventDefault();
    setSpeedCurvePoint(index, point.x, point.y);
  });
});

speedCurveSvg.addEventListener('pointermove', (event) => {
  if (activeSpeedCurvePoint !== null) {
    moveSpeedCurvePointFromPointer(activeSpeedCurvePoint, event);
  }
});
speedCurveSvg.addEventListener('pointerup', () => {
  activeSpeedCurvePoint = null;
});
speedCurveSvg.addEventListener('pointercancel', () => {
  activeSpeedCurvePoint = null;
});
resetSpeedCurveButton.addEventListener('click', () => {
  speedCurve = { x1: 0.42, y1: 0.03, x2: 0.58, y2: 0.97 };
  drawSpeedCurve();
});

setupFileDrop(previewStage);
setupFileDrop(document.querySelector('.sequence-panel'));

function updateReducedMotion() {
  motionNote.hidden = !reducedMotion.matches;
}

if (typeof reducedMotion.addEventListener === 'function') {
  reducedMotion.addEventListener('change', updateReducedMotion);
} else if (typeof reducedMotion.addListener === 'function') {
  reducedMotion.addListener(updateReducedMotion);
}

window.addEventListener('beforeunload', () => {
  clearScheduledWork();
  images.forEach((image) => URL.revokeObjectURL(image.url));
});

setTheme(document.documentElement.dataset.theme || 'light');
holdOutput.textContent = secondsLabel(holdRange.value);
zoomOutput.textContent = secondsLabel(zoomRange.value);
frameRateOutput.textContent = `${frameRateRange.value} fps`;
zoomSizeOutput.textContent = `${zoomSizeRange.value}%`;
drawSpeedCurve();
updateReducedMotion();
renderAll();
