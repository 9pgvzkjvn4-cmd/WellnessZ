// Camera scanning with the BarcodeDetector API (Chrome/Edge/Android). Other browsers: manual entry or a USB/Bluetooth
// scanner that types into the code field.
(() => {
  const btn = document.getElementById('scan-start');
  const status = document.getElementById('scan-status');
  const video = document.getElementById('scan-video');
  if (!btn) { return; }
  btn.addEventListener('click', async () => {
    if (!('BarcodeDetector' in window)) { status.textContent = 'Camera scanning is not supported by this browser - type or paste the code instead.'; return; }
    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code', 'data_matrix', 'code_128', 'ean_13'] });
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      video.srcObject = stream; await video.play(); status.textContent = 'Point the camera at the label...';
      const tick = async () => {
        const codes = await detector.detect(video).catch(() => []);
        if (codes.length) {
          stream.getTracks().forEach(t => t.stop());
          document.getElementById('code').value = codes[0].rawValue;
          document.getElementById('scan-form').submit();
          return;
        }
        requestAnimationFrame(tick);
      };
      tick();
    } catch (e) { status.textContent = 'Camera unavailable: ' + e.message; }
  });
})();
