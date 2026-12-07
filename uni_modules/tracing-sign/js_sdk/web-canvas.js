export function mountWebCanvas(board, ref) {
	const host = ref && (ref.$el || ref);
	if (!host || board._unmounted || board._canvasNode) return;
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d');
	if (!ctx) return;
	canvas.setAttribute('aria-label', '手写签名画布');
	Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' });

	let pointerId = null;
	canvas.onpointerdown = (event) => {
		if (!event.isPrimary || event.button !== 0 || pointerId !== null || board.isBusy || board.confirmVisible) return;
		pointerId = event.pointerId;
		canvas.setPointerCapture(pointerId);
		board.touchstart(event);
	};
	canvas.onpointermove = (event) => {
		if (event.pointerId === pointerId) board.touchmove(event);
	};
	canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = (event) => {
		if (event.pointerId !== pointerId) return;
		if (event.type === 'pointerup') board.touchmove(event);
		pointerId = null;
		board.touchend();
	};

	host.appendChild(canvas);
	board._canvasNode = canvas;
	board._ctx = ctx;
	board._isCanvas2D = true;
	const resize = board.resizeWebCanvas;
	resize();
	window.addEventListener('resize', resize);
	const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
	if (observer) observer.observe(host);
	return () => {
		window.removeEventListener('resize', resize);
		if (observer) observer.disconnect();
	};
}

export function getWebCanvasPoint(canvas, event, width, height) {
	const rect = canvas.getBoundingClientRect();
	if (!rect.width || !rect.height) return null;
	const { clientX, clientY } = event;
	if (canvas.closest('[data-signing-orientation="landscape"]') && window.matchMedia('(orientation: portrait)').matches) {
		return {
			x: (clientY - rect.top) * width / rect.height,
			y: (rect.right - clientX) * height / rect.width
		};
	}
	return {
		x: (clientX - rect.left) * width / rect.width,
		y: (clientY - rect.top) * height / rect.height
	};
}

export function exportCanvasPng({ width, height, dpr, draw, rotateClockwise = false }) {
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(width * dpr);
	canvas.height = Math.round(height * dpr);
	const ctx = canvas.getContext('2d');
	const scaleX = canvas.width / width;
	const scaleY = canvas.height / height;
	if (rotateClockwise) {
		ctx.setTransform(0, scaleY, -scaleX, 0, canvas.width, 0);
	} else {
		ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
	}
	draw(ctx);
	const filePath = canvas.toDataURL('image/png');
	if (filePath === 'data:,') throw new Error('Canvas export failed');
	return filePath;
}
