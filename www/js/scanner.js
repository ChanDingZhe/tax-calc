/* ============================================================
 * 离线文件扫描 - 算法升级版（自适应边缘 + 深度去阴影）
 * 依赖：Saf
 * ============================================================ */
const Scanner = (() => {
  let scanInput, cropCanvas, cropCtx, resultCanvas, resultCtx;
  let detectHintEl, saveBtn;
  let rawImg = null, displayScale = 1, corners = [], draggingIdx = -1, warpedRawData = null;
  let isBound = false;

  const STEP_UPLOAD = 'scan-step-upload';
  const STEP_CROP = 'scan-step-crop';
  const STEP_RESULT = 'scan-step-result';

  function showStep(id) {
    [STEP_UPLOAD, STEP_CROP, STEP_RESULT].forEach(s => {
      const el = document.getElementById(s);
      if (el) el.style.display = s === id ? 'block' : 'none';
    });
  }

  async function takePhoto() {
    try {
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Camera) {
        const { Camera } = window.Capacitor.Plugins;
        const photo = await Camera.getPhoto({ quality: 90, allowEditing: false, resultType: 'dataUrl', source: 'CAMERA' });
        loadImage(photo.dataUrl);
      } else {
        scanInput.setAttribute('capture', 'environment');
        scanInput.click();
      }
    } catch (err) {
      if (err.message && !err.message.includes('cancelled')) alert('无法打开相机: ' + err.message);
    }
  }

  function loadImage(dataUrl) {
    const img = new Image();
    img.onload = () => {
      rawImg = img;
      initCropCanvas();
      showStep(STEP_CROP);
    };
    img.src = dataUrl;
  }

  function initCropCanvas() {
    const maxW = Math.min(window.innerWidth - 60, 600);
    displayScale = maxW / rawImg.width;
    cropCanvas.width = rawImg.width * displayScale;
    cropCanvas.height = rawImg.height * displayScale;
    autoDetect(false);
  }

  /* ---------------- 🌟 升级：Otsu 自适应边缘检测 ---------------- */
  function autoDetect(isManualTrigger) {
    const targetW = 300; // 提高采样率，让识别更准
    const scale = targetW / rawImg.width;
    const w = targetW;
    const h = Math.round(rawImg.height * scale);

    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(rawImg, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // 1. 转灰度并计算直方图
    const gray = new Uint8Array(w * h);
    const histogram = new Array(256).fill(0);
    for (let i = 0; i < w * h; i++) {
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      const gVal = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      gray[i] = gVal;
      histogram[gVal]++;
    }

    // 2. Otsu 算法算最佳阈值
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * histogram[i];
    let sumB = 0, wB = 0, wF = 0, maxVar = 0, threshold = 127;
    const total = w * h;
    for (let i = 0; i < 256; i++) {
      wB += histogram[i];
      if (wB === 0) continue;
      wF = total - wB;
      if (wF === 0) break;
      sumB += i * histogram[i];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const betweenVar = wB * wF * (mB - mF) * (mB - mF);
      if (betweenVar > maxVar) { maxVar = betweenVar; threshold = i; }
    }

    // 3. 利用动态阈值寻找边缘点（找背景较暗、纸张较亮的边缘）
    const edgePts = [];
    const pad = Math.round(Math.min(w, h) * 0.05);
    // 这里的边缘寻找逻辑比之前更宽容，结合了局部阈值
    for (let y = pad; y < h - pad; y++) {
      for (let x = pad; x < w - pad; x++) {
        const idx = y * w + x;
        const val = gray[idx];
        // 如果当前点与周围点的差异极大，且差值超过动态阈值范围
        const gx = gray[idx + 1] - gray[idx - 1];
        const gy = gray[idx + w] - gray[idx - w];
        const mag = Math.hypot(gx, gy);
        
        // 动态调整灵敏度
        if (mag > 35 && val > threshold * 0.8) {
          edgePts.push({ x, y });
        }
      }
    }

    let fallback = false;
    if (edgePts.length > 60) {
      let tl = edgePts[0], br = edgePts[0], tr = edgePts[0], bl = edgePts[0];
      let minSum = Infinity, maxSum = -Infinity, maxDiff = -Infinity, minDiff = Infinity;
      for (const p of edgePts) {
        const s = p.x + p.y, d = p.x - p.y;
        if (s < minSum) { minSum = s; tl = p; }
        if (s > maxSum) { maxSum = s; br = p; }
        if (d > maxDiff) { maxDiff = d; tr = p; }
        if (d < minDiff) { minDiff = d; bl = p; }
      }
      
      // 计算面积占整图比例，防止误判
      const area = 0.5 * Math.abs(tl.x*tr.y + tr.x*br.y + br.x*bl.y + bl.x*tl.y - (tr.x*tl.y + br.x*tr.y + bl.x*br.y + tl.x*bl.y));
      if (area / (w * h) > 0.1 && area / (w * h) < 0.98) {
        corners = [
          { x: tl.x / scale, y: tl.y / scale }, { x: tr.x / scale, y: tr.y / scale },
          { x: br.x / scale, y: br.y / scale }, { x: bl.x / scale, y: bl.y / scale }
        ];
        detectHintEl.textContent = '✨ AI 增强识别已就绪（按住绿点微调）';
        fallback = false;
      } else fallback = true;
    } else fallback = true;

    if (fallback) {
      const padX = rawImg.width * 0.1, padY = rawImg.height * 0.1;
      corners = [
        { x: padX, y: padY }, { x: rawImg.width - padX, y: padY },
        { x: rawImg.width - padX, y: rawImg.height - padY }, { x: padX, y: rawImg.height - padY }
      ];
      detectHintEl.textContent = '请拖动 4 个绿点对准纸张四角';
    }
    drawCropUI();
  }

  function selectFullImage() {
    if (!rawImg) return;
    corners = [ { x: 0, y: 0 }, { x: rawImg.width, y: 0 }, { x: rawImg.width, y: rawImg.height }, { x: 0, y: rawImg.height } ];
    drawCropUI();
  }

  function drawCropUI() {
    if (!rawImg) return;
    cropCtx.clearRect(0, 0, cropCanvas.width, cropCanvas.height);
    cropCtx.drawImage(rawImg, 0, 0, cropCanvas.width, cropCanvas.height);
    cropCtx.fillStyle = 'rgba(0,0,0,0.45)';
    cropCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
    cropCtx.save();
    cropCtx.beginPath();
    corners.forEach((p, i) => {
      const sx = p.x * displayScale, sy = p.y * displayScale;
      if (i === 0) cropCtx.moveTo(sx, sy); else cropCtx.lineTo(sx, sy);
    });
    cropCtx.closePath();
    cropCtx.clip();
    cropCtx.drawImage(rawImg, 0, 0, cropCanvas.width, cropCanvas.height);
    cropCtx.restore();

    cropCtx.strokeStyle = '#69f0ae'; cropCtx.lineWidth = 2.5;
    cropCtx.beginPath();
    corners.forEach((p, i) => {
      const sx = p.x * displayScale, sy = p.y * displayScale;
      if (i === 0) cropCtx.moveTo(sx, sy); else cropCtx.lineTo(sx, sy);
    });
    cropCtx.closePath(); cropCtx.stroke();

    corners.forEach((p) => {
      const sx = p.x * displayScale, sy = p.y * displayScale;
      cropCtx.beginPath(); cropCtx.arc(sx, sy, 14, 0, Math.PI * 2);
      cropCtx.fillStyle = 'rgba(105,240,174,0.35)'; cropCtx.fill();
      cropCtx.beginPath(); cropCtx.arc(sx, sy, 7, 0, Math.PI * 2);
      cropCtx.fillStyle = '#69f0ae'; cropCtx.fill();
      cropCtx.strokeStyle = '#000'; cropCtx.lineWidth = 1.5; cropCtx.stroke();
    });

    if (draggingIdx !== -1) {
      const activePt = corners[draggingIdx], magRadius = 46;
      const magX = (activePt.x * displayScale < cropCanvas.width / 2) ? cropCanvas.width - magRadius - 12 : magRadius + 12;
      const magY = magRadius + 12;
      cropCtx.save(); cropCtx.beginPath(); cropCtx.arc(magX, magY, magRadius, 0, Math.PI * 2); cropCtx.clip();
      cropCtx.fillStyle = '#000'; cropCtx.fillRect(magX - magRadius, magY - magRadius, magRadius * 2, magRadius * 2);
      const zoom = 2.2, srcSize = (magRadius * 2) / zoom / displayScale;
      cropCtx.drawImage(rawImg, activePt.x - srcSize/2, activePt.y - srcSize/2, srcSize, srcSize, magX - magRadius, magY - magRadius, magRadius * 2, magRadius * 2);
      cropCtx.strokeStyle = '#69f0ae'; cropCtx.lineWidth = 1.5;
      cropCtx.beginPath(); cropCtx.moveTo(magX - 14, magY); cropCtx.lineTo(magX + 14, magY); cropCtx.moveTo(magX, magY - 14); cropCtx.lineTo(magX, magY + 14); cropCtx.stroke();
      cropCtx.restore();
      cropCtx.beginPath(); cropCtx.arc(magX, magY, magRadius, 0, Math.PI * 2); cropCtx.strokeStyle = '#69f0ae'; cropCtx.lineWidth = 3; cropCtx.stroke();
    }
  }

  function getPointerPos(e) {
    const rect = cropCanvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: (clientX - rect.left) / displayScale, y: (clientY - rect.top) / displayScale };
  }

  function onPointerDown(e) {
    if (!rawImg) return;
    const pos = getPointerPos(e);
    const hitRadius = 42 / displayScale;
    let minDist = hitRadius; draggingIdx = -1;
    corners.forEach((p, idx) => {
      const d = Math.hypot(p.x - pos.x, p.y - pos.y);
      if (d < minDist) { minDist = d; draggingIdx = idx; }
    });
    if (draggingIdx !== -1) drawCropUI();
  }

  function onPointerMove(e) {
    if (draggingIdx === -1 || !rawImg) return;
    e.preventDefault();
    const pos = getPointerPos(e);
    corners[draggingIdx].x = Math.max(0, Math.min(rawImg.width, pos.x));
    corners[draggingIdx].y = Math.max(0, Math.min(rawImg.height, pos.y));
    drawCropUI();
  }

  function onPointerUp() {
    if (draggingIdx !== -1) { draggingIdx = -1; drawCropUI(); }
  }

  function computeHomography(srcPts, dstPts) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const sx = srcPts[i].x, sy = srcPts[i].y, dx = dstPts[i].x, dy = dstPts[i].y;
      A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy, dx]);
      A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy, dy]);
    }
    const n = 8;
    for (let i = 0; i < n; i++) {
      let maxRow = i;
      for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[maxRow][i])) maxRow = k;
      [A[i], A[maxRow]] = [A[maxRow], A[i]];
      for (let k = i + 1; k < n; k++) {
        const factor = A[k][i] / A[i][i];
        for (let j = i; j <= n; j++) A[k][j] -= factor * A[i][j];
      }
    }
    const h = new Array(9); h[8] = 1;
    for (let i = n - 1; i >= 0; i--) {
      let sum = A[i][n];
      for (let j = i + 1; j < n; j++) sum -= A[i][j] * h[j];
      h[i] = sum / A[i][i];
    }
    return h;
  }

  function processPerspective() {
    if (!rawImg) return;
    const topW = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
    const botW = Math.hypot(corners[2].x - corners[3].x, corners[2].y - corners[3].y);
    const leftH = Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y);
    const rightH = Math.hypot(corners[2].x - corners[1].x, corners[2].y - corners[1].y);

    let outW = Math.round(Math.max(topW, botW)), outH = Math.round(Math.max(leftH, rightH));
    const maxDim = 1800;
    if (outW > maxDim || outH > maxDim) {
      const s = maxDim / Math.max(outW, outH);
      outW = Math.round(outW * s); outH = Math.round(outH * s);
    }

    const offCanvas = document.createElement('canvas');
    offCanvas.width = rawImg.width; offCanvas.height = rawImg.height;
    const offCtx = offCanvas.getContext('2d');
    offCtx.drawImage(rawImg, 0, 0);
    const srcData = offCtx.getImageData(0, 0, rawImg.width, rawImg.height).data;
    const srcW = rawImg.width, srcH = rawImg.height;

    const dstRect = [ { x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH } ];
    const H = computeHomography(dstRect, corners);

    resultCanvas.width = outW; resultCanvas.height = outH;
    const outImgData = resultCtx.createImageData(outW, outH);
    const dst = outImgData.data;

    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const w = H[6] * x + H[7] * y + H[8];
        const sx = (H[0] * x + H[1] * y + H[2]) / w;
        const sy = (H[3] * x + H[4] * y + H[5]) / w;
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        const dstIdx = (y * outW + x) * 4;

        if (x0 >= 0 && x0 < srcW - 1 && y0 >= 0 && y0 < srcH - 1) {
          const dx = sx - x0, dy = sy - y0;
          const w00 = (1 - dx) * (1 - dy), w10 = dx * (1 - dy);
          const w01 = (1 - dx) * dy, w11 = dx * dy;
          const i00 = (y0 * srcW + x0) * 4, i10 = i00 + 4;
          const i01 = i00 + srcW * 4, i11 = i01 + 4;

          dst[dstIdx]     = srcData[i00]*w00 + srcData[i10]*w10 + srcData[i01]*w01 + srcData[i11]*w11;
          dst[dstIdx + 1] = srcData[i00+1]*w00 + srcData[i10+1]*w10 + srcData[i01+1]*w01 + srcData[i11+1]*w11;
          dst[dstIdx + 2] = srcData[i00+2]*w00 + srcData[i10+2]*w10 + srcData[i01+2]*w01 + srcData[i11+2]*w11;
          dst[dstIdx + 3] = 255;
        } else {
          dst[dstIdx] = dst[dstIdx+1] = dst[dstIdx+2] = 255; dst[dstIdx + 3] = 255;
        }
      }
    }
    warpedRawData = outImgData;
    applyFilter('enhance');
    showStep(STEP_RESULT);
  }

  /* ---------------- 🌟 升级：强力去阴影滤镜 ---------------- */
  function applyFilter(type) {
    if (!warpedRawData) return;
    document.querySelectorAll('.filter-bar button').forEach(btn => btn.classList.toggle('active', btn.id === 'flt-' + type));

    const w = warpedRawData.width, h = warpedRawData.height;
    const output = resultCtx.createImageData(w, h);
    const src = warpedRawData.data, dst = output.data;

    // 计算全图平均亮度（用于辅助）
    let avg = 0;
    for (let i = 0; i < src.length; i += 4) avg += src[i] * 0.299 + src[i+1] * 0.587 + src[i+2] * 0.114;
    avg /= (src.length / 4);

    // 背景平滑（用于去除阴影）：用大范围模糊获取背景光照图
    let bgBlur = null;
    if (type === 'enhance' || type === 'bw') {
      bgBlur = new Float32Array(w * h);
      const radius = 15; // 模糊半径
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let sum = 0, count = 0;
          for (let dy = -radius; dy <= radius; dy += 5) { // 步长5加速
            for (let dx = -radius; dx <= radius; dx += 5) {
              const nx = x + dx, ny = y + dy;
              if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                const idx = (ny * w + nx) * 4;
                sum += (src[idx] * 0.299 + src[idx+1] * 0.587 + src[idx+2] * 0.114);
                count++;
              }
            }
          }
          bgBlur[y * w + x] = sum / count;
        }
      }
    }

    for (let i = 0; i < src.length; i += 4) {
      let r = src[i], g = src[i+1], b = src[i+2];
      const gray = r * 0.299 + g * 0.587 + b * 0.114;

      if (type === 'orig') {
        dst[i] = r; dst[i+1] = g; dst[i+2] = b; dst[i+3] = 255;
        continue;
      }

      if (type === 'enhance') {
        // 同态滤波：用原灰度值减去背景光照，达到去阴影效果
        const bg = bgBlur[Math.floor(i/4)];
        let v = (gray - bg) * 2.0 + 240; // 增强对比度
        v = Math.max(0, Math.min(255, v));
        dst[i] = dst[i+1] = dst[i+2] = v; dst[i+3] = 255;
      } 
      else if (type === 'hd') {
        // 高清扫描：增加色彩饱和度 + 对比度
        const contrast = 1.6;
        r = ((r - 128) * contrast) + 128 + 15;
        g = ((g - 128) * contrast) + 128 + 15;
        b = ((b - 128) * contrast) + 128 + 15;
        dst[i] = Math.max(0, Math.min(255, r));
        dst[i+1] = Math.max(0, Math.min(255, g));
        dst[i+2] = Math.max(0, Math.min(255, b));
        dst[i+3] = 255;
      } 
      else if (type === 'bw') {
        // 纯黑白：使用去阴影后的灰度做自适应二值化
        const bg = bgBlur[Math.floor(i/4)];
        const normalizedGray = Math.max(0, Math.min(255, (gray - bg) * 2.0 + 200));
        const threshold = avg > 160 ? avg - 10 : avg + 15;
        const v = normalizedGray > threshold ? 255 : 0;
        dst[i] = dst[i+1] = dst[i+2] = v; dst[i+3] = 255;
      }
    }
    resultCtx.putImageData(output, 0, 0);
  }

  function backToCrop() { showStep(STEP_CROP); }
  function resetScan() { rawImg = null; warpedRawData = null; corners = []; showStep(STEP_UPLOAD); }

  async function saveScanFile() {
    if (!warpedRawData) return;
    saveBtn.disabled = true; saveBtn.textContent = '正在保存...';
    try {
      const dataUrl = resultCanvas.toDataURL('image/jpeg', 0.92);
      const now = new Date();
      const fileName = `Scan_${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}${String(now.getSeconds()).padStart(2,'0')}.jpg`;
      const res = await Saf.saveFile(fileName, 'image/jpeg', dataUrl.split(',')[1]);
      if (!res.ok) {
        const a = document.createElement('a'); a.href = dataUrl; a.download = fileName; a.click();
        alert(`✅ 已下载：${fileName}`);
      } else alert(`✅ 已保存至：\n${res.displayPath}`);
    } catch (err) { alert(err.message); } 
    finally { saveBtn.disabled = false; saveBtn.textContent = '存入文件夹'; }
  }

  function getCurrentImageDataUrl() {
    if (!warpedRawData) return null;
    return resultCanvas.toDataURL('image/jpeg', 0.92);
  }

  function init() {
    if (isBound) return; isBound = true;

    scanInput = document.getElementById('scanInput');
    cropCanvas = document.getElementById('cropCanvas');
    resultCanvas = document.getElementById('resultCanvas');
    if (!scanInput || !cropCanvas || !resultCanvas) return;

    cropCtx = cropCanvas.getContext('2d'); resultCtx = resultCanvas.getContext('2d');
    detectHintEl = document.getElementById('detectHint'); saveBtn = document.getElementById('saveScanBtn');

    document.querySelector('[data-action="take-photo"]')?.addEventListener('click', takePhoto);
    document.querySelector('[data-action="pick-album"]')?.addEventListener('click', () => {
      scanInput.removeAttribute('capture'); scanInput.click();
    });
    scanInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => loadImage(ev.target.result);
      reader.readAsDataURL(file); scanInput.value = '';
    });

    document.querySelector('[data-action="reset-scan"]')?.addEventListener('click', resetScan);
    document.querySelector('[data-action="auto-detect"]')?.addEventListener('click', () => autoDetect(true));
    document.querySelector('[data-action="select-full"]')?.addEventListener('click', selectFullImage);
    document.querySelector('[data-action="process-perspective"]')?.addEventListener('click', processPerspective);

    document.querySelectorAll('.filter-bar button').forEach(btn => {
      btn.addEventListener('click', () => applyFilter(btn.dataset.filter));
    });
    document.querySelector('[data-action="back-to-crop"]')?.addEventListener('click', backToCrop);
    saveBtn?.addEventListener('click', saveScanFile);
    
    document.querySelector('[data-action="add-scan-to-pdf"]')?.addEventListener('click', () => {
      const dataUrl = getCurrentImageDataUrl();
      if (!dataUrl) { alert('请先完成扫描并预览结果'); return; }
      const now = new Date();
      const fakeName = `扫描_${now.getHours()}${now.getMinutes()}${now.getSeconds()}.jpg`;
      if (window.PdfModule && window.PdfModule.addImage) {
        window.PdfModule.addImage(dataUrl, fakeName);
        alert('✅ 已加入 PDF 列表，可继续扫描或直接生成 PDF');
      } else alert('PDF 模块未就绪');
    });

    cropCanvas.addEventListener('touchstart', onPointerDown, { passive: false });
    cropCanvas.addEventListener('touchmove', onPointerMove, { passive: false });
    cropCanvas.addEventListener('touchend', onPointerUp);
    cropCanvas.addEventListener('mousedown', onPointerDown);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);
  }

  return { init, getCurrentImageDataUrl };
})();