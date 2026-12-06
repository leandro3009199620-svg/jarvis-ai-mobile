import { revealWindow } from './workspace.mjs';

export const cameraTool = Object.freeze({
  id: 'camera_local',
  kind: 'local_camera',
  enabled: true,
  revision: 'camera-v1',
  description: 'Prepare a câmera local do JARVIS para tirar uma foto. Exige toque do usuário. Nenhuma imagem será enviada ao Gemini.'
});

export function cameraAvailable() {
  return Boolean(navigator.mediaDevices?.getUserMedia);
}

export function initCamera(log, onState = () => {}) {
  const get = id => document.getElementById(id);
  const panel = get('camera-panel');
  const video = get('camera-video');
  const photo = get('camera-photo');
  const status = get('camera-status');
  const take = get('camera-capture');
  const save = get('camera-save');
  const flip = get('camera-flip');
  const retry = get('camera-retry');
  const openButton = get('camera-open');
  let run = 0;
  let stream;
  let imageURL;
  let facing = 'environment';

  function stopVideo() {
    run++;
    video.srcObject = null;
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
    take.disabled = true;
    video.hidden = true;
    onState();
  }

  function clearPhoto() {
    if (imageURL) URL.revokeObjectURL(imageURL);
    imageURL = undefined;
    photo.hidden = true;
    photo.removeAttribute('src');
    save.hidden = true;
    save.removeAttribute('href');
  }

  function close() {
    stopVideo();
    clearPhoto();
    panel.hidden = true;
  }

  async function preview() {
    stopVideo();
    clearPhoto();
    retry.hidden = true;
    flip.disabled = true;
    const id = run;
    status.textContent = 'Solicitando acesso à câmera…';
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 1280 } }
      });
      if (id !== run || document.hidden) {
        next.getTracks().forEach(track => track.stop());
        return;
      }
      stream = next;
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (id !== run) return;
      flip.disabled = false;
      take.disabled = false;
      status.textContent = 'Câmera ativa. Toque em Tirar foto.';
      onState();
      log('[CÂMERA] Prévia local iniciada');
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (id !== run) return;
          stopVideo();
          retry.hidden = false;
          status.textContent = 'A câmera foi desconectada.';
        }, { once: true });
      }
    } catch (error) {
      if (id !== run) return;
      stopVideo();
      retry.hidden = false;
      status.textContent = error.name === 'NotAllowedError'
        ? 'Acesso negado. Confira a permissão de câmera para este site no iPhone.'
        : 'A câmera está indisponível. Verifique se outro aplicativo está usando a câmera.';
      log('[CÂMERA] Não foi possível iniciar a prévia');
    }
  }

  function open() {
    if (!cameraAvailable()) return;
    revealWindow('camera-window');
    panel.hidden = false;
    get('camera-close').focus();
    void preview();
  }

  flip.onclick = () => {
    facing = facing === 'environment' ? 'user' : 'environment';
    void preview();
  };
  retry.onclick = () => void preview();
  take.onclick = () => {
    if (!stream || !video.videoWidth || !video.videoHeight) return;
    take.disabled = true;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      take.disabled = false;
      status.textContent = 'Falha ao preparar a foto. Tente novamente.';
      return;
    }
    context.drawImage(video, 0, 0);
    stopVideo();
    flip.disabled = true;
    const id = run;
    status.textContent = 'Preparando foto…';
    canvas.toBlob(blob => {
      if (id !== run) return;
      retry.hidden = false;
      if (!blob) {
        status.textContent = 'Falha ao gerar a foto. Tente novamente.';
        return;
      }
      imageURL = URL.createObjectURL(blob);
      photo.src = imageURL;
      photo.hidden = false;
      save.href = imageURL;
      save.hidden = false;
      status.textContent = 'Foto pronta. Salve o JPEG se quiser mantê-lo.';
      log('[CÂMERA] Foto capturada no aparelho');
    }, 'image/jpeg', 0.9);
  };

  openButton.disabled = !cameraAvailable();
  openButton.onclick = open;
  get('camera-close').onclick = () => {
    close();
    openButton.focus();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !panel.hidden) close();
  });
  window.addEventListener('pagehide', close);
  return open;
}
