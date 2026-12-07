/**
 * 分格描红与前端像素重合度评估模块（纯 JS，跨小程序 / App / H5 共享）
 *
 * 坐标系约定（严格兼容既有伪横屏方向）：
 *   - 画布处于竖屏容器内，用户逆时针横握手机书写；
 *   - 竖屏 +Y（向下）对应横握从左到右（字内 +X）；
 *   - 竖屏 -X（向左）对应横握从上到下（字内 +Y）；
 *   - 引导字在各格子中心顺时针旋转 90° 绘制；
 *   - 评估时把用户落笔坐标逆旋转 90° 映射回 64x64 正立字格，与标准模板掩码比对。
 */

export const SIGNATURE_FONT_FAMILY = 'sans-serif';
export const SIGNATURE_FONT_FALLBACK = 'sans-serif';
export const EVAL_GRID_SIZE = 64;
export const MAX_GRID_CHARS = 3;
export const MAX_SINGLE_CHARS = 20;
export const RELAXED_ATTEMPT_THRESHOLD = 3;
export const MIN_CELL_WRITING_LENGTH = 12;

const DIST_ORTHO = 10;
const DIST_DIAG = 14;
const DIST_INF = 65000;

export function drawSignatureStroke(ctx, stroke, lineWidth) {
	const pts = stroke && stroke.points;
	if (!pts || !pts.length) return;

	if (pts.length === 1) {
		const p = pts[0];
		ctx.beginPath();
		ctx.arc(p.x, p.y, lineWidth / 2, 0, Math.PI * 2);
		ctx.fill();
		return;
	}

	ctx.beginPath();
	ctx.moveTo(pts[0].x, pts[0].y);
	for (let i = 1; i < pts.length; i++) {
		const p0 = pts[i - 1];
		const p1 = pts[i];
		const midX = (p0.x + p1.x) / 2;
		const midY = (p0.y + p1.y) / 2;
		if (i === 1) {
			ctx.lineTo(midX, midY);
		} else {
			ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
		}
	}
	const last = pts[pts.length - 1];
	ctx.lineTo(last.x, last.y);
	ctx.stroke();
}

export const THRESHOLD_PRESETS = {
	// 弱审查默认标准：允许自然手写偏差与轻度位移，仅拦截明显漏笔、乱画、过短、错字或整格涂抹
	weak: {
		coverRadius: 3.8,
		tolRadius: 4.5,
		maxShift: 4,
		minCoverage: 0.48,
		minPrecision: 0.5,
		minQuadCoverage: 0.25,
		minSpanScale: 0.56,
		maxSpanScale: 1.5,
		maxAreaRatio: 3.6,
		maxOutRatio: 0.36,
		minPathRatio: 0.38,
		fallbackMinPathRatio: 0.3,
		fallbackMinSpanRatio: 0.18,
		fallbackMaxFillRatio: 0.62
	},
	strict: {
		coverRadius: 2.5,
		tolRadius: 3.1,
		maxShift: 2,
		minCoverage: 0.68,
		minPrecision: 0.7,
		minQuadCoverage: 0.45,
		minSpanScale: 0.72,
		maxSpanScale: 1.34,
		maxAreaRatio: 2.7,
		maxOutRatio: 0.25,
		minPathRatio: 0.55,
		fallbackMinPathRatio: 0.45,
		fallbackMinSpanRatio: 0.24,
		fallbackMaxFillRatio: 0.52
	},
	relaxed: {
		coverRadius: 3.3,
		tolRadius: 4.0,
		maxShift: 3,
		minCoverage: 0.58,
		minPrecision: 0.6,
		minQuadCoverage: 0.34,
		minSpanScale: 0.64,
		maxSpanScale: 1.42,
		maxAreaRatio: 3.3,
		maxOutRatio: 0.32,
		minPathRatio: 0.45,
		fallbackMinPathRatio: 0.35,
		fallbackMinSpanRatio: 0.2,
		fallbackMaxFillRatio: 0.58
	}
};

function clamp(value, min, max) {
	if (value < min) return min;
	if (value > max) return max;
	return value;
}

export function getThresholdsForAttempt(attempt = 0, mode = 'weak') {
	if (mode === 'strict') {
		return Number(attempt) >= RELAXED_ATTEMPT_THRESHOLD
			? THRESHOLD_PRESETS.relaxed
			: THRESHOLD_PRESETS.strict;
	}
	if (mode === 'relaxed') {
		return THRESHOLD_PRESETS.relaxed;
	}
	return THRESHOLD_PRESETS.weak;
}

/** 清洗并提取有效姓名字符（过滤空白与少数民族姓名间隔点） */
export function parseTargetName(rawName, options = {}) {
	const maxChars = options.maxChars || MAX_GRID_CHARS;
	const displayName = String(rawName == null ? '' : rawName)
		.replace(/[\r\n\t]+/g, ' ')
		.trim();
	if (!displayName) {
		return { displayName: '', chars: [], useTracing: false, reason: 'empty' };
	}

	// 姓名含脱敏星号或数据库生僻字乱码占位符时，自动切手动签署避免错格/漏字
	if (/[?？□*]/.test(displayName)) {
		return { displayName, chars: [], useTracing: false, reason: 'invalid_char' };
	}

	const rawChars = Array.from(displayName);
	const chars = rawChars.filter((ch) => {
		if (!ch || /\s/.test(ch)) return false;
		// 间隔号不单独占一个描红大格
		if (/[·•‧・.。，,、\-_—]/.test(ch)) return false;
		return /^(?:[\u3400-\u9FFF\uF900-\uFAFFA-Za-z0-9]|[\uD840-\uD87F][\uDC00-\uDFFF])$/.test(ch);
	});

	if (!chars.length) {
		return { displayName, chars: [], useTracing: false, reason: 'empty' };
	}
	if (chars.length > maxChars) {
		return { displayName, chars, useTracing: false, reason: 'too_long' };
	}
	return { displayName, chars, useTracing: true, reason: 'ok' };
}

/** 按优先级从多源信息中解析签署人真实姓名 */
export function resolveSignerName(sources = {}) {
	const candidates = [
		sources.queryName,
		sources.serverName,
		sources.draftName,
		sources.idCardName,
		sources.memberInfoName,
		sources.userName
	];
	for (let i = 0; i < candidates.length; i++) {
		const text = String(candidates[i] == null ? '' : candidates[i]).trim();
		if (text && text !== 'undefined' && text !== 'null') {
			return text;
		}
	}
	return '';
}

/**
 * 计算分格布局。默认纵向排布，供伪横屏和签名导出使用。
 */
export function computeGridLayout(width, height, chars = [], options = {}) {
	const w = Number(width) || 0;
	const h = Number(height) || 0;
	const maxChars = options.maxChars != null ? options.maxChars : MAX_SINGLE_CHARS;
	if (w <= 0 || h <= 0) {
		return { width: 0, height: 0, mode: 'free', cells: [], freeRect: null };
	}

	const paddingX = Math.max(10, Math.round(w * 0.06));
	const paddingY = Math.max(14, Math.round(h * 0.035));
	const horizontal = options.horizontal === true;
	const freeRect = {
		x: paddingX,
		y: paddingY,
		width: Math.max(horizontal ? 1 : 40, w - paddingX * 2),
		height: Math.max(horizontal ? 1 : 40, h - paddingY * 2)
	};

	const list = Array.isArray(chars) ? chars.filter(Boolean) : [];
	if (!list.length || list.length > maxChars) {
		return { width: w, height: h, mode: 'free', cells: [], freeRect };
	}

	const count = list.length;
	const along = horizontal ? freeRect.width : freeRect.height;
	const across = horizontal ? freeRect.height : freeRect.width;
	const defaultGap = count <= 3 ? 14 : count <= 5 ? 8 : 4;
	const gap = horizontal ? Math.min(defaultGap, Math.floor(along / count / 5)) : defaultGap;
	const maxSizeAlong = (along - gap * (count - 1)) / count;
	const cellSize = Math.max(horizontal ? 1 : 20, Math.floor(Math.min(260, across, maxSizeAlong)));

	const total = cellSize * count + gap * (count - 1);
	const startX = Math.round((w - (horizontal ? total : cellSize)) / 2);
	const startY = Math.round((h - (horizontal ? cellSize : total)) / 2);
	const fontSize = Math.round(cellSize * 0.74);

	const cells = list.map((char, index) => {
		const offset = index * (cellSize + gap);
		const x = startX + (horizontal ? offset : 0);
		const y = startY + (horizontal ? 0 : offset);
		return {
			index,
			char,
			x,
			y,
			size: cellSize,
			cx: x + cellSize / 2,
			cy: y + cellSize / 2,
			fontSize
		};
	});

	return {
		width: w,
		height: h,
		mode: 'tracing',
		gap,
		cellSize,
		cells,
		freeRect
	};
}

/**
 * 单字大米字格布局（逐字描红：一次只居中渲染一个大字格，大幅提升手指书写舒适度与清晰度）
 */
export function computeSingleCharLayout(width, height, char = '', index = 0) {
	const w = Number(width) || 0;
	const h = Number(height) || 0;
	if (w <= 0 || h <= 0) {
		return { width: 0, height: 0, mode: 'free', cell: null, freeRect: null };
	}

	const paddingX = Math.max(8, Math.round(w * 0.05));
	const paddingY = Math.max(14, Math.round(h * 0.05));
	const freeRect = {
		x: paddingX,
		y: paddingY,
		width: Math.max(40, w - paddingX * 2),
		height: Math.max(40, h - paddingY * 2)
	};

	const ch = String(char || '').trim();
	if (!ch) {
		return { width: w, height: h, mode: 'free', cell: null, freeRect };
	}

	const cellSize = Math.max(60, Math.floor(Math.min(freeRect.width, freeRect.height, 320)));
	const x = Math.round((w - cellSize) / 2);
	const y = Math.round((h - cellSize) / 2);
	return {
		width: w,
		height: h,
		mode: 'single_tracing',
		cell: {
			index,
			char: ch,
			x,
			y,
			size: cellSize,
			cx: x + cellSize / 2,
			cy: y + cellSize / 2,
			fontSize: Math.round(cellSize * 0.76)
		},
		freeRect
	};
}

/**
 * 将逐字在大米字格中采集的笔迹，等比映射拼合到整名导出排布。
 * - orientation = portrait（竖屏正立书写）且 rotateClockwise90 = true 时：
 *   将每个正立字顺时针旋转 90° 后沿纵向排布，与下游 rotate(-90deg) 及服务端 PDF 签章方向 100% 兼容。
 * @param {Array<Array<{points: Array<{x:number,y:number}>}>>} perCharStrokes 每个字对应的笔画列表
 * @param {{cx:number, cy:number, size:number}} sourceCell 书写时的单字大米字格
 * @param {Array<{index:number, cx:number, cy:number, size:number}>} targetCells 整名导出排布的各字格
 * @param {{rotateClockwise90?: boolean}} [options]
 * @returns {{ strokes: Array<{cellIndex:number, points:Array<{x:number,y:number}>}>, scale: number }}
 */
export function composePerCharStrokesForExport(perCharStrokes = [], sourceCell, targetCells = [], options = {}) {
	if (!sourceCell || !sourceCell.size || !Array.isArray(targetCells) || !targetCells.length) {
		return { strokes: [], scale: 1 };
	}
	const rotate90 = !!options.rotateClockwise90;
	const combined = [];
	let minScale = 1;

	for (let i = 0; i < targetCells.length; i++) {
		const target = targetCells[i];
		const charStrokes = Array.isArray(perCharStrokes[i]) ? perCharStrokes[i] : [];
		const scale = target.size / sourceCell.size;
		if (scale < minScale) minScale = scale;

		for (let s = 0; s < charStrokes.length; s++) {
			const stroke = charStrokes[s];
			const pts = stroke && Array.isArray(stroke.points) ? stroke.points : [];
			if (!pts.length) continue;
			combined.push({
				cellIndex: target.index,
				points: pts.map((p) => {
					const lx = p.x - sourceCell.cx;
					const ly = p.y - sourceCell.cy;
					if (rotate90) {
						return {
							x: target.cx - ly * scale,
							y: target.cy + lx * scale
						};
					}
					return {
						x: target.cx + lx * scale,
						y: target.cy + ly * scale
					};
				})
			});
		}
	}

	return { strokes: combined, scale: minScale };
}

/**
 * 将竖屏手动模式下水平书写的自由笔迹顺时针旋转 90° 居中映射到画布，
 * 保持导出 PNG 与原有伪横屏签名方向一致。
 */
export function rotateFreeStrokesClockwise90(strokes = [], freeRect, canvasWidth, canvasHeight) {
	const list = Array.isArray(strokes) ? strokes : [];
	if (!list.length || !canvasWidth || !canvasHeight) {
		return { strokes: [], scale: 1 };
	}

	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	for (let s = 0; s < list.length; s++) {
		const pts = list[s] && Array.isArray(list[s].points) ? list[s].points : [];
		for (let i = 0; i < pts.length; i++) {
			const p = pts[i];
			if (p.x < minX) minX = p.x;
			if (p.x > maxX) maxX = p.x;
			if (p.y < minY) minY = p.y;
			if (p.y > maxY) maxY = p.y;
		}
	}
	if (!Number.isFinite(minX)) return { strokes: [], scale: 1 };

	const srcW = Math.max(1, maxX - minX);
	const srcH = Math.max(1, maxY - minY);
	const srcCx = (minX + maxX) / 2;
	const srcCy = (minY + maxY) / 2;
	const pad = 18;
	const usableW = Math.max(40, canvasWidth - pad * 2);
	const usableH = Math.max(40, canvasHeight - pad * 2);
	// 顺时针旋转 90° 后：原宽 srcW 落到纵轴(高)，原高 srcH 落到横轴(宽)
	const scale = Math.min(usableW / srcH, usableH / srcW, 1);
	const dstCx = canvasWidth / 2;
	const dstCy = canvasHeight / 2;

	const rotated = list
		.filter((s) => s && Array.isArray(s.points) && s.points.length)
		.map((s) => ({
			cellIndex: s.cellIndex,
			points: s.points.map((p) => ({
				x: dstCx - (p.y - srcCy) * scale,
				y: dstCy + (p.x - srcCx) * scale
			}))
		}));

	return { strokes: rotated, scale };
}

/**
 * 画布坐标 (px, py) → 正立单字格局部坐标 [0, gridSize]
 * @param {'landscape'|'portrait'} [orientation='landscape']
 */
export function canvasPointToCellLocal(px, py, cell, gridSize = EVAL_GRID_SIZE, orientation = 'landscape') {
	if (orientation === 'portrait') {
		const nx = ((px - cell.x) / cell.size) * gridSize;
		const ny = ((py - cell.y) / cell.size) * gridSize;
		return {
			x: nx,
			y: ny,
			inside: nx >= 0 && nx <= gridSize && ny >= 0 && ny <= gridSize
		};
	}
	const lx = py - cell.cy;
	const ly = cell.cx - px;
	const nx = (lx / cell.size + 0.5) * gridSize;
	const ny = (ly / cell.size + 0.5) * gridSize;
	return {
		x: nx,
		y: ny,
		inside: nx >= 0 && nx <= gridSize && ny >= 0 && ny <= gridSize
	};
}

/**
 * 正立单字格局部坐标 [0, gridSize] → 画布坐标 (px, py)
 * @param {'landscape'|'portrait'} [orientation='landscape']
 */
export function cellLocalToCanvasPoint(nx, ny, cell, gridSize = EVAL_GRID_SIZE, orientation = 'landscape') {
	if (orientation === 'portrait') {
		return {
			x: cell.x + (nx / gridSize) * cell.size,
			y: cell.y + (ny / gridSize) * cell.size
		};
	}
	const lx = (nx / gridSize - 0.5) * cell.size;
	const ly = (ny / gridSize - 0.5) * cell.size;
	return {
		x: cell.cx - ly,
		y: cell.cy + lx
	};
}

/** 查找触摸点所属的字格索引（带边缘吸附容差） */
export function findCellIndexForPoint(px, py, cells = [], margin = 12) {
	if (!Array.isArray(cells) || !cells.length) return -1;
	for (let i = 0; i < cells.length; i++) {
		const c = cells[i];
		if (px >= c.x && px <= c.x + c.size && py >= c.y && py <= c.y + c.size) {
			return i;
		}
	}
	let bestIndex = -1;
	let bestDist = Infinity;
	for (let i = 0; i < cells.length; i++) {
		const c = cells[i];
		if (
			px >= c.x - margin &&
			px <= c.x + c.size + margin &&
			py >= c.y - margin &&
			py <= c.y + c.size + margin
		) {
			const dx = px - c.cx;
			const dy = py - c.cy;
			const d = dx * dx + dy * dy;
			if (d < bestDist) {
				bestDist = d;
				bestIndex = i;
			}
		}
	}
	return bestIndex;
}

/** 根据书写速度计算仿真笔锋线宽 */
export function computeStrokeWidth(p0, p1, prevWidth = 4.6, options = {}) {
	const minWidth = options.minWidth != null ? options.minWidth : 3.0;
	const maxWidth = options.maxWidth != null ? options.maxWidth : 6.2;
	const dx = (p1.x || 0) - (p0.x || 0);
	const dy = (p1.y || 0) - (p0.y || 0);
	const dist = Math.sqrt(dx * dx + dy * dy);
	const dt = Math.max(1, (p1.t || 0) - (p0.t || 0));
	const speed = dist / dt; // px / ms
	const ratio = clamp((speed - 0.1) / 1.5, 0, 1);
	const target = maxWidth - ratio * (maxWidth - minWidth);
	const base = Number(prevWidth) || (minWidth + maxWidth) / 2;
	return Number((base * 0.72 + target * 0.28).toFixed(2));
}

/**
 * 从 RGBA 像素数组提取前景二值掩码。
 * 自动兼容透明背景（看 alpha）与白色不透明背景（看暗度），避免部分机型 getImageData 填白底。
 */
export function extractBinaryMaskFromRGBA(rgba, width, height, options = {}) {
	const total = width * height;
	const mask = new Uint8Array(total);
	if (!rgba || rgba.length < total * 4 || total <= 0) {
		return {
			mask,
			width,
			height,
			pixelCount: 0,
			cx: width / 2,
			cy: height / 2,
			minX: width,
			maxX: -1,
			minY: height,
			maxY: -1
		};
	}

	const alphaThreshold = options.alphaThreshold != null ? options.alphaThreshold : 32;
	const lumaThreshold = options.lumaThreshold != null ? options.lumaThreshold : 220;

	// 检查四角样本是否全是不透明浅色底
	const cornerOffsets = [
		0,
		(width - 1) * 4,
		(height - 1) * width * 4,
		(total - 1) * 4
	];
	let opaqueWhiteCorners = 0;
	for (let i = 0; i < cornerOffsets.length; i++) {
		const o = cornerOffsets[i];
		if (rgba[o + 3] >= 250 && rgba[o] >= 235 && rgba[o + 1] >= 235 && rgba[o + 2] >= 235) {
			opaqueWhiteCorners++;
		}
	}
	const useLuma = options.mode === 'dark' || (options.mode !== 'alpha' && opaqueWhiteCorners >= 3);

	let pixelCount = 0;
	let sumX = 0;
	let sumY = 0;
	let minX = width;
	let maxX = -1;
	let minY = height;
	let maxY = -1;

	for (let y = 0; y < height; y++) {
		const rowOffset = y * width;
		for (let x = 0; x < width; x++) {
			const idx = rowOffset + x;
			const o = idx * 4;
			let active = false;
			if (useLuma) {
				const luma = (rgba[o] * 299 + rgba[o + 1] * 587 + rgba[o + 2] * 114) / 1000;
				active = rgba[o + 3] >= alphaThreshold && luma < lumaThreshold;
			} else {
				active = rgba[o + 3] >= alphaThreshold;
			}
			if (active) {
				mask[idx] = 1;
				pixelCount++;
				sumX += x;
				sumY += y;
				if (x < minX) minX = x;
				if (x > maxX) maxX = x;
				if (y < minY) minY = y;
				if (y > maxY) maxY = y;
			}
		}
	}

	return {
		mask,
		width,
		height,
		pixelCount,
		cx: pixelCount ? sumX / pixelCount : width / 2,
		cy: pixelCount ? sumY / pixelCount : height / 2,
		minX,
		maxX,
		minY,
		maxY
	};
}

/**
 * 线性时间两遍扫描 Chamfer 距离变换（定点数 * 10，正交 +10，对角 +14）
 */
export function computeDistanceMap(mask, width, height) {
	const total = width * height;
	const dist = new Uint16Array(total);
	for (let i = 0; i < total; i++) {
		dist[i] = mask[i] ? 0 : DIST_INF;
	}

	// 正向扫描（左上 → 右下）
	for (let y = 0; y < height; y++) {
		const row = y * width;
		const prevRow = row - width;
		for (let x = 0; x < width; x++) {
			const idx = row + x;
			let d = dist[idx];
			if (d === 0) continue;
			if (x > 0 && dist[idx - 1] + DIST_ORTHO < d) d = dist[idx - 1] + DIST_ORTHO;
			if (y > 0) {
				if (dist[prevRow + x] + DIST_ORTHO < d) d = dist[prevRow + x] + DIST_ORTHO;
				if (x > 0 && dist[prevRow + x - 1] + DIST_DIAG < d) d = dist[prevRow + x - 1] + DIST_DIAG;
				if (x + 1 < width && dist[prevRow + x + 1] + DIST_DIAG < d) d = dist[prevRow + x + 1] + DIST_DIAG;
			}
			dist[idx] = d;
		}
	}

	// 反向扫描（右下 → 左上）
	for (let y = height - 1; y >= 0; y--) {
		const row = y * width;
		const nextRow = row + width;
		for (let x = width - 1; x >= 0; x--) {
			const idx = row + x;
			let d = dist[idx];
			if (d === 0) continue;
			if (x + 1 < width && dist[idx + 1] + DIST_ORTHO < d) d = dist[idx + 1] + DIST_ORTHO;
			if (y + 1 < height) {
				if (dist[nextRow + x] + DIST_ORTHO < d) d = dist[nextRow + x] + DIST_ORTHO;
				if (x + 1 < width && dist[nextRow + x + 1] + DIST_DIAG < d) d = dist[nextRow + x + 1] + DIST_DIAG;
				if (x > 0 && dist[nextRow + x - 1] + DIST_DIAG < d) d = dist[nextRow + x - 1] + DIST_DIAG;
			}
			dist[idx] = d;
		}
	}

	return dist;
}

/** 缺字 / 豆腐块检测 */
export function isMissingGlyphMask(charMask, tofuMask) {
	if (!charMask || charMask.pixelCount < 10) return true;
	if (!tofuMask || tofuMask.pixelCount < 10) return false;
	if (charMask.mask.length !== tofuMask.mask.length) return false;

	let inter = 0;
	let union = 0;
	for (let i = 0; i < charMask.mask.length; i++) {
		const a = charMask.mask[i];
		const b = tofuMask.mask[i];
		if (a && b) inter++;
		if (a || b) union++;
	}
	return union > 0 && inter / union >= 0.92;
}

/** 根据 RGBA 像素构建可复用的单字模板信息（含距离场与缺字标记） */
export function buildTemplateInfo(rgba, width = EVAL_GRID_SIZE, height = EVAL_GRID_SIZE, tofuMask = null) {
	const extracted = extractBinaryMaskFromRGBA(rgba, width, height);
	const missingGlyph = isMissingGlyphMask(extracted, tofuMask);
	return {
		...extracted,
		missingGlyph,
		distMap: missingGlyph ? null : computeDistanceMap(extracted.mask, width, height)
	};
}

/**
 * 将用户的手写笔画栅格化到指定格子的正立二值掩码中（单遍写入同步统计包围盒与质心，零二次全图扫描）
 */
export function rasterizeStrokesToCellMask(strokes, cell, gridSize = EVAL_GRID_SIZE, strokeRadius = 2.4, orientation = 'landscape') {
	const mask = new Uint8Array(gridSize * gridSize);
	let strokeCount = 0;
	let localPathLen = 0;
	let inCellLocalLen = 0;
	let inBoundsSamples = 0;
	let outOfBoundsSamples = 0;
	let pixelCount = 0;
	let sumX = 0;
	let sumY = 0;
	let minX = gridSize;
	let maxX = -1;
	let minY = gridSize;
	let maxY = -1;

	const r2 = strokeRadius * strokeRadius;
	const markDisc = (cx, cy) => {
		const x0 = Math.max(0, Math.floor(cx - strokeRadius));
		const x1 = Math.min(gridSize - 1, Math.ceil(cx + strokeRadius));
		const y0 = Math.max(0, Math.floor(cy - strokeRadius));
		const y1 = Math.min(gridSize - 1, Math.ceil(cy + strokeRadius));
		for (let y = y0; y <= y1; y++) {
			const dy = y - cy;
			const dy2 = dy * dy;
			const row = y * gridSize;
			for (let x = x0; x <= x1; x++) {
				const dx = x - cx;
				if (dx * dx + dy2 <= r2) {
					const idx = row + x;
					if (!mask[idx]) {
						mask[idx] = 1;
						pixelCount++;
						sumX += x;
						sumY += y;
						if (x < minX) minX = x;
						if (x > maxX) maxX = x;
						if (y < minY) minY = y;
						if (y > maxY) maxY = y;
					}
				}
			}
		}
	};

	const list = Array.isArray(strokes) ? strokes : [];
	for (let s = 0; s < list.length; s++) {
		const stroke = list[s];
		const pts = stroke && Array.isArray(stroke.points) ? stroke.points : [];
		if (!pts.length) continue;

		// 判定该笔是否归属于当前字格：优先使用落笔记录的 cellIndex，否则看是否有任意点落在格内
		const belongsByIndex = stroke.cellIndex === cell.index;
		let intersectsCell = belongsByIndex;
		if (!intersectsCell && (stroke.cellIndex == null || stroke.cellIndex < 0)) {
			for (let k = 0; k < pts.length; k++) {
				const local = canvasPointToCellLocal(pts[k].x, pts[k].y, cell, gridSize, orientation);
				if (local.inside) {
					intersectsCell = true;
					break;
				}
			}
		}
		if (!intersectsCell) continue;

		strokeCount++;
		if (pts.length === 1) {
			const p = canvasPointToCellLocal(pts[0].x, pts[0].y, cell, gridSize, orientation);
			if (p.inside) {
				inBoundsSamples++;
				markDisc(p.x, p.y);
			} else {
				outOfBoundsSamples++;
			}
			continue;
		}

		let prevLocal = canvasPointToCellLocal(pts[0].x, pts[0].y, cell, gridSize, orientation);
		for (let i = 1; i < pts.length; i++) {
			const p1 = canvasPointToCellLocal(pts[i].x, pts[i].y, cell, gridSize, orientation);
			const dx = p1.x - prevLocal.x;
			const dy = p1.y - prevLocal.y;
			const dist = Math.sqrt(dx * dx + dy * dy);
			localPathLen += dist;
			const steps = Math.max(1, Math.ceil(dist / 0.85));
			let insideSubSteps = 0;

			for (let step = i === 1 ? 0 : 1; step <= steps; step++) {
				const t = step / steps;
				const x = prevLocal.x + dx * t;
				const y = prevLocal.y + dy * t;
				if (x >= 0 && x <= gridSize && y >= 0 && y <= gridSize) {
					inBoundsSamples++;
					markDisc(x, y);
				} else {
					outOfBoundsSamples++;
				}
			}
			if (prevLocal.inside && p1.inside) {
				inCellLocalLen += dist;
			} else if (dist > 0) {
				for (let step = 1; step <= steps; step++) {
					const tm = (step - 0.5) / steps;
					const mx = prevLocal.x + dx * tm;
					const my = prevLocal.y + dy * tm;
					if (mx >= 0 && mx <= gridSize && my >= 0 && my <= gridSize) {
						insideSubSteps++;
					}
				}
				inCellLocalLen += dist * (insideSubSteps / steps);
			}
			prevLocal = p1;
		}
	}

	const pathLength = gridSize > 0 ? localPathLen * (cell.size / gridSize) : 0;
	const inCellPathLength = gridSize > 0 ? inCellLocalLen * (cell.size / gridSize) : 0;

	return {
		mask,
		width: gridSize,
		height: gridSize,
		pixelCount,
		strokeCount,
		pathLength,
		inCellPathLength,
		inBoundsSamples,
		outOfBoundsSamples,
		cx: pixelCount ? sumX / pixelCount : gridSize / 2,
		cy: pixelCount ? sumY / pixelCount : gridSize / 2,
		minX,
		maxX,
		minY,
		maxY
	};
}

function measureOverlapAtShift(tplInfo, userInfo, userDistMap, shiftX, shiftY, coverLimit, tolLimit, gridSize, outPenalty) {
	const tplMask = tplInfo.mask;
	const tplDist = tplInfo.distMap;
	const userMask = userInfo.mask;

	const tplSpanW = tplInfo.maxX >= tplInfo.minX ? tplInfo.maxX - tplInfo.minX + 1 : 0;
	const tplSpanH = tplInfo.maxY >= tplInfo.minY ? tplInfo.maxY - tplInfo.minY + 1 : 0;
	const midX = (tplInfo.minX + tplInfo.maxX) / 2;
	const midY = (tplInfo.minY + tplInfo.maxY) / 2;
	const minXSpan = Math.max(12, Math.round(gridSize * 0.19));
	const splitX = tplSpanW >= minXSpan;
	const splitY = tplSpanH >= minXSpan;
	const zoneTpl = [0, 0, 0, 0];
	const zoneCovered = [0, 0, 0, 0];

	let coveredTpl = 0;
	let inTolUser = 0;

	// 仅在模板有效包围盒与用户笔迹有效包围盒内遍历，跳过 55%~75% 空白留边像素
	if (tplInfo.maxX >= tplInfo.minX && tplInfo.maxY >= tplInfo.minY) {
		const tMinX = tplInfo.minX;
		const tMaxX = tplInfo.maxX;
		const tMinY = tplInfo.minY;
		const tMaxY = tplInfo.maxY;
		for (let y = tMinY; y <= tMaxY; y++) {
			const row = y * gridSize;
			const uy = y + shiftY;
			const uyValid = uy >= 0 && uy < gridSize;
			const uRow = uy * gridSize;
			const zy = splitY && y > midY ? 2 : 0;
			for (let x = tMinX; x <= tMaxX; x++) {
				if (tplMask[row + x]) {
					const z = zy + (splitX && x > midX ? 1 : 0);
					zoneTpl[z]++;
					if (uyValid) {
						const ux = x + shiftX;
						if (ux >= 0 && ux < gridSize && userDistMap[uRow + ux] <= coverLimit) {
							coveredTpl++;
							zoneCovered[z]++;
						}
					}
				}
			}
		}
	}

	if (userInfo.maxX >= userInfo.minX && userInfo.maxY >= userInfo.minY) {
		const uMinX = userInfo.minX;
		const uMaxX = userInfo.maxX;
		const uMinY = userInfo.minY;
		const uMaxY = userInfo.maxY;
		for (let y = uMinY; y <= uMaxY; y++) {
			const ty = y - shiftY;
			if (ty < 0 || ty >= gridSize) continue;
			const row = y * gridSize;
			const tRow = ty * gridSize;
			for (let x = uMinX; x <= uMaxX; x++) {
				if (userMask[row + x]) {
					const tx = x - shiftX;
					if (tx >= 0 && tx < gridSize && tplDist[tRow + tx] <= tolLimit) {
						inTolUser++;
					}
				}
			}
		}
	}

	const minZonePixels = Math.max(6, Math.round(tplInfo.pixelCount * 0.08));
	let worstZoneCoverage = 1;
	for (let z = 0; z < 4; z++) {
		if (zoneTpl[z] >= minZonePixels) {
			const zc = zoneCovered[z] / zoneTpl[z];
			if (zc < worstZoneCoverage) worstZoneCoverage = zc;
		}
	}

	const coverage = tplInfo.pixelCount > 0 ? coveredTpl / tplInfo.pixelCount : 0;
	const precisionDenom = userInfo.pixelCount + outPenalty;
	const precision = precisionDenom > 0 ? inTolUser / precisionDenom : 0;
	const f1 = coverage + precision > 0 ? (2 * coverage * precision) / (coverage + precision) : 0;
	return { coverage, precision, worstZoneCoverage, f1 };
}

/**
 * 快速判定单个字格是否已落笔书写（用于强校验：未书写完成直接报错，不弹出二次确认框）
 * 笔画归属规则与 rasterizeStrokesToCellMask 完全一致，仅累计格内有效路径长度，过滤误触单点、轻微抖动与纯格外部笔迹。
 */
export function hasCellWriting(strokes, cell, orientation = 'landscape', gridSize = EVAL_GRID_SIZE) {
	if (!cell || !cell.size) return false;
	const list = Array.isArray(strokes) ? strokes : [];
	let strokeCount = 0;
	let inCellLocalLen = 0;
	let hasInside = false;

	for (let s = 0; s < list.length; s++) {
		const stroke = list[s];
		const pts = stroke && Array.isArray(stroke.points) ? stroke.points : [];
		if (!pts.length) continue;

		let belongs = stroke.cellIndex === cell.index;
		if (!belongs && (stroke.cellIndex == null || stroke.cellIndex < 0)) {
			for (let k = 0; k < pts.length; k++) {
				if (canvasPointToCellLocal(pts[k].x, pts[k].y, cell, gridSize, orientation).inside) {
					belongs = true;
					break;
				}
			}
		}
		if (!belongs) continue;

		strokeCount++;
		let prev = canvasPointToCellLocal(pts[0].x, pts[0].y, cell, gridSize, orientation);
		if (prev.inside) hasInside = true;
		for (let i = 1; i < pts.length; i++) {
			const cur = canvasPointToCellLocal(pts[i].x, pts[i].y, cell, gridSize, orientation);
			const dx = cur.x - prev.x;
			const dy = cur.y - prev.y;
			const dist = Math.sqrt(dx * dx + dy * dy);
			if (prev.inside && cur.inside) {
				hasInside = true;
				inCellLocalLen += dist;
			} else if (dist > 0) {
				if (cur.inside) hasInside = true;
				const steps = Math.max(1, Math.ceil(dist / 0.85));
				let insideSubSteps = 0;
				for (let step = 1; step <= steps; step++) {
					const tm = (step - 0.5) / steps;
					const mx = prev.x + dx * tm;
					const my = prev.y + dy * tm;
					if (mx >= 0 && mx <= gridSize && my >= 0 && my <= gridSize) {
						hasInside = true;
						insideSubSteps++;
					}
				}
				inCellLocalLen += dist * (insideSubSteps / steps);
			}
			prev = cur;
		}
	}

	const inCellPathLength = gridSize > 0 ? inCellLocalLen * (cell.size / gridSize) : 0;
	return strokeCount > 0 && hasInside && inCellPathLength >= MIN_CELL_WRITING_LENGTH;
}

/** 找出所有尚未书写的字格 */
export function findEmptyTracingCells(cells = [], strokes = [], orientation = 'landscape', gridSize = EVAL_GRID_SIZE) {
	if (!Array.isArray(cells) || !cells.length) return [];
	return cells.filter((cell) => !hasCellWriting(strokes, cell, orientation, gridSize));
}

/** 生成未书写字格的报错提示文案 */
export function formatEmptyCellsMessage(emptyCells = []) {
	if (!Array.isArray(emptyCells) || !emptyCells.length) return '';
	if (emptyCells.length === 1) {
		const c = emptyCells[0];
		return `请在第${c.index + 1}格书写「${c.char}」`;
	}
	const indices = emptyCells.map((c) => c.index + 1).join('、');
	return `请完成全部字格书写（第${indices}格未书写）`;
}

/**
 * 单字格审查：
 * 1. 先检查字格是否有有效落笔（empty）；
 * 2. 再进行书写异常与书写规范审查（笔画过短、涂抹过多、超出字格、字形跨度异常）；
 * 3. 最后进行描红重合度算法检测（贴合精度、四象限局部覆盖、整体笔画覆盖）。
 */
export function evaluateCellTracing({ cell, templateInfo, strokes, attempt = 0, mode = 'weak', gridSize = EVAL_GRID_SIZE, orientation = 'landscape' }) {
	const cfg = getThresholdsForAttempt(attempt, mode);
	const strokeRadius = Number(((gridSize / 96) * 2.1).toFixed(2));
	const user = rasterizeStrokesToCellMask(strokes, cell, gridSize, strokeRadius, orientation);
	const label = `第${cell.index + 1}个字「${cell.char}」`;

	if (user.strokeCount === 0 || user.inCellPathLength < MIN_CELL_WRITING_LENGTH || user.pixelCount === 0) {
		return {
			index: cell.index,
			char: cell.char,
			passed: false,
			status: 'empty',
			stage: 'empty',
			score: 0,
			coverage: 0,
			precision: 0,
			message: `请在${label.replace('个字', '格')}书写「${cell.char}」`
		};
	}

	const totalSamples = user.inBoundsSamples + user.outOfBoundsSamples;
	const outRatio = totalSamples > 0 ? user.outOfBoundsSamples / totalSamples : 0;
	const fillRatio = user.pixelCount / (gridSize * gridSize);

	// 缺字或极少数无法获取像素模板的环境：走书写规范与几何兜底（绝不卡死用户）
	if (!templateInfo || templateInfo.missingGlyph || !templateInfo.distMap) {
		const spanW = user.maxX >= user.minX ? (user.maxX - user.minX + 1) / gridSize : 0;
		const spanH = user.maxY >= user.minY ? (user.maxY - user.minY + 1) / gridSize : 0;
		if (user.inCellPathLength < cell.size * cfg.fallbackMinPathRatio || Math.max(spanW, spanH) < cfg.fallbackMinSpanRatio) {
			return {
				index: cell.index,
				char: cell.char,
				passed: false,
				status: 'too_short',
				stage: 'writing_spec',
				fallback: true,
				score: 25,
				coverage: 0,
				precision: 0,
				message: `${label}笔画过少，请规范书写`
			};
		}
		if (fillRatio > cfg.fallbackMaxFillRatio) {
			return {
				index: cell.index,
				char: cell.char,
				passed: false,
				status: 'smudge',
				stage: 'writing_spec',
				fallback: true,
				score: 20,
				coverage: 0,
				precision: 0,
				message: `${label}涂抹过多，请清晰书写`
			};
		}
		if (outRatio > cfg.maxOutRatio) {
			return {
				index: cell.index,
				char: cell.char,
				passed: false,
				status: 'out_of_bounds',
				stage: 'writing_spec',
				fallback: true,
				score: 25,
				coverage: 0,
				precision: 0,
				outRatio,
				message: `${label}超出字格较多，请在米字格内书写`
			};
		}
		return {
			index: cell.index,
			char: cell.char,
			passed: true,
			status: 'fallback_passed',
			stage: 'passed',
			fallback: true,
			score: 85,
			coverage: 1,
			precision: 1,
			message: ''
		};
	}

	// ==================== 第一阶段：书写异常与书写规范审查 ====================
	if (user.inCellPathLength < cell.size * cfg.minPathRatio) {
		return {
			index: cell.index,
			char: cell.char,
			passed: false,
			status: 'too_short',
			stage: 'writing_spec',
			score: 20,
			coverage: 0,
			precision: 0,
			message: `${label}笔画不完整，请按虚字描摹`
		};
	}

	const areaRatio = user.pixelCount / Math.max(templateInfo.pixelCount, 1);
	if (areaRatio > cfg.maxAreaRatio || fillRatio > cfg.fallbackMaxFillRatio) {
		return {
			index: cell.index,
			char: cell.char,
			passed: false,
			status: 'smudge',
			stage: 'writing_spec',
			score: 20,
			coverage: 0,
			precision: 0,
			areaRatio,
			message: `${label}涂抹过多，请清晰书写`
		};
	}

	if (outRatio > cfg.maxOutRatio) {
		return {
			index: cell.index,
			char: cell.char,
			passed: false,
			status: 'out_of_bounds',
			stage: 'writing_spec',
			score: 25,
			coverage: 0,
			precision: 0,
			outRatio,
			message: `${label}超出字格较多，请在米字格内书写`
		};
	}

	const tplSpanW = templateInfo.maxX >= templateInfo.minX ? templateInfo.maxX - templateInfo.minX + 1 : 0;
	const tplSpanH = templateInfo.maxY >= templateInfo.minY ? templateInfo.maxY - templateInfo.minY + 1 : 0;
	const userSpanW = user.maxX >= user.minX ? user.maxX - user.minX + 1 : 0;
	const userSpanH = user.maxY >= user.minY ? user.maxY - user.minY + 1 : 0;
	const minAxisCheck = Math.max(15, Math.round(gridSize * 0.23));
	const widthMismatch =
		tplSpanW >= minAxisCheck && (userSpanW < tplSpanW * cfg.minSpanScale || userSpanW > tplSpanW * cfg.maxSpanScale);
	const heightMismatch =
		tplSpanH >= minAxisCheck && (userSpanH < tplSpanH * cfg.minSpanScale || userSpanH > tplSpanH * cfg.maxSpanScale);
	if (widthMismatch || heightMismatch) {
		return {
			index: cell.index,
			char: cell.char,
			passed: false,
			status: 'span_mismatch',
			stage: 'writing_spec',
			score: 30,
			coverage: 0,
			precision: 0,
			message: `${label}未贴合虚字大小，请沿虚字完整描摹`
		};
	}

	// ==================== 第二阶段：描红重合度算法检测 ====================
	const userDistMap = computeDistanceMap(user.mask, gridSize, gridSize);
	const coverLimit = cfg.coverRadius * DIST_ORTHO;
	const tolLimit = cfg.tolRadius * DIST_ORTHO;
	const outPenalty = Math.round(user.outOfBoundsSamples * 1.5);

	// 先评估原位(0,0)；若原位已满足全部阈值则直接短路跳过二次偏移扫描，省去一半像素遍历
	let best = measureOverlapAtShift(
		templateInfo,
		user,
		userDistMap,
		0,
		0,
		coverLimit,
		tolLimit,
		gridSize,
		outPenalty
	);
	const zeroPassed =
		best.coverage >= cfg.minCoverage &&
		best.precision >= cfg.minPrecision &&
		best.worstZoneCoverage >= cfg.minQuadCoverage;
	if (!zeroPassed) {
		const shiftX = clamp(Math.round(user.cx - templateInfo.cx), -cfg.maxShift, cfg.maxShift);
		const shiftY = clamp(Math.round(user.cy - templateInfo.cy), -cfg.maxShift, cfg.maxShift);
		if (shiftX !== 0 || shiftY !== 0) {
			const shifted = measureOverlapAtShift(
				templateInfo,
				user,
				userDistMap,
				shiftX,
				shiftY,
				coverLimit,
				tolLimit,
				gridSize,
				outPenalty
			);
			if (shifted.f1 > best.f1) best = shifted;
		}
	}

	const score = Math.round(best.f1 * 100);

	if (best.precision < cfg.minPrecision) {
		return {
			index: cell.index,
			char: cell.char,
			passed: false,
			status: 'low_precision',
			stage: 'tracing_overlap',
			score,
			coverage: best.coverage,
			precision: best.precision,
			message: `${label}未按虚字描摹，请沿虚字笔画书写`
		};
	}

	if (best.worstZoneCoverage < cfg.minQuadCoverage) {
		return {
			index: cell.index,
			char: cell.char,
			passed: false,
			status: 'low_quad_coverage',
			stage: 'tracing_overlap',
			score,
			coverage: best.coverage,
			precision: best.precision,
			worstZoneCoverage: best.worstZoneCoverage,
			message: `${label}局部笔画缺失，请沿虚字完整描摹`
		};
	}

	if (best.coverage < cfg.minCoverage) {
		return {
			index: cell.index,
			char: cell.char,
			passed: false,
			status: 'low_coverage',
			stage: 'tracing_overlap',
			score,
			coverage: best.coverage,
			precision: best.precision,
			message: `${label}笔画不完整，请沿虚字描摹`
		};
	}

	return {
		index: cell.index,
		char: cell.char,
		passed: true,
		status: 'passed',
		stage: 'passed',
		score,
		coverage: best.coverage,
		precision: best.precision,
		worstZoneCoverage: best.worstZoneCoverage,
		message: ''
	};
}

/** 自由手写模式（无姓名或超长姓名时）的基础规范度校验 */
export function evaluateFreeSignature(strokes, canvasWidth, canvasHeight) {
	const list = Array.isArray(strokes) ? strokes : [];
	let totalLen = 0;
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	let pointCount = 0;

	for (let s = 0; s < list.length; s++) {
		const pts = list[s] && Array.isArray(list[s].points) ? list[s].points : [];
		for (let i = 0; i < pts.length; i++) {
			const p = pts[i];
			pointCount++;
			if (p.x < minX) minX = p.x;
			if (p.x > maxX) maxX = p.x;
			if (p.y < minY) minY = p.y;
			if (p.y > maxY) maxY = p.y;
			if (i > 0) {
				const dx = p.x - pts[i - 1].x;
				const dy = p.y - pts[i - 1].y;
				totalLen += Math.sqrt(dx * dx + dy * dy);
			}
		}
	}

	if (!pointCount || totalLen < MIN_CELL_WRITING_LENGTH) {
		return { passed: false, mode: 'free', status: 'empty', stage: 'empty', overallScore: 0, failedIndex: -1, message: '请先完成签名', cellResults: [] };
	}

	const refSpan = Math.min(Number(canvasWidth) || 240, Number(canvasHeight) || 500);
	const spanX = maxX - minX;
	const spanY = maxY - minY;
	if (totalLen < refSpan * 0.35 || Math.max(spanX, spanY) < refSpan * 0.18) {
		return {
			passed: false,
			mode: 'free',
			status: 'too_short',
			stage: 'writing_spec',
			overallScore: 20,
			failedIndex: -1,
			message: '签名过短，请完整手写姓名',
			cellResults: []
		};
	}

	return {
		passed: true,
		mode: 'free',
		status: 'passed',
		stage: 'passed',
		overallScore: 90,
		failedIndex: -1,
		message: '',
		cellResults: []
	};
}

/** 整签重合度与规范度汇总评估 */
export function evaluateSignature({
	cells = [],
	templateMap = {},
	strokes = [],
	attempt = 0,
	mode = 'weak',
	useTracing = true,
	canvasWidth = 240,
	canvasHeight = 560,
	gridSize = EVAL_GRID_SIZE,
	orientation = 'landscape'
}) {
	if (!useTracing || !Array.isArray(cells) || !cells.length) {
		const freeRes = evaluateFreeSignature(strokes, canvasWidth, canvasHeight);
		return { ...freeRes, emptyIndices: [], hasEmptyCells: false };
	}

	const cellResults = cells.map((cell) =>
		evaluateCellTracing({
			cell,
			templateInfo: templateMap[cell.char] || null,
			strokes,
			attempt,
			mode,
			gridSize,
			orientation
		})
	);

	const emptyCells = cellResults.filter((item) => item.status === 'empty');
	const emptyIndices = emptyCells.map((item) => item.index);
	const firstEmpty = emptyCells[0] || null;
	const firstFailed = firstEmpty || cellResults.find((item) => !item.passed) || null;
	const scoreSum = cellResults.reduce((acc, item) => acc + (item.score || 0), 0);
	const overallScore = cellResults.length ? Math.round(scoreSum / cellResults.length) : 0;

	return {
		passed: !firstFailed,
		mode: 'tracing',
		reviewMode: mode,
		overallScore,
		relaxed: mode === 'weak' || mode === 'relaxed' || Number(attempt) >= RELAXED_ATTEMPT_THRESHOLD,
		emptyIndices,
		hasEmptyCells: emptyIndices.length > 0,
		failedIndex: firstFailed ? firstFailed.index : -1,
		message: emptyCells.length > 1 ? formatEmptyCellsMessage(emptyCells) : firstFailed ? firstFailed.message : '',
		cellResults
	};
}

export default {
	SIGNATURE_FONT_FAMILY,
	SIGNATURE_FONT_FALLBACK,
	EVAL_GRID_SIZE,
	MAX_GRID_CHARS,
	MAX_SINGLE_CHARS,
	RELAXED_ATTEMPT_THRESHOLD,
	MIN_CELL_WRITING_LENGTH,
	THRESHOLD_PRESETS,
	getThresholdsForAttempt,
	parseTargetName,
	resolveSignerName,
	computeGridLayout,
	computeSingleCharLayout,
	composePerCharStrokesForExport,
	rotateFreeStrokesClockwise90,
	canvasPointToCellLocal,
	cellLocalToCanvasPoint,
	findCellIndexForPoint,
	computeStrokeWidth,
	extractBinaryMaskFromRGBA,
	computeDistanceMap,
	isMissingGlyphMask,
	buildTemplateInfo,
	rasterizeStrokesToCellMask,
	hasCellWriting,
	findEmptyTracingCells,
	formatEmptyCellsMessage,
	evaluateCellTracing,
	evaluateFreeSignature,
	evaluateSignature
};
