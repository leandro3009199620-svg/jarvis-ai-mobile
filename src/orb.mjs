export function animate(canvas, readAudio) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const accents = {
    ERROR: '#fa475a60', EXECUTING: '#50efff80', PROCESSING: '#548dff60', CONNECTING: '#548dff48'
  };
  const width = canvas.width;
  const center = width / 2;
  let last = -1000;
  let previousPhase;
  let glow;

  function draw(ms) {
    requestAnimationFrame(draw);
    if (document.hidden || ms - last < (reduced.matches ? 200 : 32)) return;
    last = ms;
    const { phase, level, output } = readAudio();
    const time = reduced.matches ? 0 : ms / 1000;
    const amplitude = phase === 'SPEAKING' ? output : phase === 'LISTENING' ? level : 0;
    if (phase !== previousPhase) {
      previousPhase = phase;
      glow = context.createRadialGradient(center, center, 0, center, center, 300);
      glow.addColorStop(0, accents[phase] ?? '#178fc84a');
      glow.addColorStop(1, '#00102000');
    }
    context.clearRect(0, 0, width, width);
    context.fillStyle = glow;
    context.fillRect(0, 0, width, width);
    context.save();
    context.translate(center, center);
    context.shadowColor = '#3ddcff';
    context.shadowBlur = 12;

    for (let ring = 0; ring < 6; ring++) {
      const segmented = ring % 2;
      const angle = time * (segmented ? -0.16 : 0.12);
      context.beginPath();
      context.strokeStyle = `rgba(65,199,255,${0.2 + ring * 0.08})`;
      context.lineWidth = ring === 3 ? 4 : 1.4;
      context.setLineDash(segmented ? [8, 13] : []);
      context.arc(0, 0, 95 + ring * 34, angle, angle + Math.PI * (segmented ? 1.75 : 2));
      context.stroke();
    }
    context.setLineDash([]);
    for (let wave = 0; wave < 10; wave++) {
      context.beginPath();
      context.strokeStyle = `rgba(79,215,255,${0.12 + wave * 0.04})`;
      context.lineWidth = 1.4;
      for (let i = 0; i <= 144; i++) {
        const angle = i * Math.PI / 72;
        const radius = 180 + (13 + 45 * amplitude) * Math.sin(angle * 5 + time * 1.7 + wave * 0.18) +
          8 * Math.cos(angle * 3 - time + wave * 0.25);
        const x = radius * Math.cos(angle);
        const y = radius * Math.sin(angle);
        if (i) context.lineTo(x, y);
        else context.moveTo(x, y);
      }
      context.stroke();
    }
    context.beginPath();
    for (let i = 0; i < 48; i++) {
      const angle = i * Math.PI / 24 + time * 0.06;
      const radius = i % 4 ? 289 : 300;
      context.moveTo(282 * Math.cos(angle), 282 * Math.sin(angle));
      context.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
    }
    context.strokeStyle = '#319fc68c';
    context.stroke();
    context.beginPath();
    context.arc(0, 0, 24 + 10 * amplitude + 3 * Math.sin(time * 2), 0, Math.PI * 2);
    context.fillStyle = '#bcf6ff';
    context.shadowBlur = 35;
    context.fill();
    context.restore();
  }

  requestAnimationFrame(draw);
}
