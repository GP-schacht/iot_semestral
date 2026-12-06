/* ============================================================
   Gráficas de líneas sobre <canvas>, sin dependencias.
   ============================================================ */

const FORMATO_HORA = new Intl.DateTimeFormat('es-PA', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export class LineChart {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{color?:string, decimals?:number, thresholds?:Array<{value:number,color:string}>}} opciones
   */
  constructor(canvas, { color = '#38bdf8', decimals = 1, thresholds = [] } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.color = color;
    this.decimals = decimals;
    this.thresholds = thresholds;
    this.puntos = [];
    this._observador = null;

    if (typeof ResizeObserver !== 'undefined') {
      this._observador = new ResizeObserver(() => this.draw());
      this._observador.observe(canvas);
    } else {
      window.addEventListener('resize', () => this.draw());
    }
  }

  /** @param {Array<{timestamp:number, value:number}>} puntos */
  setData(puntos) {
    this.puntos = (puntos || []).filter((p) => Number.isFinite(p.value));
    this.draw();
  }

  draw() {
    const canvas = this.canvas;
    const rect = canvas.getBoundingClientRect();
    const ancho = Math.round(rect.width);
    const alto = Math.round(rect.height);
    if (ancho < 20 || alto < 20) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(ancho * dpr) || canvas.height !== Math.round(alto * dpr)) {
      canvas.width = Math.round(ancho * dpr);
      canvas.height = Math.round(alto * dpr);
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ancho, alto);

    const pad = { l: 46, r: 14, t: 16, b: 26 };
    const anchoPlot = ancho - pad.l - pad.r;
    const altoPlot = alto - pad.t - pad.b;
    if (anchoPlot <= 0 || altoPlot <= 0) return;

    const puntos = this.puntos;
    if (!puntos.length) {
      ctx.fillStyle = '#8a9bb0';
      ctx.font = '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Sin datos', ancho / 2, alto / 2);
      return;
    }

    let minimo = Math.min(...puntos.map((p) => p.value));
    let maximo = Math.max(...puntos.map((p) => p.value));
    if (minimo === maximo) {
      minimo -= 1;
      maximo += 1;
    }
    const margen = (maximo - minimo) * 0.15 || 1;
    minimo -= margen;
    maximo += margen;

    const t0 = puntos[0].timestamp;
    const t1 = puntos[puntos.length - 1].timestamp;
    const x = (ts) => pad.l + (t1 === t0 ? anchoPlot / 2 : ((ts - t0) / (t1 - t0)) * anchoPlot);
    const y = (valor) => pad.t + (1 - (valor - minimo) / (maximo - minimo)) * altoPlot;

    // Rejilla y etiquetas del eje Y.
    ctx.strokeStyle = 'rgba(138, 155, 176, 0.14)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#8a9bb0';
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const divisiones = 4;
    for (let i = 0; i <= divisiones; i += 1) {
      const valor = minimo + (maximo - minimo) * (i / divisiones);
      const yy = y(valor);
      ctx.beginPath();
      ctx.moveTo(pad.l, yy);
      ctx.lineTo(pad.l + anchoPlot, yy);
      ctx.stroke();
      ctx.fillText(valor.toFixed(this.decimals), pad.l - 8, yy);
    }

    // Etiquetas del eje X (inicio, medio, fin).
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const etiquetas = [
      puntos[0].timestamp,
      puntos[Math.floor((puntos.length - 1) / 2)].timestamp,
      puntos[puntos.length - 1].timestamp,
    ];
    const posiciones = [pad.l, pad.l + anchoPlot / 2, pad.l + anchoPlot];
    etiquetas.forEach((ts, i) => {
      ctx.fillText(FORMATO_HORA.format(new Date(ts)), posiciones[i], pad.t + altoPlot + 7);
    });

    // Líneas de umbral (solo si caen dentro del rango visible).
    (this.thresholds || []).forEach((umbral) => {
      if (!Number.isFinite(umbral.value) || umbral.value < minimo || umbral.value > maximo) return;
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = umbral.color || 'rgba(245, 158, 11, 0.7)';
      ctx.lineWidth = 1;
      const yy = y(umbral.value);
      ctx.beginPath();
      ctx.moveTo(pad.l, yy);
      ctx.lineTo(pad.l + anchoPlot, yy);
      ctx.stroke();
      ctx.restore();
    });

    // Área bajo la curva.
    const gradiente = ctx.createLinearGradient(0, pad.t, 0, pad.t + altoPlot);
    gradiente.addColorStop(0, hexARgba(this.color, 0.28));
    gradiente.addColorStop(1, hexARgba(this.color, 0.02));
    ctx.beginPath();
    puntos.forEach((p, i) => {
      const px = x(p.timestamp);
      const py = y(p.value);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.lineTo(x(t1), pad.t + altoPlot);
    ctx.lineTo(x(t0), pad.t + altoPlot);
    ctx.closePath();
    ctx.fillStyle = gradiente;
    ctx.fill();

    // Línea principal.
    ctx.beginPath();
    puntos.forEach((p, i) => {
      const px = x(p.timestamp);
      const py = y(p.value);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // Punto final resaltado.
    const ultimo = puntos[puntos.length - 1];
    const ux = x(ultimo.timestamp);
    const uy = y(ultimo.value);
    ctx.beginPath();
    ctx.arc(ux, uy, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ux, uy, 6, 0, Math.PI * 2);
    ctx.strokeStyle = hexARgba(this.color, 0.35);
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function hexARgba(hex, alpha) {
  const limpio = String(hex).replace('#', '');
  const completo = limpio.length === 3
    ? limpio.split('').map((c) => c + c).join('')
    : limpio;
  const numero = parseInt(completo, 16);
  const r = (numero >> 16) & 255;
  const g = (numero >> 8) & 255;
  const b = numero & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
