// Annotation drawing, shared by the preview page and the offscreen renderer.
// Annotations are stored in CSS pixels of the captured image. Every one may carry
// { color, size } (size is a multiplier: 0.6 small, 1 medium, 1.6 large).
//   { type: 'rect' | 'ellipse' | 'blur' | 'spot', x, y, w, h }
//   { type: 'arrow', x1, y1, x2, y2 }
//   { type: 'pen' | 'hl', points: [[x, y], ...] }
//   { type: 'text', x, y, text }          (x, y = top-left of the first line)
//   { type: 'step', x, y, n }             (x, y = centre of the numbered badge)

const ANNOTATION_COLOR = '#ff2d55';
const HIGHLIGHT_COLOR = '#ffe14d';

const annSize = a => a.size || 1;
const textSize = a => 20 * annSize(a);       // CSS px
const textLineHeight = a => textSize(a) * 1.25;
const stepRadius = a => 14 * annSize(a);

// Moves/scales an annotation. f(x, y) -> [x, y] maps points, s scales sizes.
function mapShape(a, f, s) {
  const o = { ...a };
  if (a.type === 'arrow') {
    [o.x1, o.y1] = f(a.x1, a.y1);
    [o.x2, o.y2] = f(a.x2, a.y2);
  } else if (a.points) {
    o.points = a.points.map(p => f(p[0], p[1]));
  } else {
    [o.x, o.y] = f(a.x, a.y);
    if (a.w != null) { o.w = a.w * s; o.h = a.h * s; }
  }
  return o;
}

// Vertical extent (CSS px) that drawing the annotation can touch.
function shapeBounds(a) {
  const pad = 30 * annSize(a);
  switch (a.type) {
    case 'arrow': return { top: Math.min(a.y1, a.y2) - pad, bottom: Math.max(a.y1, a.y2) + pad };
    case 'pen': case 'hl': {
      let top = Infinity, bottom = -Infinity;
      for (const p of a.points) { top = Math.min(top, p[1]); bottom = Math.max(bottom, p[1]); }
      return { top: top - pad, bottom: bottom + pad };
    }
    case 'text': {
      const lines = String(a.text).split('\n').length;
      return { top: a.y - pad, bottom: a.y + lines * textLineHeight(a) + pad };
    }
    case 'step': return { top: a.y - stepRadius(a) - 6, bottom: a.y + stepRadius(a) + 6 };
    case 'spot': return { top: -Infinity, bottom: Infinity }; // dims the whole image
    default: return { top: a.y - pad, bottom: a.y + a.h + pad };
  }
}

// Dark text on light colours (yellow, white), white text on everything else.
function contrastColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#fff';
  const n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? '#111' : '#fff';
}

function strokePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.01, pts[0][1]); // a dot
  // Smooth the stroke by curving through the midpoints between samples.
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  if (pts.length > 1) ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  ctx.stroke();
}

// Draws an annotation already mapped to canvas pixels; s = canvas px per CSS px.
// (Blur and spotlight are drawn by the caller / drawSpotlights.)
function drawShape(ctx, a, s) {
  const color = a.color || (a.type === 'hl' ? HIGHLIGHT_COLOR : ANNOTATION_COLOR);
  const z = annSize(a);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (a.type) {
    case 'rect':
      ctx.lineWidth = 4 * z * s;
      ctx.strokeRect(a.x, a.y, a.w, a.h);
      break;
    case 'ellipse':
      ctx.lineWidth = 4 * z * s;
      ctx.beginPath();
      ctx.ellipse(a.x + a.w / 2, a.y + a.h / 2, Math.max(0.5, a.w / 2), Math.max(0.5, a.h / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'arrow': {
      const lw = 5 * z * s, head = (12 + 10 * z) * s;
      const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(a.x1, a.y1);
      ctx.lineTo(a.x2 - Math.cos(ang) * head * 0.7, a.y2 - Math.sin(ang) * head * 0.7);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(a.x2, a.y2);
      ctx.lineTo(a.x2 - head * Math.cos(ang - 0.45), a.y2 - head * Math.sin(ang - 0.45));
      ctx.lineTo(a.x2 - head * Math.cos(ang + 0.45), a.y2 - head * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'pen':
      ctx.lineWidth = 4 * z * s;
      strokePath(ctx, a.points);
      break;
    case 'hl':
      // Multiply tints the page like a real marker: text underneath stays dark and readable.
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 20 * z * s;
      ctx.lineCap = 'square';
      strokePath(ctx, a.points);
      break;
    case 'text': {
      const fs = textSize(a) * s, lh = textLineHeight(a) * s;
      ctx.font = `bold ${fs}px system-ui, "Segoe UI", Arial, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(2, fs * 0.22);
      ctx.strokeStyle = contrastColor(color) === '#111' ? 'rgba(0,0,0,0.85)' : '#fff';
      const lead = (lh - fs) / 2; // matches the CSS line-height of the on-screen editor
      String(a.text).split('\n').forEach((line, i) => {
        ctx.strokeText(line, a.x, a.y + lead + i * lh);
        ctx.fillText(line, a.x, a.y + lead + i * lh);
      });
      break;
    }
    case 'step': {
      const r = stepRadius(a) * s;
      ctx.beginPath();
      ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = contrastColor(color);
      ctx.font = `bold ${r * (String(a.n).length > 1 ? 1.05 : 1.3)}px system-ui, "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(a.n), a.x, a.y + r * 0.06);
      break;
    }
  }
  ctx.restore();
}

// Dims everything outside the spotlight areas (already mapped to canvas px). W, H = area to cover.
// Each clip keeps "outside this hole"; stacking them keeps "outside every hole", so overlapping
// spotlights merge instead of re-darkening their overlap.
function drawSpotlights(ctx, spots, W, H, s) {
  if (!spots.length) return;
  ctx.save();
  for (const a of spots) {
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    if (ctx.roundRect) ctx.roundRect(a.x, a.y, a.w, a.h, Math.min(10 * s, a.w / 2, a.h / 2));
    else ctx.rect(a.x, a.y, a.w, a.h);
    ctx.clip('evenodd');
  }
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}
